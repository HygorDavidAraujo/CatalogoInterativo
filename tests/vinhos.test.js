const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { Readable, Writable } = require('node:stream');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');

const root = path.join(__dirname, '..');
const secret = 'chave-exclusiva-dos-testes-de-vinhos';
const quietConsole = { log() {}, error() {}, warn() {}, debug() {} };
const dadosProduto = {
    ano: '2024', bandeira_url: 'https://flagcdn.com/w80/br.png',
    descricao: 'O Espumante Moscatel Branco Jolimont é produzido pela tradicional Vitivinícola Jolimont em Canela, na Serra Gaúcha, utilizando uvas 100% Moscato. Com um teor alcoólico leve de 7,5% vol e potencial de guarda de até dois anos, este rótulo doce é amplamente reconhecido internacionalmente, somando mais de trinta premiações como a Medalha de Ouro no prestigiado Vinalies Internationales em Paris. Visualmente, ele se apresenta como uma bebida brilhante de coloração amarelo-claro com reflexos esverdeados, caracterizada por borbulhas finas, intensas e persistentes. No olfato, revela um aroma delicado e marcante, onde sobressaem notas florais como jasmim, integradas a nuances de frutas brancas e cítricas como pêssego, pera, maçã verde e abacaxi. Em boca, destaca-se por ser muito refrescante e leve, trazendo uma textura cremosa e um equilíbrio perfeito entre sua acidez viva e a doçura natural da uva, deixando um final suave e muito aromático quando servido na temperatura ideal de 6°C a 8°C.',
    guarda: '2 a 3 anos',
    harmonizacao: 'Par perfeito para sobremesas como cheesecakes, tortas de frutas e fondue de chocolate. Ele também acompanha muito bem frutas frescas, queijos suaves como brie e camembert, além de sushis ou pratos asiáticos agridoces.',
    nome: 'Espumante Moscatel Branco Jolimont 750ml', pais_codigo: 'BR',
    pais_origem: 'Brasil', preco: '119.00', tipo: 'espumante', uva: 'Moscatel', ativo: 'true'
};

function carregarModulo(relativePath, overrides = {}, globals = {}) {
    const filename = path.join(root, relativePath);
    const localRequire = createRequire(filename);
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
        module, exports: module.exports, console: quietConsole, __dirname: path.dirname(filename),
        require: name => Object.hasOwn(overrides, name) ? overrides[name] : localRequire(name),
        ...globals
    }, { filename });
    return module.exports;
}

function multipart(fields, file) {
    const boundary = 'vinhos-boundary-unit-test';
    const chunks = [];
    for (const [key, value] of Object.entries(fields)) {
        chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
    }
    if (file) {
        chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="imagem"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
        chunks.push(file.buffer, Buffer.from('\r\n'));
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    return { buffer: Buffer.concat(chunks), boundary };
}

function criarApi(options = {}) {
    const env = { NODE_ENV: 'production', VERCEL: '1', JWT_SECRET: secret };
    if (options.configurado) Object.assign(env, {
        CLOUDINARY_CLOUD_NAME: 'unit-test', CLOUDINARY_API_KEY: 'unit-key', CLOUDINARY_API_SECRET: 'unit-private-secret'
    });
    if (options.env) Object.assign(env, options.env);
    const logs = [];
    const logger = Object.fromEntries(['info', 'warn', 'error', 'debug'].map(level => [level,
        (message, metadata) => logs.push({ level, message, metadata })]));
    const errors = carregarModulo('middleware/errorHandler.js', { '../config/logger': logger }, { process: { env } });
    const uploads = [];
    const cloudinary = {
        config() {},
        uploader: {
            upload_stream(params, callback) {
                uploads.push(params);
                let bytes = 0;
                return new Writable({
                    write(chunk, encoding, next) { bytes += chunk.length; next(); },
                    final(next) {
                        callback(options.erroUpload || null, {
                            secure_url: 'https://res.cloudinary.com/unit-test/image/upload/vinhos/test.png',
                            bytes, public_id: 'vinhos/test'
                        });
                        next();
                    }
                });
            },
            destroy(id, opts, callback) {
                if (typeof opts === 'function') callback = opts;
                if (callback) callback(null, { result: 'ok' });
                return Promise.resolve({ result: 'ok' });
            }
        }
    };
    const configUpload = carregarModulo('config/cloudinary.js', {
        cloudinary: { v2: cloudinary }, '../middleware/errorHandler': errors
    }, { process: { env } });
    const colunas = ['nome', 'tipo', 'uva', 'pais_origem', 'pais_codigo', 'bandeira_url', 'ano', 'guarda', 'harmonizacao', 'descricao', 'preco', 'imagem', 'ativo'];
    let registro = options.vinhoInicial ? { ...options.vinhoInicial } : null;
    const writes = [];
    const queries = [];
    const cacheCalls = [];
    const registros = () => options.vinhos || (registro ? [registro] : []);
    const pool = { async query(sql, params) {
        queries.push({ sql, params });
        if (sql.includes('FROM sessoes_usuario s')) {
            return { rows: [{ id: 7, email: 'admin@example.com', is_admin: options.admin !== false }] };
        }
        if (sql.startsWith('INSERT INTO vinhos') || sql.startsWith('UPDATE vinhos SET')) {
            if (options.erroBanco) throw options.erroBanco;
            writes.push({ sql, params: Array.from(params) });
            const fichaAnterior = sql.startsWith('UPDATE') ? registro?.ficha_tecnica || {} : {};
            registro = { id: 101, ...Object.fromEntries(colunas.map((coluna, index) => [coluna, params[index]])) };
            registro.ficha_tecnica = { ...fichaAnterior, ...JSON.parse(params[13] || '{}') };
            return { rows: [{ id: 101 }], rowCount: 1 };
        }
        if (sql.startsWith('SELECT * FROM vinhos WHERE id')) {
            return { rows: registros().filter(vinho => Number(params[0]) === vinho.id &&
                (!sql.includes('AND (ativo') || vinho.ativo !== false)).map(vinho => ({ ...vinho })) };
        }
        const ativos = registros().filter(vinho => !sql.includes('ativo = TRUE') || vinho.ativo !== false);
        if (sql.startsWith('SELECT COUNT(*)')) return { rows: [{ total: ativos.length }] };
        if (sql.startsWith('SELECT * FROM vinhos WHERE tipo')) return { rows: ativos.filter(vinho => params[0].includes(vinho.tipo)) };
        if (sql.startsWith('SELECT * FROM vinhos')) return { rows: ativos.slice(params[1], params[1] + params[0]) };
        throw new Error(`Consulta inesperada no teste: ${sql}`);
    } };
    const auth = carregarModulo('middleware/auth.js', { '../config/database': { pool } }, { process: { env } });
    const passthrough = (req, res, next) => next();
    const router = carregarModulo('routes/vinhos.js', {
        '../config/database': { pool }, '../config/cloudinary': configUpload,
        '../middleware/auth': auth, '../middleware/rateLimiter': { uploadLimiter: passthrough },
        '../middleware/errorHandler': errors, '../config/logger': logger,
        '../services/cacheService': { cacheMiddleware: (ttl, key) => (req, res, next) => {
            cacheCalls.push(key ? key(req) : req.originalUrl);
            if (options.cacheHit) return res.json(options.cacheHit);
            next();
        }, async invalidateVinhosCache() {} }
    });
    const token = jwt.sign({ id: 7, isAdmin: true }, secret, {
        expiresIn: '7d', jwtid: '11111111-1111-4111-8111-111111111111'
    });

    async function request(method, url, fields = dadosProduto, file = null, requestToken = token) {
        const body = multipart(fields, file);
        const req = Readable.from([body.buffer]);
        Object.assign(req, {
            method, url, originalUrl: `/api/vinhos${url}`, params: {},
            query: require('node:querystring').parse(new URL(url, 'https://catalogo.example.com').search.slice(1)),
            headers: {
                'content-type': `multipart/form-data; boundary=${body.boundary}`,
                'content-length': String(body.buffer.length),
                ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {})
            }
        });
        return new Promise((resolve, reject) => {
            const res = {
                statusCode: 200,
                headers: {},
                set(name, value) { this.headers[name] = value; return this; },
                status(code) { this.statusCode = code; return this; },
                json(data) { resolve(JSON.parse(JSON.stringify({ status: this.statusCode, body: data, headers: this.headers }))); }
            };
            router.handle(req, res, error => {
                if (!error) return reject(new Error('Rota não encontrada'));
                errors.transformKnownErrors(error, req, res, normalized => errors.errorHandler(normalized, req, res, reject));
            });
        });
    }
    return { request, uploads, writes, queries, cacheCalls, logs, token, errors, env, getRegistro: () => registro };
}

const imagemPequena = () => ({
    name: 'Espumante moscatel Branco.png', type: 'image/png', buffer: Buffer.alloc(Math.round(1.13 * 1024 * 1024))
});

const produtosVisibilidade = [
    { id: 101, ...dadosProduto, ano: 2024, preco: 119, ativo: true },
    { id: 102, ...dadosProduto, nome: 'Produto oculto', ano: 2024, preco: 99, ativo: false }
];

test('catálogo público lista somente ativos e usa um novo namespace de cache', async () => {
    const api = criarApi({ vinhos: produtosVisibilidade });
    const result = await api.request('GET', '/', {}, null, null);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.map(vinho => vinho.id), [101]);
    assert.equal(result.body.pagination.total, 1);
    assert.match(api.cacheCalls[0], /^cache:\/api\/vinhos:v4:/);
});

for (const modo of ['anonimo', 'cliente', 'token-invalido']) {
    test(`consulta administrativa recusa ${modo} antes de ler cache com produtos ocultos`, async () => {
        const api = criarApi({ admin: modo !== 'cliente', vinhos: produtosVisibilidade,
            cacheHit: { data: produtosVisibilidade } });
        const token = modo === 'anonimo' ? null : modo === 'token-invalido' ? 'invalido' : api.token;
        for (const url of ['/?admin=true', '/102?admin=true']) {
            const result = await api.request('GET', url, {}, null, token);
            assert.equal(result.status, modo === 'cliente' ? 403 : 401);
            assert.equal(result.body.data, undefined);
        }
        assert.equal(api.cacheCalls.length, 0);
        assert.equal(api.queries.some(query => query.sql.includes('FROM vinhos')), false);
    });
}

test('administrador autenticado consulta inativos sem cache compartilhado', async () => {
    const api = criarApi({ vinhos: produtosVisibilidade, cacheHit: { data: [] } });
    const lista = await api.request('GET', '/?admin=true');
    assert.equal(lista.status, 200);
    assert.equal(lista.body.data.length, 2);
    assert.equal(lista.headers['Cache-Control'], 'private, no-store');
    const detalhe = await api.request('GET', '/102?admin=true');
    assert.equal(detalhe.status, 200);
    assert.equal(detalhe.body.ativo, false);
    assert.equal(api.cacheCalls.length, 0);
});

test('consulta por ID não revela produto oculto nem reaproveita detalhes em cache', async () => {
    const api = criarApi({ vinhos: produtosVisibilidade, cacheHit: produtosVisibilidade[1] });
    for (const token of [null, api.token]) {
        const result = await api.request('GET', '/102', {}, null, token);
        assert.equal(result.status, 404);
        assert.equal(result.body.nome, undefined);
    }
    assert.equal((await api.request('GET', '/101', {}, null, null)).status, 200);
    assert.equal(api.cacheCalls.length, 0);
});

for (const url of ['/?page=-1', '/?page=0', '/?page=1.5', '/?page=1&page=2', '/?limit=0', '/?limit=101',
    '/?order=DESC&order=ASC', '/?order=DROP', '/?orderBy=senha', '/?admin=1', '/0', '/2147483648', '/abc']) {
    test(`parâmetros inválidos são recusados antes do banco: ${url}`, async () => {
        const api = criarApi();
        const result = await api.request('GET', url, {}, null, null);
        assert.equal(result.status, 400);
        assert.equal(api.queries.length, 0);
        assert.equal(api.cacheCalls.length, 0);
    });
}

test('filtro de sucos agrupa os dois tipos válidos no banco e não retorna ocultos', async () => {
    const api = criarApi({ vinhos: [
        { ...produtosVisibilidade[0], tipo: 'suco_integral_tinto' },
        { ...produtosVisibilidade[0], id: 103, tipo: 'suco_integral_branco' },
        { ...produtosVisibilidade[1], tipo: 'suco_integral_branco' }
    ] });
    const result = await api.request('GET', '/tipo/suco_integral', {}, null, null);
    assert.equal(result.status, 200);
    assert.equal(result.body.length, 2);
    const invalido = await api.request('GET', '/tipo/inexistente', {}, null, null);
    assert.equal(invalido.status, 400);
});

for (const [campo, valor] of [
    ['preco', '-1'], ['preco', '0'], ['preco', '1.001'], ['preco', '1000000'], ['preco', ''], ['preco', 'NaN'],
    ['ano', '1899'], ['ano', String(new Date().getFullYear() + 2)], ['ano', '2024.5'],
    ['uva', ''], ['uva', ' '], ['nome', '  '], ['tipo', 'suco_integral'], ['estoque', '10']
]) {
    test(`cadastro e edição recusam ${campo} inválido (${valor}) sem gravar`, async () => {
        const api = criarApi({ vinhoInicial: produtosVisibilidade[0] });
        const criar = await api.request('POST', '/', { ...dadosProduto, [campo]: valor });
        const editar = await api.request('PUT', '/101', { [campo]: valor });
        assert.equal(criar.status, 400);
        assert.equal(editar.status, 400);
        assert.equal(api.writes.length, 0);
    });
}

test('cadastro exige uva e safra; edição parcial mantém ativo e demais campos', async () => {
    for (const campo of ['uva', 'ano']) {
        const api = criarApi();
        const campos = { ...dadosProduto };
        delete campos[campo];
        assert.equal((await api.request('POST', '/', campos)).status, 400);
        assert.equal(api.writes.length, 0);
    }
    const api = criarApi({ vinhoInicial: { ...produtosVisibilidade[0], ativo: false } });
    const result = await api.request('PUT', '/101', { preco: '10.50' });
    assert.equal(result.status, 200);
    assert.equal(result.body.preco, 10.5);
    assert.equal(result.body.ano, 2024);
    assert.equal(result.body.ativo, false);
    assert.equal((await api.request('PUT', '/101', {})).status, 400);
});

test('cadastro multipart persiste ficha técnica opcional e produto sem safra', async () => {
    const api = criarApi();
    const ficha = { produtor: 'Jolimont', regiao: 'Serra Gaúcha', volume_ml: 750, teor_alcoolico: 7.5,
        corpo: 'leve', docura: 'doce', temperatura_min: 6, temperatura_max: 8, fonte_url: 'https://example.com/ficha' };
    const result = await api.request('POST', '/', { ...dadosProduto, ano: '', ficha_tecnica: JSON.stringify(ficha) });
    assert.equal(result.status, 201);
    assert.equal(result.body.ano, null);
    assert.deepEqual(result.body.ficha_tecnica, ficha);
});

test('editar parcialmente a ficha preserva campos anteriores e permite limpar valores', async () => {
    const api = criarApi({ vinhoInicial: { ...produtosVisibilidade[0], ficha_tecnica: { produtor: 'Produtor', volume_ml: 750, corpo: 'leve' } } });
    const updated = await api.request('PUT', '/101', { ficha_tecnica: JSON.stringify({ corpo: 'medio' }) });
    assert.equal(updated.status, 200);
    assert.deepEqual(updated.body.ficha_tecnica, { produtor: 'Produtor', volume_ml: 750, corpo: 'medio' });
    const cleared = await api.request('PUT', '/101', { ficha_tecnica: JSON.stringify({ corpo: null }) });
    assert.equal(cleared.body.ficha_tecnica.corpo, null);
    assert.equal(cleared.body.ficha_tecnica.produtor, 'Produtor');
    assert.equal(cleared.body.ficha_tecnica.volume_ml, 750);
});

for (const ficha of [[], null, 'texto', { campo_inexistente: 'teste' }, { volume_ml: 0 }, { volume_ml: 750.5 },
    { teor_alcoolico: 31 }, { teor_alcoolico: -1 }, { corpo: 'inventado' }, { docura: 'inventado' },
    { temperatura_min: 10, temperatura_max: 6 }, { temperatura_min: -1 }, { resumo: 'x'.repeat(281) },
    { fonte_url: 'javascript:alert(1)' }, { fonte_url: 'https://usuario:senha@example.com/' }]) {
    test(`ficha técnica inválida é recusada antes de gravar: ${JSON.stringify(ficha).slice(0, 80)}`, async () => {
        const api = criarApi({ vinhoInicial: produtosVisibilidade[0] });
        for (const [method, url] of [['POST', '/'], ['PUT', '/101']]) {
            const result = await api.request(method, url, { ...dadosProduto, ficha_tecnica: JSON.stringify(ficha) });
            assert.equal(result.status, 400);
        }
        assert.equal(api.writes.length, 0);
    });
}

test('intervalo de temperatura é validado também ao combinar edição parcial com dados salvos', async () => {
    const api = criarApi({ vinhoInicial: { ...produtosVisibilidade[0], ficha_tecnica: { temperatura_min: 6, temperatura_max: 8 } } });
    const result = await api.request('PUT', '/101', { ficha_tecnica: JSON.stringify({ temperatura_min: 12 }) });
    assert.equal(result.status, 400);
    assert.equal(api.writes.length, 0);
    assert.equal(result.body.errors[0].field, 'ficha_tecnica.temperatura_max');
});

test('imagem de 1,13 MB sem Cloudinary configurado retorna diagnóstico e não grava produto', async () => {
    const api = criarApi();
    const result = await api.request('POST', '/', dadosProduto, imagemPequena());
    assert.equal(result.status, 503);
    assert.equal(result.body.code, 'UPLOAD_NOT_CONFIGURED');
    assert.match(result.body.message, /não está configurado/);
    assert.equal(api.uploads.length, 0);
    assert.equal(api.writes.length, 0);
    assert.equal(api.logs.at(-1).metadata.etapa, 'upload-imagem');
    assert.deepEqual(Array.from(api.logs.at(-1).metadata.missingVariables), ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']);
});

test('dados do produto informado e imagem de 1,13 MB passam por multipart, validação e gravação', async () => {
    const api = criarApi({ configurado: true });
    const result = await api.request('POST', '/', dadosProduto, imagemPequena());
    assert.equal(result.status, 201);
    assert.equal(result.body.nome, dadosProduto.nome);
    assert.equal(result.body.ano, 2024);
    assert.equal(result.body.preco, 119);
    assert.equal(result.body.pais_codigo, 'BR');
    assert.equal(result.body.bandeira_url, dadosProduto.bandeira_url);
    assert.equal(result.body.descricao, dadosProduto.descricao);
    assert.equal(result.body.ativo, true);
    assert.match(result.body.imagem, /^https:\/\/res.cloudinary.com\//);
    assert.equal(api.writes.length, 1);
    assert.equal(api.uploads.length, 1);
});

test('cadastro sem foto não exige credenciais de upload', async () => {
    const api = criarApi();
    const result = await api.request('POST', '/');
    assert.equal(result.status, 201);
    assert.equal(api.uploads.length, 0);
    assert.equal(result.body.imagem, '');
});

test('imagem por URL é preservada e não exige Cloudinary configurado', async () => {
    const api = criarApi();
    const imagemUrl = 'https://example.com/foto.png';
    const result = await api.request('POST', '/', { ...dadosProduto, imagemUrl });
    assert.equal(result.status, 201);
    assert.equal(result.body.imagem, imagemUrl);
    assert.equal(result.body.pais_codigo, 'BR');
    assert.equal(api.uploads.length, 0);
});

test('edição por URL mantém os campos novos e o restante do cadastro', async () => {
    const api = criarApi({ vinhoInicial: { id: 101, ...dadosProduto, ano: 2024, preco: 119, ativo: false, imagem: 'https://example.com/antiga.png' } });
    const result = await api.request('PUT', '/101', { imagemUrl: 'https://example.com/nova.png', pais_codigo: 'br', bandeira_url: dadosProduto.bandeira_url });
    assert.equal(result.status, 200);
    assert.equal(result.body.imagem, 'https://example.com/nova.png');
    assert.equal(result.body.pais_codigo, 'BR');
    assert.equal(result.body.nome, dadosProduto.nome);
    assert.equal(result.body.ativo, false);
    assert.equal(api.uploads.length, 0);
});

test('URL inválida ou com javascript é recusada antes da gravação', async () => {
    for (const imagemUrl of ['javascript:alert(1)', 'url-invalida', 'https://usuario:senha@example.com/foto.png']) {
        const api = criarApi();
        const result = await api.request('POST', '/', { ...dadosProduto, imagemUrl });
        assert.equal(result.status, 400);
        assert.equal(api.writes.length, 0);
    }
});

test('falha de autenticação do provedor é tratada e segredos não aparecem em logs ou resposta', async () => {
    const api = criarApi({ configurado: true, erroUpload: { http_code: 401, message: 'Invalid credential unit-private-secret' } });
    const result = await api.request('POST', '/', dadosProduto, imagemPequena());
    assert.equal(result.status, 503);
    assert.equal(result.body.code, 'UPLOAD_AUTH_FAILED');
    assert.equal(api.writes.length, 0);
    assert.equal(JSON.stringify(result).includes('unit-private-secret'), false);
    assert.equal(JSON.stringify(api.logs).includes('unit-private-secret'), false);
    assert.match(api.logs.at(-1).metadata.causeMessage, /REDACTED/);
});

test('falha do serviço de imagens não grava dados nem vira erro desconhecido', async () => {
    const api = criarApi({ configurado: true, erroUpload: { http_code: 500, message: 'Provider unavailable' } });
    const result = await api.request('POST', '/', dadosProduto, imagemPequena());
    assert.equal(result.status, 502);
    assert.equal(result.body.code, 'UPLOAD_FAILED');
    assert.equal(api.writes.length, 0);
    assert.equal(api.logs.at(-1).metadata.providerStatus, 500);
});

test('formato de arquivo não suportado retorna erro 400 sem chamar provedor', async () => {
    const api = criarApi({ configurado: true });
    const result = await api.request('POST', '/', dadosProduto, { name: 'foto.svg', type: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    assert.equal(result.status, 400);
    assert.match(result.body.message, /JPG, PNG ou WebP/);
    assert.equal(api.uploads.length, 0);
});

test('limite de tamanho do Multer retorna 413 e não grava produto', async () => {
    const api = criarApi({ configurado: true });
    const result = await api.request('POST', '/', dadosProduto, { ...imagemPequena(), buffer: Buffer.alloc(6 * 1024 * 1024) });
    assert.equal(result.status, 413);
    assert.equal(result.body.code, 'LIMIT_FILE_SIZE');
    assert.equal(api.writes.length, 0);
});

test('falha no banco identifica a etapa no log sem expor detalhes ao navegador', async () => {
    const api = criarApi({ erroBanco: new Error('database internal detail') });
    const result = await api.request('POST', '/');
    assert.equal(result.status, 500);
    assert.equal(result.body.message.includes('database internal detail'), false);
    assert.equal(api.logs.at(-1).metadata.etapa, 'cadastrar-vinho');
    assert.equal(api.logs.at(-1).metadata.errorMessage, 'database internal detail');
});

test('cadastro e upload continuam restritos a administradores autenticados', async () => {
    const api = criarApi({ configurado: true, admin: false });
    assert.equal((await api.request('POST', '/', dadosProduto, imagemPequena())).status, 403);
    assert.equal((await api.request('POST', '/', dadosProduto, imagemPequena(), null)).status, 401);
    assert.equal(api.writes.length, 0);
    assert.equal(api.uploads.length, 0);
});

function criarFormulario(fetchImpl, options = {}) {
    const fields = {};
    for (const [key, value] of Object.entries(dadosProduto)) {
        const id = ({ pais_origem: 'pais-origem', pais_codigo: 'pais-codigo', bandeira_url: 'bandeira-url' })[key] || key;
        fields[id] = { value, checked: key === 'ativo', disabled: false, addEventListener() {} };
    }
    fields['imagem-url'] = { value: '', disabled: false };
    fields['estoque-fisico'] = { value: '0', disabled: false };
    fields['estoque-versao'] = { value: '0', disabled: false };
    fields['btn-cancelar'] = { disabled: false, addEventListener() {} };
    const button = { disabled: false, innerHTML: 'Salvar Vinho' };
    const handlers = [];
    const form = {
        dataset: {}, addEventListener(event, handler) { if (event === 'submit') handlers.push(handler); },
        querySelector: () => button,
        querySelectorAll: () => [...Object.values(fields), button]
    };
    fields['form-vinho'] = form;
    const mensagens = [];
    let limpezas = 0;
    let atualizacoes = 0;
    const context = {
        document: { addEventListener() {}, getElementById: id => fields[id] || null },
        window: { FichaVinho: require('../js/ficha-vinho'), authManager: { obterToken: () => options.token || 'token-simulado' } },
        localStorage: { getItem: () => null }, API_URL: '/api', FormData,
        console: quietConsole, fetch: fetchImpl
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(root, 'js/api-admin.js'), 'utf8'), context);
    context.mostrarMensagem = (texto, tipo) => mensagens.push({ texto, tipo });
    context.limparFormulario = () => { limpezas++; };
    context.renderizarListaAdmin = async () => {
        atualizacoes++;
        if (options.falharLista) throw new Error('Falha ao carregar lista');
    };
    context.configurarFormulario();
    return { context, fields, form, button, handlers, mensagens,
        getLimpezas: () => limpezas, getAtualizacoes: () => atualizacoes,
        submit: () => handlers[0]({ preventDefault() {} }) };
}

test('formulário recebe diagnóstico de upload ausente e preserva os dados para nova tentativa', async () => {
    const api = criarApi();
    const pagina = criarFormulario(async (url, options) => {
        const fields = {};
        let foto;
        for (const [key, value] of options.body.entries()) {
            if (typeof value.arrayBuffer === 'function') {
                foto = { name: value.name, type: value.type, buffer: Buffer.from(await value.arrayBuffer()) };
            } else fields[key] = value;
        }
        const result = await api.request(options.method, '/', fields, foto);
        return { ok: result.status < 400, status: result.status, json: async () => result.body };
    }, { token: api.token });
    const foto = imagemPequena();
    pagina.context.fileFixture = new File([foto.buffer], foto.name, { type: foto.type });
    vm.runInContext('imagemUpload = fileFixture;', pagina.context);
    await pagina.submit();
    assert.equal(pagina.getLimpezas(), 0);
    assert.equal(pagina.getAtualizacoes(), 0);
    assert.equal(pagina.fields.nome.value, dadosProduto.nome);
    assert.equal(pagina.fields.descricao.value, dadosProduto.descricao);
    assert.equal(pagina.button.disabled, false);
    assert.match(pagina.mensagens[0].texto, /não está configurado/);
    assert.deepEqual(pagina.mensagens.map(mensagem => mensagem.tipo), ['erro']);
});

test('formulário serializa a ficha e o estado sem safra, preservando campos após erro', async () => {
    let enviado;
    const pagina = criarFormulario(async (url, options) => {
        enviado = Object.fromEntries(options.body.entries());
        return { ok: false, status: 400, json: async () => ({ message: 'Revise a ficha' }) };
    });
    pagina.fields['sem-safra'] = { checked: true };
    pagina.fields['ficha-produtor'] = { value: 'Produtor de Teste' };
    pagina.fields['ficha-volume_ml'] = { value: '750' };
    pagina.fields['ficha-teor_alcoolico'] = { value: '7.5' };
    pagina.fields['ficha-corpo'] = { value: 'leve' };
    pagina.fields['ficha-temperatura_min'] = { value: '' };
    await pagina.submit();
    assert.equal(enviado.ano, '');
    assert.deepEqual(JSON.parse(enviado.ficha_tecnica), { produtor: 'Produtor de Teste', volume_ml: 750,
        teor_alcoolico: 7.5, corpo: 'leve', temperatura_min: null });
    assert.equal(pagina.getLimpezas(), 0);
    assert.equal(pagina.fields['ficha-produtor'].value, 'Produtor de Teste');
});

test('migração da ficha é aditiva e não regrava os produtos ou pedidos existentes', () => {
    const sql = fs.readFileSync(path.join(root, 'database/migrations/20261119_ficha_tecnica_vinhos.sql'), 'utf8');
    assert.match(sql, /ADD COLUMN IF NOT EXISTS ficha_tecnica JSONB NOT NULL DEFAULT '\{\}'::jsonb/);
    assert.match(sql, /ALTER COLUMN ano DROP NOT NULL/);
    assert.match(sql, /vinhos_ficha_tecnica_objeto/);
    assert.match(sql, /vinhos_ficha_temperaturas/);
    assert.doesNotMatch(sql, /\b(?:DELETE|UPDATE|TRUNCATE)\b|DROP (?:TABLE|COLUMN|DATABASE)/i);
});

test('envios repetidos e configuração repetida não duplicam requisições nem mostram sucesso antecipado', async () => {
    let concluir;
    let chamadas = 0;
    const pagina = criarFormulario(() => {
        chamadas++;
        return new Promise(resolve => { concluir = resolve; });
    });
    pagina.context.configurarFormulario();
    assert.equal(pagina.handlers.length, 1);
    const primeira = pagina.submit();
    await pagina.submit();
    assert.equal(chamadas, 1);
    assert.equal(pagina.button.disabled, true);
    assert.equal(pagina.mensagens.length, 0);
    concluir({ ok: true, status: 201 });
    await primeira;
    assert.deepEqual(pagina.mensagens.map(mensagem => mensagem.tipo), ['sucesso']);
    assert.equal(pagina.getLimpezas(), 1);
    assert.equal(pagina.getAtualizacoes(), 1);
    assert.equal(pagina.button.disabled, false);
    assert.equal(pagina.fields['btn-cancelar'].disabled, false);
});

test('formulário mostra mensagem e campos inválidos recebidos da API em vez de erro genérico', async () => {
    const pagina = criarFormulario(async () => ({
        ok: false, status: 400, json: async () => ({ message: 'Dados inválidos', errors: [{ field: 'preco', message: 'Preço inválido' }] })
    }));
    await pagina.submit();
    assert.equal(pagina.mensagens[0].texto, 'Preço inválido');
    assert.equal(pagina.getLimpezas(), 0);
    assert.equal(pagina.button.disabled, false);
});

test('413 sem JSON devolve orientação de tamanho sem apagar formulário', async () => {
    const pagina = criarFormulario(async () => ({ ok: false, status: 413, json: async () => { throw new Error('Resposta não JSON'); } }));
    await pagina.submit();
    assert.match(pagina.mensagens[0].texto, /Reduza o arquivo/);
    assert.equal(pagina.getLimpezas(), 0);
});

test('falha ao atualizar lista após salvar não informa que o cadastro falhou', async () => {
    const pagina = criarFormulario(async () => ({ ok: true, status: 201 }), { falharLista: true });
    await pagina.submit();
    assert.equal(pagina.getLimpezas(), 1);
    assert.match(pagina.mensagens.at(-1).texto, /produto foi salvo/);
    assert.equal(pagina.button.disabled, false);
});

test('logger de produção preserva mensagem e metadados em JSON sem códigos de cor', async () => {
    const winston = require('winston');
    const Transport = require('winston-transport');
    const linhas = [];
    class ConsoleTeste extends Transport {
        log(info, callback) { linhas.push(info[Symbol.for('message')]); callback(); }
    }
    const logger = carregarModulo('config/logger.js', {
        winston: { ...winston, transports: { ...winston.transports, Console: ConsoleTeste } }
    }, { process: { env: { NODE_ENV: 'production', VERCEL: '1' } } });
    logger.error('Erro no servidor', { errorMessage: 'Detalhe do upload', code: 'UPLOAD_FAILED', etapa: 'upload-imagem' });
    const terminou = once(logger, 'finish');
    logger.end();
    await terminou;
    const registro = JSON.parse(linhas[0]);
    assert.equal(registro.level, 'error');
    assert.equal(registro.message, 'Erro no servidor');
    assert.equal(registro.errorMessage, 'Detalhe do upload');
    assert.equal(registro.code, 'UPLOAD_FAILED');
    assert.equal(registro.etapa, 'upload-imagem');
    assert.equal(linhas[0].includes(String.fromCharCode(27)), false);
});
