const fs = require('node:fs');
const path = require('node:path');

const ORIGEM_PADRAO = 'https://catalogointerativo.vercel.app';
const MARCA_PADRAO = 'Davini Vinhos Finos';
const DESCRICAO_PADRAO = 'Conheça os rótulos, descubra suas particularidades e encontre o vinho para a sua ocasião.';
const CAPA = '/images/compartilhamento-davini-v2.jpg';
const BLOCO_METADADOS = /<!-- compartilhamento:inicio -->[\s\S]*?<!-- compartilhamento:fim -->/;

function texto(valor, limite = 240) {
    return typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim().slice(0, limite) : '';
}

function escapar(valor) {
    return String(valor).replace(/[&<>"']/g, caractere => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[caractere]);
}

function origemPublica(env) {
    try {
        const url = new URL(env.APP_URL || ORIGEM_PADRAO);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ORIGEM_PADRAO;
        return url.origin;
    } catch (_) { return ORIGEM_PADRAO; }
}

function imagemVinho(imagem, origem) {
    if (typeof imagem !== 'string' || !imagem.trim()) return null;
    try {
        const url = new URL(imagem, origem);
        if (url.protocol !== 'https:' || url.username || url.password) return null;
        url.hash = '';
        const marcador = '/image/upload/';
        if (url.hostname === 'res.cloudinary.com' && url.pathname.includes(marcador)) {
            const [inicio, restante] = url.pathname.split(marcador);
            // URLs assinadas precisam permanecer intactas.
            if (!restante.startsWith('s--')) {
                const partes = restante.split('/');
                const versao = partes.findIndex(parte => /^v\d+$/.test(parte));
                partes.splice(versao < 0 ? 0 : versao, 0, 'c_pad,w_1200,h_630,b_rgb:f7f0e7,q_auto,f_jpg');
                url.pathname = inicio + marcador + partes.join('/');
                return { url: url.href, largura: 1200, altura: 630, tipo: 'image/jpeg' };
            }
        }
        return { url: url.href };
    } catch (_) { return null; }
}

function metadados({ configuracoes = {}, vinho = null, env = process.env, caminho = '/' } = {}) {
    const origem = origemPublica(env);
    const marca = texto(configuracoes.nome_site, 100) || MARCA_PADRAO;
    let titulo = `${marca} | Catálogo de vinhos`;
    let descricao = texto(configuracoes.descricao) || DESCRICAO_PADRAO;
    let url = origem + (caminho === '/catalogo' ? '/catalogo' : '/');
    let imagem = { url: origem + CAPA, largura: 1732, altura: 908, tipo: 'image/jpeg' };
    let imagemAlt = `${marca}: catálogo de vinhos`;
    if (vinho) {
        const nome = texto(vinho.nome, 150);
        titulo = `${nome} | ${marca}`;
        const ficha = vinho.ficha_tecnica && typeof vinho.ficha_tecnica === 'object' ? vinho.ficha_tecnica : {};
        const resumo = [texto(vinho.uva, 80), texto(vinho.pais_origem, 60), vinho.ano ? `Safra ${vinho.ano}` : '',
            Number.isInteger(ficha.volume_ml) && ficha.volume_ml > 0 ? `${ficha.volume_ml} ml` : ''].filter(Boolean).join(' · ');
        descricao = texto(ficha.resumo) || texto(`${resumo ? resumo + '. ' : ''}Conheça este rótulo e suas sugestões de harmonização no catálogo ${marca}.`);
        url += `?vinho=${vinho.id}`;
        const foto = imagemVinho(vinho.imagem, origem);
        if (foto) { imagem = foto; imagemAlt = `${nome} — ${marca}`; }
    }
    const tag = (atributo, nome, valor) => `    <meta ${atributo}="${nome}" content="${escapar(valor)}">`;
    return ['<!-- compartilhamento:inicio -->',
        `    <title>${escapar(titulo)}</title>`,
        tag('property', 'og:title', titulo), tag('property', 'og:description', descricao),
        tag('property', 'og:url', url),
        tag('property', 'og:image', imagem.url), tag('property', 'og:image:secure_url', imagem.url),
        tag('property', 'og:image:alt', imagemAlt),
        ...(imagem.largura ? [tag('property', 'og:image:width', imagem.largura), tag('property', 'og:image:height', imagem.altura), tag('property', 'og:image:type', imagem.tipo)] : []),
        tag('property', 'og:type', 'website'), tag('property', 'og:locale', 'pt_BR'),
        tag('property', 'og:site_name', marca), tag('name', 'description', descricao),
        `    <link rel="canonical" href="${escapar(url)}">`,
        tag('name', 'twitter:card', 'summary_large_image'), tag('name', 'twitter:title', titulo),
        tag('name', 'twitter:description', descricao), tag('name', 'twitter:image', imagem.url),
        tag('name', 'twitter:image:alt', imagemAlt), '    <!-- compartilhamento:fim -->'].join('\n');
}

function idCompartilhado(query) {
    const id = query.vinho;
    return typeof id === 'string' && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647 ? Number(id) : null;
}

function cabecalhosImagemCompartilhamento(res, arquivo) {
    // A capa é pública e deve poder ser incorporada por aplicativos de mensagens.
    if (path.basename(arquivo) === path.basename(CAPA)) res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
}

// O aplicativo pode buscar a capa com um agente diferente do usado no HTML.
// Registre só categorias fixas, sem repassar cabeçalhos ou parâmetros ao log.
function acompanharPrevia(logger) {
    return (req, res, next) => {
        const capa = req.path === CAPA;
        const agente = req.get('user-agent') || '';
        const cliente = /^WhatsApp\//i.test(agente) ? 'WhatsApp'
            : /^(facebookexternalhit|meta-externalagent|meta-externalfetcher)\//i.test(agente) ? 'Meta' : 'outro';
        if (capa || cliente !== 'outro' || req.query.previa === 'davini') {
            const inicio = Date.now();
            const recurso = capa ? 'capa' : idCompartilhado(req.query) ? 'vinho' : 'catalogo';
            res.once('close', () => logger.info('previa-social', {
                cliente, recurso, status: res.statusCode, concluida: res.writableFinished,
                duracaoMs: Date.now() - inicio
            }));
        }
        next();
    };
}

async function comPrazo(promise, prazo) {
    let timeout;
    try {
        return await Promise.race([promise, new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error('COMPARTILHAMENTO_TIMEOUT')), prazo);
        })]);
    } finally { clearTimeout(timeout); }
}

function criarPaginaCatalogo({ pool, logger = console, env = process.env, prazo = 2000,
    template = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8') }) {
    return async (req, res) => {
        let configuracoes = {}, vinho = null;
        const id = idCompartilhado(req.query);
        if (req.path === '/catalogo/') return res.redirect(308, '/catalogo' + (id ? `?vinho=${id}` : ''));
        const caminho = req.path === '/catalogo' ? '/catalogo' : '/';
        try {
            const resultados = await comPrazo(Promise.allSettled([
                pool.query('SELECT nome_site, descricao FROM configuracoes LIMIT 1'),
                id ? pool.query(`SELECT id, nome, uva, pais_origem, ano, imagem, ficha_tecnica FROM vinhos
                    WHERE id = $1 AND (ativo = TRUE OR ativo IS NULL)`, [id]) : Promise.resolve({ rows: [] })
            ]), prazo);
            if (resultados[0].status === 'fulfilled') configuracoes = resultados[0].value.rows[0] || {};
            if (resultados[1].status === 'fulfilled') vinho = resultados[1].value.rows[0] || null;
            if (resultados.some(resultado => resultado.status === 'rejected')) logger.warn('[compartilhamento] Usando prévia alternativa após falha na consulta.');
        } catch (_) { logger.warn('[compartilhamento] Usando prévia alternativa por indisponibilidade do banco.'); }
        res.set('Cache-Control', 'public, max-age=0, must-revalidate');
        // O mesmo HTML é enviado a navegadores e robôs, sem depender de JavaScript.
        res.type('html').send(template.replace(BLOCO_METADADOS, () => metadados({ configuracoes, vinho, env, caminho })));
    };
}

module.exports = { criarPaginaCatalogo, metadados, imagemVinho, idCompartilhado, cabecalhosImagemCompartilhamento, acompanharPrevia, CAPA };
