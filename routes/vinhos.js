const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const { upload, cloudinary } = require('../config/cloudinary');
const { verificarAdminAuth } = require('../middleware/auth');
const { uploadLimiter } = require('../middleware/rateLimiter');
const { validateVinho, validateVinhoUpdate, validateId, validateVinhosQuery, validateVinhoDetalheQuery, validateVinhoTipo, fichaTecnicaSchema } = require('../middleware/validatorsZod');
const { AppError, catchAsync } = require('../middleware/errorHandler');
const cacheService = require('../services/cacheService');
const logger = require('../config/logger');
const Precos = require('../js/precos');
const { validatePromocao } = require('../middleware/validatorsZod');

function validarPromocaoCadastro(vinho) {
    try { Precos.precoPromocionalCentavos(vinho); }
    catch (_) { throw new AppError('Revise a promoção: o desconto deve reduzir o preço em pelo menos R$ 0,01 e manter o valor final maior que zero.', 400); }
}

// Autorizar antes de consultar/cachear. O parâmetro de URL nunca concede permissão.
function autorizarConsulta(req, res, next) {
    if (req.query.admin) {
        res.set('Cache-Control', 'private, no-store');
        return verificarAdminAuth(req, res, next);
    }
    next();
}

// Não reutilizar entradas antigas que podiam conter produtos ocultos.
const cacheListaPublica = cacheService.cacheMiddleware(300, req => `cache:/api/vinhos:v4:${req.originalUrl}`);
function cacheConsultaPublica(req, res, next) {
    if (req.query.admin) return next();
    return cacheListaPublica(req, res, next);
}

// GET - Listar vinhos; modo administrativo autenticado e sem cache compartilhado.
router.get('/', validateVinhosQuery, autorizarConsulta, cacheConsultaPublica, catchAsync(async (req, res) => {
    const mostrarInativos = req.query.admin;
    const { page, limit, orderBy: safeOrderBy, order: safeOrder } = req.query;
    const offset = (page - 1) * limit;
    
    // Query base
    let whereClause = '';
    if (!mostrarInativos) {
        whereClause = ' WHERE (ativo = TRUE OR ativo IS NULL)';
    }
    
    // Contar total
    const countQuery = `SELECT COUNT(*) as total FROM vinhos${whereClause}`;
    const countResult = await pool.query(countQuery);
    const total = Number(countResult.rows[0].total);
    
    // Buscar vinhos com paginação
    const estoqueAdmin = mostrarInativos
        ? ', GREATEST(0, estoque_fisico - unidades_reservadas(id))::int AS estoque_disponivel'
        : '';
    const query = `SELECT *${estoqueAdmin} FROM vinhos${whereClause} ORDER BY ${safeOrderBy} ${safeOrder} LIMIT $1 OFFSET $2`;
    const { rows: vinhos } = await pool.query(query, [limit, offset]);
    
    res.json({
        data: vinhos,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            hasNext: page < Math.ceil(total / limit),
            hasPrev: page > 1
        }
    });
}));

// GET - Consultar visibilidade vigente no banco; não servir detalhes ocultos do cache.
router.get('/:id', validateId, validateVinhoDetalheQuery, autorizarConsulta, catchAsync(async (req, res) => {
    const whereAtivo = req.query.admin ? '' : ' AND (ativo = TRUE OR ativo IS NULL)';
    const { rows: vinhos } = await pool.query(`SELECT * FROM vinhos WHERE id = $1${whereAtivo}`, [req.params.id]);
    
    if (vinhos.length === 0) {
        throw new AppError('Vinho não encontrado', 404);
    }
    
    res.json(vinhos[0]);
}));

// POST - Criar novo vinho (admin only, com upload de imagem no Cloudinary)
router.post('/', verificarAdminAuth, uploadLimiter, upload.single('imagem'), validateVinho, catchAsync(async (req, res) => {
    req.etapaOperacao = 'cadastrar-vinho';
    const { nome, tipo, uva, pais_origem, pais_codigo, bandeira_url, ano, guarda, harmonizacao, descricao, preco, imagemUrl, ativo } = req.body;
    validarPromocaoCadastro(req.body);

    // Usar imagem do Cloudinary, URL fornecida ou vazio
    let imagemPath = imagemUrl || '';
    if (req.file) {
        imagemPath = req.file.path;
    }

    // Converter ativo para boolean
    const ativoBoolean = ativo === 'true' || ativo === true || ativo === '1';

    const result = await pool.query(
        'INSERT INTO vinhos (nome, tipo, uva, pais_origem, pais_codigo, bandeira_url, ano, guarda, harmonizacao, descricao, preco, imagem, ativo, ficha_tecnica, estoque_fisico, promocao_ativa, promocao_tipo, promocao_valor) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18) RETURNING id',
        [nome, tipo, uva, pais_origem || null, pais_codigo || null, bandeira_url || null, ano, guarda || '', harmonizacao || '', descricao || '', preco, imagemPath, ativoBoolean, JSON.stringify(req.body.ficha_tecnica || {}), req.body.estoque_fisico ?? 0, req.body.promocao_ativa ?? false, req.body.promocao_tipo ?? 'percentual', req.body.promocao_valor ?? 0]
    );

    const id = result.rows[0].id;
    const { rows: novoVinho } = await pool.query('SELECT * FROM vinhos WHERE id = $1', [id]);
    
    // Invalidar cache de vinhos
    await cacheService.invalidateVinhosCache();
    logger.info(`Vinho criado: ${nome} (ID: ${id})`);
    
    res.status(201).json(novoVinho[0]);
}));

// PUT - Atualizar vinho (admin only, com upload no Cloudinary)
router.put('/:id', verificarAdminAuth, uploadLimiter, validateId, upload.single('imagem'), validateVinhoUpdate, catchAsync(async (req, res) => {
    req.etapaOperacao = 'atualizar-vinho';
    const { nome, tipo, uva, pais_origem, pais_codigo, bandeira_url, ano, guarda, harmonizacao, descricao, preco, imagemUrl, ativo, removerImagem } = req.body;
    const id = req.params.id;

    if (req.body.estoque_fisico !== undefined && req.body.estoque_versao === undefined) {
        throw new AppError('Reabra o cadastro antes de atualizar o estoque.', 409);
    }

    // Buscar vinho atual
    const { rows: vinhoAtual } = await pool.query('SELECT * FROM vinhos WHERE id = $1', [id]);
    
    if (vinhoAtual.length === 0) {
        throw new AppError('Vinho não encontrado', 404);
    }
    validarPromocaoCadastro({ ...vinhoAtual[0], ...req.body });
    const fichaCombinada = fichaTecnicaSchema.safeParse({ ...vinhoAtual[0].ficha_tecnica, ...req.body.ficha_tecnica });
    if (!fichaCombinada.success) {
        return res.status(400).json({ message: 'Revise a ficha técnica', errors: fichaCombinada.error.issues.map(issue => ({
            field: `ficha_tecnica.${issue.path.join('.')}`, message: issue.message
        })) });
    }

    const deveRemoverImagem = removerImagem === true || removerImagem === 'true' || removerImagem === '1';

    // Determinar qual imagem usar
    let imagemPath = vinhoAtual[0].imagem;

    // Só apagar a imagem anterior depois da gravação: uma disputa de estoque pode recusar a edição.
    const excluirImagemAnterior = (deveRemoverImagem || req.file) && vinhoAtual[0].imagem?.includes('cloudinary.com');

    if (deveRemoverImagem) {
        imagemPath = null; // guardar NULL no banco quando remover
    }

    if (req.file) {
        imagemPath = req.file.path;
    } else if (imagemUrl) {
        imagemPath = imagemUrl;
    }

    // Converter ativo para boolean
    let ativoBoolean = vinhoAtual[0].ativo;
    if (ativo !== undefined && ativo !== null) {
        ativoBoolean = ativo === 'true' || ativo === true || ativo === '1';
    }

    const alteracao = await pool.query(
        'UPDATE vinhos SET nome = $1, tipo = $2, uva = $3, pais_origem = $4, pais_codigo = $5, bandeira_url = $6, ano = $7, guarda = $8, harmonizacao = $9, descricao = $10, preco = $11, imagem = $12, ativo = $13, ficha_tecnica = COALESCE(ficha_tecnica, \'{}\'::jsonb) || $14::jsonb, estoque_fisico = COALESCE($16::int, estoque_fisico), promocao_ativa = COALESCE($18::boolean, promocao_ativa), promocao_tipo = COALESCE($19::text, promocao_tipo), promocao_valor = COALESCE($20::numeric, promocao_valor) WHERE id = $15 AND ($17::int IS NULL OR estoque_versao = $17) RETURNING id',
        [
            nome ?? vinhoAtual[0].nome,
            tipo ?? vinhoAtual[0].tipo,
            uva ?? vinhoAtual[0].uva,
            pais_origem !== undefined ? pais_origem : vinhoAtual[0].pais_origem,
            pais_codigo !== undefined ? pais_codigo : vinhoAtual[0].pais_codigo,
            bandeira_url !== undefined ? bandeira_url : vinhoAtual[0].bandeira_url,
            ano !== undefined ? ano : vinhoAtual[0].ano,
            guarda !== undefined ? guarda : vinhoAtual[0].guarda,
            harmonizacao !== undefined ? harmonizacao : vinhoAtual[0].harmonizacao,
            descricao !== undefined ? descricao : vinhoAtual[0].descricao,
            preco !== undefined ? preco : vinhoAtual[0].preco,
            imagemPath !== undefined ? imagemPath : vinhoAtual[0].imagem,
            ativoBoolean,
            JSON.stringify(req.body.ficha_tecnica || {}),
            id,
            req.body.estoque_fisico ?? null,
            req.body.estoque_fisico !== undefined ? req.body.estoque_versao : null,
            req.body.promocao_ativa ?? null,
            req.body.promocao_tipo ?? null,
            req.body.promocao_valor ?? null
        ]
    );

    if (req.body.estoque_fisico !== undefined && !alteracao.rows.length) {
        throw new AppError('O estoque mudou durante a edição. Reabra o produto, confira a quantidade atual e tente novamente.', 409);
    }
    if (excluirImagemAnterior) {
        try {
            const arquivo = vinhoAtual[0].imagem.split('/').pop();
            await cloudinary.uploader.destroy(`vinhos/${arquivo.split('.')[0]}`);
        } catch (error) { logger.warn('Erro ao deletar imagem antiga do Cloudinary:', error.message); }
    }

    const { rows: vinhoAtualizado } = await pool.query('SELECT * FROM vinhos WHERE id = $1', [id]);
    
    // Invalidar cache
    await cacheService.invalidateVinhosCache();
    logger.info(`Vinho atualizado: ${nome} (ID: ${id})`);
    
    res.json(vinhoAtualizado[0]);
}));

// Alterna/configura a promoção sem regravar preço, imagem, estoque ou outros dados.
router.patch('/:id/promocao', verificarAdminAuth, validateId, validatePromocao, catchAsync(async (req, res) => {
    const { promocao_ativa, promocao_tipo, promocao_valor } = req.body;
    const { rows } = await pool.query(`UPDATE vinhos SET promocao_ativa = COALESCE($2::boolean,promocao_ativa),
        promocao_tipo = COALESCE($3::text,promocao_tipo), promocao_valor = COALESCE($4::numeric,promocao_valor)
        WHERE id = $1 RETURNING *`, [req.params.id, promocao_ativa ?? null, promocao_tipo ?? null, promocao_valor ?? null]);
    if (!rows.length) throw new AppError('Vinho não encontrado', 404);
    await cacheService.invalidateVinhosCache();
    res.json(rows[0]);
}));

// DELETE - Deletar vinho (admin only, e imagem do Cloudinary)
router.delete('/:id', verificarAdminAuth, validateId, catchAsync(async (req, res) => {
    const id = req.params.id;

    // Buscar vinho para deletar imagem do Cloudinary
    const { rows: vinho } = await pool.query('SELECT * FROM vinhos WHERE id = $1', [id]);
    
    if (vinho.length === 0) {
        throw new AppError('Vinho não encontrado', 404);
    }

    // Excluir primeiro no banco: produtos com histórico devem ser apenas inativados.
    try { await pool.query('DELETE FROM vinhos WHERE id = $1', [id]); }
    catch (error) {
        if (error.code === '23503') throw new AppError('Este produto tem pedidos ou movimentações. Inative-o para preservar o histórico.', 409);
        throw error;
    }

    // Deletar imagem do Cloudinary se existir
    if (vinho[0].imagem && vinho[0].imagem.includes('cloudinary.com')) {
        try {
            const urlParts = vinho[0].imagem.split('/');
            const publicIdWithExt = urlParts[urlParts.length - 1];
            const publicId = `vinhos/${publicIdWithExt.split('.')[0]}`;
            await cloudinary.uploader.destroy(publicId);
        } catch (err) {
            logger.warn('Erro ao deletar imagem do Cloudinary:', err.message);
        }
    }

    // Invalidar cache
    await cacheService.invalidateVinhosCache();
    logger.info(`Vinho deletado: ${vinho[0].nome} (ID: ${id})`);
    
    res.json({ message: 'Vinho deletado com sucesso' });
}));

// GET - Filtrar vinhos por tipo - COM CACHE
router.get('/tipo/:tipo', validateVinhoTipo, validateVinhoDetalheQuery, autorizarConsulta, cacheConsultaPublica, catchAsync(async (req, res) => {
    const tipos = req.params.tipo === 'suco_integral'
        ? ['suco_integral_tinto', 'suco_integral_branco'] : [req.params.tipo];
    const { rows: vinhos } = await pool.query(
        'SELECT * FROM vinhos WHERE tipo = ANY($1::text[]) AND (ativo = TRUE OR ativo IS NULL) ORDER BY created_at DESC',
        [tipos]
    );
    res.json(vinhos);
}));

module.exports = router;
