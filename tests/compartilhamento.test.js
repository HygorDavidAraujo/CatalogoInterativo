const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { PGlite } = require('@electric-sql/pglite');
const { criarPaginaCatalogo, metadados, imagemVinho, cabecalhosImagemCompartilhamento, acompanharPrevia, CAPA } = require('../services/compartilhamentoService');

const origem = 'https://catalogointerativo.vercel.app';
const env = { APP_URL: origem };
const capa = `${origem}/images/compartilhamento-davini-v2.jpg`;

function atributo(html, chave, tipo = 'property') {
    return html.match(new RegExp(`<meta ${tipo}="${chave}" content="([^"]*)">`))?.[1];
}

async function servidor(t, pool, extras = {}) {
    const app = express();
    if (extras.logger) app.get(['/', '/index.html', '/catalogo', CAPA], acompanharPrevia(extras.logger));
    app.use((req,res,next) => { res.set('Cross-Origin-Resource-Policy','same-origin'); next(); });
    app.get(['/', '/index.html', '/catalogo'], criarPaginaCatalogo({ pool, env, logger: { warn() {} }, ...extras }));
    app.use('/images', express.static(path.join(__dirname, '../images'), { setHeaders: cabecalhosImagemCompartilhamento }));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    t.after(() => new Promise(resolve => server.close(resolve)));
    return async (url = '/', headers = {}) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { headers });
        return { status: response.status, headers: response.headers, url: response.url, html: await response.text() };
    };
}

test('prévia do catálogo e dos vinhos é entregue no HTML, sem executar JavaScript', async t => {
    const db = new PGlite(); t.after(() => db.close());
    await db.exec(`CREATE TABLE configuracoes (nome_site TEXT, descricao TEXT);
        INSERT INTO configuracoes VALUES ('Davini Vinhos Finos', 'Uma seleção de vinhos para descobrir.');
        CREATE TABLE vinhos (id INTEGER PRIMARY KEY, nome TEXT, uva TEXT, pais_origem TEXT, ano INTEGER,
            imagem TEXT, ficha_tecnica JSONB, ativo BOOLEAN);
        INSERT INTO vinhos VALUES
        (1,'Merlot Reserva','Merlot','Brasil',2024,'https://res.cloudinary.com/demo/image/upload/v123/vinhos/merlot.png','{"volume_ml":750}',TRUE),
        (2,'Rótulo secreto inativo','Tannat','Brasil',2023,NULL,'{}',FALSE),
        (3,'Vinho legado','Chardonnay','Brasil',NULL,NULL,'{}',NULL),
        (4,'Lote "Especial" <script>alert(1)</script> & Reserva','Merlot','Brasil',2024,'javascript:alert(1)','{}',TRUE);`);
    const pool = { query: (sql, params) => db.query(sql, params) };
    const request = await servidor(t, pool);

    await t.test('página principal fornece capa, descrição, canonical e cartões sociais completos', async () => {
        const r = await request();
        assert.equal(r.status, 200);
        assert.equal(atributo(r.html, 'og:title'), 'Davini Vinhos Finos | Catálogo de vinhos');
        assert.equal(atributo(r.html, 'og:image'), capa);
        assert.equal(atributo(r.html, 'og:description'), 'Uma seleção de vinhos para descobrir.');
        assert.equal(atributo(r.html, 'twitter:card', 'name'), 'summary_large_image');
        assert.equal(atributo(r.html, 'og:locale'), 'pt_BR');
        assert.equal((r.html.match(/<title>/g) || []).length, 1);
        assert.equal((r.html.match(/property="og:title"/g) || []).length, 1);
        assert.match(r.html, /id="modal-vinho"/);
        assert.match(r.headers.get('cache-control'), /max-age=0/);
    });
    await t.test('link individual tem nome, origem e foto com proporção própria de compartilhamento', async () => {
        const r = await request('/?vinho=1', { 'User-Agent': 'WhatsApp/2.0' });
        assert.equal(atributo(r.html, 'og:title'), 'Merlot Reserva | Davini Vinhos Finos');
        assert.equal(atributo(r.html, 'og:url'), `${origem}/?vinho=1`);
        assert.match(atributo(r.html, 'og:description'), /Merlot · Brasil · Safra 2024 · 750 ml/);
        assert.match(atributo(r.html, 'og:image'), /c_pad,w_1200,h_630,b_rgb:f7f0e7,q_auto,f_jpg\/v123/);
        assert.equal(atributo(r.html, 'og:image:type'), 'image/jpeg');
        assert.equal(atributo(r.html, 'og:image:width'), '1200');
        assert.equal((await request('/?vinho=1')).html, r.html);
    });
    await t.test('index.html mantém o mesmo link individual e a mesma prévia da raiz', async () => {
        assert.equal((await request('/index.html?vinho=1')).html, (await request('/?vinho=1')).html);
    });
    await t.test('endereço catalogo oferece prévia própria, inclusive para vinho e barra final', async () => {
        const geral = await request('/catalogo', { 'User-Agent': 'WhatsApp/2.2236.3 N' });
        assert.equal(atributo(geral.html, 'og:url'), `${origem}/catalogo`);
        assert.equal(atributo(geral.html, 'og:image'), capa);
        const vinho = await request('/catalogo?vinho=1');
        assert.equal(atributo(vinho.html, 'og:title'), 'Merlot Reserva | Davini Vinhos Finos');
        assert.equal(atributo(vinho.html, 'og:url'), `${origem}/catalogo?vinho=1`);
        const barra = await request('/catalogo/?vinho=1');
        assert.match(barra.url, /\/catalogo\?vinho=1$/);
        assert.equal(barra.html, vinho.html);
    });
    await t.test('metadados cabem no trecho de HTML consultado pelo WhatsApp', async () => {
        const r = await request('/catalogo', { 'User-Agent': 'WhatsApp/2.22.20.72 A' });
        const inicio = Buffer.from(r.html).subarray(0, 300000).toString();
        for (const tag of ['og:title', 'og:description', 'og:url', 'og:image']) assert.ok(atributo(inicio, tag));
        assert.equal(atributo(inicio, 'og:image:type'), 'image/jpeg');
    });
    await t.test('ocultos, inexistentes, duplicados e IDs inválidos recebem só a prévia geral', async () => {
        for (const query of ['vinho=2', 'vinho=999', 'vinho=1&vinho=2', 'vinho[]=1', 'vinho=-1', 'vinho=1.5',
            'vinho=2147483648', 'vinho=%3Cscript%3E', 'vinho=2&admin=true']) {
            const r = await request('/?' + query);
            assert.equal(r.status, 200, query);
            assert.equal(atributo(r.html, 'og:url'), `${origem}/`, query);
            assert.equal(atributo(r.html, 'og:image'), capa, query);
            assert.doesNotMatch(r.html, /Rótulo secreto inativo/);
        }
    });
    await t.test('produto legado ativo e produto sem imagem usam a capa como alternativa', async () => {
        const r = await request('/?vinho=3');
        assert.equal(atributo(r.html, 'og:title'), 'Vinho legado | Davini Vinhos Finos');
        assert.equal(atributo(r.html, 'og:image'), capa);
    });
    await t.test('escape protege atributos e não permite imagem javascript', async () => {
        const r = await request('/?vinho=4');
        assert.match(atributo(r.html, 'og:title'), /&quot;Especial&quot; &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp;/);
        assert.equal(atributo(r.html, 'og:image'), capa);
        assert.doesNotMatch(r.html, /<script>alert\(1\)<\/script>/);
    });
    await t.test('host forjado e parâmetros privados não entram no canonical nem na prévia', async () => {
        const r = await request('/?vinho=1&token=segredo-de-teste&utm_source=campanha', { Host: 'site-forjado.invalid', 'X-Forwarded-Host': 'site-forjado.invalid' });
        assert.equal(atributo(r.html, 'og:url'), `${origem}/?vinho=1`);
        assert.doesNotMatch(r.html, /segredo-de-teste|site-forjado.invalid/);
    });
    await t.test('inativar o vinho remove sua prévia na requisição seguinte', async () => {
        await db.exec('UPDATE vinhos SET ativo=FALSE WHERE id=1');
        const r = await request('/?vinho=1');
        assert.equal(atributo(r.html, 'og:url'), `${origem}/`);
        assert.doesNotMatch(r.html, /Merlot Reserva/);
    });
});

test('prévia da raiz tem os dados essenciais no primeiro KB e registra as duas consultas sem dados pessoais', async t => {
    const eventos = [];
    const logger = { info: (_, dados) => eventos.push(dados) };
    const request = await servidor(t, { query: async () => ({ rows: [] }) }, { logger });
    const normal = await request('/');
    const pagina = await request('/?previa=davini&token=privado', { 'User-Agent': 'WhatsApp/2.22.20.72 A' });
    assert.equal(pagina.html, normal.html);
    const inicio = Buffer.from(pagina.html).subarray(0, 1024).toString();
    assert.equal(atributo(inicio, 'og:image'), capa);
    assert.equal(atributo(inicio, 'og:url'), origem + '/');
    assert.ok(atributo(inicio, 'og:title') && atributo(inicio, 'og:description'));
    await request(CAPA, { Range: 'bytes=0-2047', 'User-Agent': 'outro-privado' });
    assert.deepEqual(eventos.map(e => [e.cliente, e.recurso, e.status, e.concluida]), [
        ['WhatsApp', 'catalogo', 200, true], ['outro', 'capa', 206, true]
    ]);
    assert.doesNotMatch(JSON.stringify(eventos), /privado|2\.22|127\.0\.0\.1/);
});

test('falha e demora no banco preservam página e capa padrão', async t => {
    for (const pool of [{ query: async () => { throw new Error('detalhe interno do banco'); } },
        { query: () => new Promise(() => {}) }]) {
        const request = await servidor(t, pool, { prazo: 25 });
        const r = await request('/?vinho=1');
        assert.equal(r.status, 200); assert.equal(atributo(r.html, 'og:image'), capa);
        assert.match(r.html, /id="modal-vinho"/); assert.doesNotMatch(r.html, /detalhe interno/);
    }
});

test('imagem tem dimensões declaradas no HTML e permanece disponível como asset público', async t => {
    const arquivo = fs.readFileSync(path.join(__dirname, '../images/compartilhamento-davini-v2.jpg'));
    assert.equal(arquivo.readUInt16BE(0), 0xffd8);
    let largura, altura;
    for (let pos = 2; pos < arquivo.length;) {
        assert.equal(arquivo[pos], 0xff);
        const marcador = arquivo[pos + 1];
        if ([0xc0,0xc1,0xc2].includes(marcador)) {
            altura = arquivo.readUInt16BE(pos + 5); largura = arquivo.readUInt16BE(pos + 7); break;
        }
        pos += 2 + arquivo.readUInt16BE(pos + 2);
    }
    assert.equal(largura, 1732); assert.equal(altura, 908);
    assert.ok(arquivo.length < 300000, 'A capa deve ficar abaixo do orçamento de 300 KB, com margem para o limite de 600 KB do WhatsApp.');
    const head = metadados();
    assert.equal(atributo(head, 'og:image:width'), String(largura));
    assert.equal(atributo(head, 'og:image:height'), String(altura));
    const request = await servidor(t, { query: async () => ({ rows: [] }) });
    const r = await request('/images/compartilhamento-davini-v2.jpg');
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /image\/jpeg/);
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal((await request('/')).headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal((await request('/images/placeholder-80x80.svg')).headers.get('cross-origin-resource-policy'), 'same-origin');
});

test('transformação respeita fotos assinadas, bloqueia URLs inválidas e mantém fallback de origem', () => {
    const assinada = 'https://res.cloudinary.com/demo/image/upload/s--assinatura--/v123/foto.png';
    assert.equal(imagemVinho(assinada, origem).url, assinada);
    for (const url of ['javascript:alert(1)', 'data:image/png;base64,abc', 'http://example.test/foto.png',
        'https://usuario:senha@example.test/foto.png']) assert.equal(imagemVinho(url, origem), null);
    const head = metadados({ env: { APP_URL: 'javascript:alert(1)' } });
    assert.equal(atributo(head, 'og:url'), `${origem}/`);
});

test('Vercel encaminha raiz e index.html para o servidor gerar metadados', () => {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
    for (const rota of ['/', '/index.html', '/catalogo', '/catalogo/']) assert.ok(config.rewrites.some(r => r.source === rota && r.destination === '/api/index.js'));
});
