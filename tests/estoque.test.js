const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { PGlite } = require('@electric-sql/pglite');
const Estoque = require('../services/estoqueService');
const Pagamentos = require('../services/infinitepayService');
const root = path.join(__dirname, '..');
function modulo(file, overrides) {
    const filename = path.join(root, file), local = createRequire(filename), module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { module, exports: module.exports,
        require: name => overrides[name] || local(name), console: { error() {}, log() {} } }, { filename });
    return module.exports;
}

test('estoque com PostgreSQL: reserva, pedido, pagamento e ajuste manual', async t => {
    const db = new PGlite(); t.after(() => db.close());
    await db.exec(fs.readFileSync(path.join(root, 'database/schema.postgresql.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(root, 'database/migrations/20261230_controle_estoque.sql'), 'utf8'));
    await db.exec(`INSERT INTO usuarios (id,nome_completo,email,telefone,senha) VALUES
        (1,'Cliente Teste','cliente@example.test','62999999999','hash');`);
    let fila = Promise.resolve();
    const pool = { async query(sql, params) { await fila; return db.query(sql, params); }, async connect() {
        const anterior = fila; let release; fila = new Promise(r => { release = r; }); await anterior;
        return { query: (sql, params) => db.query(sql, params), release };
    } };
    const auth = {
        verificarAutenticacao(req,res,next) { req.usuario = { id: 1 }; next(); },
        verificarAdminAuth(req,res,next) { if (req.get('X-Teste-Admin') !== 'sim') return res.sendStatus(403); next(); }
    };
    const overrides = { '../config/database': { pool }, '../middleware/auth': auth,
        '../services/pedidoEmailService': { notificarPedido: async () => {} },
        '../services/pushService': { enviarPushPedido: async () => {} },
        '../config/cloudinary': { upload: { single: () => (req,res,next) => next() }, cloudinary: {} },
        '../config/logger': { info() {}, warn() {} },
        '../services/cacheService': { cacheMiddleware: () => (req,res,next) => next(), invalidateVinhosCache: async () => {} }
    };
    const app = express(); app.use(express.json());
    app.use('/estoque', modulo('routes/estoque.js', overrides));
    app.use('/pedidos', modulo('routes/pedidos.js', overrides));
    app.use('/vinhos', modulo('routes/vinhos.js', overrides));
    app.use((error, req, res, next) => res.status(error.statusCode || (error.code === 'P0001' ? 409 : 500)).json({ error: error.message }));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const request = async (rota, { method = 'GET', token, body, admin = false } = {}) => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}${rota}`, { method,
            headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Carrinho-Token': token } : {}),
                ...(admin ? { 'X-Teste-Admin': 'sim' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
    };
    const stock = async () => (await request('/estoque')).body.estoque[0].disponivel;
    const fisico = async () => (await db.query('SELECT estoque_fisico FROM vinhos WHERE id=1')).rows[0].estoque_fisico;
    const reservar = async (token, quantidade, revisao) => {
        if (revisao === undefined) revisao = (await request('/estoque', { token })).body.carrinho.revisao;
        return request('/estoque/carrinho', { method: 'PUT', token, body: { revisao, itens: quantidade ? [{ id: 1, quantidade }] : [] } });
    };
    const criar = async (token, quantidade = 2) => request('/pedidos', { method: 'POST', token, body: { itens: [{ id: 1, quantidade, preco: 0.01 }], total: 0.01 } });
    const cancelar = async id => request(`/pedidos/${id}/status`, { method: 'PUT', admin: true, body: { status: 'cancelado' } });
    const reset = async (quantidade = 5) => db.exec(`TRUNCATE pedidos,vinhos,carrinhos_estoque CASCADE;
        INSERT INTO vinhos (id,nome,tipo,uva,preco,ativo,estoque_fisico) VALUES (1,'Merlot Teste','tinto','Merlot',100,TRUE,${quantidade});`);
    process.env.APP_URL = 'https://catalogo.example.test'; process.env.INFINITEPAY_HANDLE = 'loja-teste'; process.env.INFINITEPAY_API_KEY = 'inchk_apenas_teste';
    const pagar = async id => {
        await Pagamentos.salvarEntrega(pool, id, { frete: 0, entrega_tipo: 'retirada', entrega_detalhes: 'Retirada na loja' });
        await Pagamentos.gerarCheckout(pool, id, async () => ({ ok: true, json: async () => ({ url: 'https://buy.infinitepay.io/teste' }) }));
        const p = (await db.query('SELECT * FROM pagamentos WHERE pedido_id=$1', [id])).rows[0];
        const dados = { order_nsu: p.id, transaction_nsu: `nsu-${id}`, slug: 'teste' };
        const conferir = () => Pagamentos.confirmar(pool, p.id, dados, async () => ({ ok: true,
            json: async () => ({ success: true, paid: true, amount: p.valor_centavos, paid_amount: p.valor_centavos }) }));
        return { conferir, pagamento: p };
    };

    await t.test('migração é repetível e produtos sem contagem começam zerados', async () => {
        await reset(0); assert.equal(await stock(), 0);
        const r = await reservar(randomUUID(), 1); assert.equal(r.status, 409); assert.equal(await fisico(), 0);
    });
    await t.test('dois carrinhos disputam a última unidade sem reservar além do físico', async () => {
        await reset(1); const a = randomUUID(), b = randomUUID();
        const resultados = await Promise.all([reservar(a, 1), reservar(b, 1)]);
        assert.deepEqual(resultados.map(r => r.status).sort(), [200, 409]);
        assert.equal(await stock(), 0); assert.equal(await fisico(), 1);
        const vencedor = resultados[0].status === 200 ? a : b;
        assert.equal((await reservar(vencedor, 0)).status, 200); assert.equal(await stock(), 1);
    });
    await t.test('reservas só mudam após validação; revisão antiga e quantidades inválidas são recusadas', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2, 0);
        assert.equal((await reservar(token, 3, 0)).status, 409);
        assert.equal((await reservar(token, 6)).status, 409);
        for (const quantidade of [-1, 1.5, 1000]) assert.equal((await reservar(token, quantidade)).status, 400);
        assert.equal(await stock(), 3); assert.equal(await fisico(), 5);
        assert.equal((await request('/estoque', { token: randomUUID() })).body.carrinho.itens.length, 0);
        assert.equal((await request('/estoque')).cache, 'private, no-store');
        const semToken = await request('/estoque/carrinho', { method: 'PUT', body: { revisao: 0, itens: [] } });
        assert.equal(semToken.status, 400);
    });
    await t.test('expiração libera automaticamente sem job e sem renovação por leitura', async () => {
        await reset(2); const token = randomUUID(); const r = await reservar(token, 2);
        await request('/estoque', { token });
        assert.equal((await request('/estoque', { token })).body.carrinho.expira_em, r.body.expira_em);
        await db.query("UPDATE reservas_carrinho SET expira_em=CURRENT_TIMESTAMP-INTERVAL '1 second'");
        assert.equal(await stock(), 2); assert.equal((await criar(token)).status, 409);
        assert.equal((await reservar(randomUUID(), 2)).status, 200);
    });
    await t.test('pedido exige reserva exata, calcula preço no servidor e transfere sem dupla reserva', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2);
        assert.equal((await criar(randomUUID())).status, 409);
        assert.equal((await criar(token, 3)).status, 409);
        assert.equal((await criar(undefined)).status, 400);
        const pedido = await criar(token); assert.equal(pedido.status, 201); assert.equal(pedido.body.total, 200);
        assert.equal(await stock(), 3); assert.equal(await fisico(), 5);
        assert.equal((await request('/estoque', { token })).body.carrinho.itens.length, 0);
        assert.equal((await criar(token)).status, 409);
        assert.equal((await db.query('SELECT estado FROM estoque_pedidos')).rows[0].estado, 'reservado');
    });
    await t.test('cancelar pedido não pago libera uma vez e impede reabertura', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2); const p = await criar(token);
        assert.equal((await cancelar(p.body.pedidoId)).status, 200); await cancelar(p.body.pedidoId);
        assert.equal(await stock(), 5); assert.equal(await fisico(), 5);
        assert.equal((await request(`/pedidos/${p.body.pedidoId}/status`, { method: 'PUT', admin: true, body: { status: 'confirmado' } })).status, 409);
    });
    await t.test('somente aprovação verificada dá baixa e callbacks repetidos são idempotentes', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2); const pedido = await criar(token);
        const pagamento = await pagar(pedido.body.pedidoId); assert.equal(await fisico(), 5);
        const p = pagamento.pagamento;
        assert.equal((await Pagamentos.confirmar(pool, p.id, { order_nsu: p.id, transaction_nsu: 'falha', slug: 'teste' }, async () => ({ ok: true,
            json: async () => ({ success: true, paid: false, amount: 20000 }) }))).pago, false);
        assert.equal(await fisico(), 5);
        const primeiro = await pagamento.conferir(); assert.equal(primeiro.novo, true);
        assert.equal(await fisico(), 3); assert.equal(await stock(), 3);
        assert.equal((await pagamento.conferir()).novo, false); assert.equal(await fisico(), 3);
        await cancelar(pedido.body.pedidoId); await cancelar(pedido.body.pedidoId);
        assert.equal(await fisico(), 5); assert.equal(await stock(), 5);
        await pagamento.conferir(); assert.equal(await fisico(), 5);
    });
    await t.test('pagamento tardio de pedido cancelado não consome estoque liberado', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2); const pedido = await criar(token);
        const pagamento = await pagar(pedido.body.pedidoId); await cancelar(pedido.body.pedidoId);
        assert.equal((await pagamento.conferir()).cancelado, true); assert.equal(await fisico(), 5);
    });
    await t.test('cadastro atualiza total absoluto, protege reservas e rejeita sobrescrita de uma baixa', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2);
        const atual = (await request('/estoque/produto/1', { admin: true })).body;
        assert.equal(atual.reservado, 2);
        const salvar = body => request('/vinhos/1', { method: 'PUT', admin: true, body });
        assert.equal((await salvar({ estoque_fisico: 1, estoque_versao: atual.estoque_versao })).status, 409);
        assert.equal((await salvar({ estoque_fisico: 10 })).status, 409);
        assert.equal((await salvar({ estoque_fisico: 10, estoque_versao: atual.estoque_versao })).status, 200);
        assert.equal(await fisico(), 10); assert.equal(await stock(), 8);
        const versao = (await db.query('SELECT estoque_versao FROM vinhos WHERE id=1')).rows[0].estoque_versao;
        const pedido = await criar(token); const pagamento = await pagar(pedido.body.pedidoId); await pagamento.conferir();
        assert.equal((await salvar({ estoque_fisico: 10, estoque_versao: versao })).status, 409);
        assert.equal(await fisico(), 8);
        assert.equal((await salvar({ descricao: 'Edição de descrição sem alterar estoque' })).status, 200);
        assert.equal(await fisico(), 8);
        assert.equal((await request('/vinhos/1', { method: 'DELETE', admin: true })).status, 409);
        for (const valor of [-1, 0.5, '', 10000000]) assert.equal((await salvar({ estoque_fisico: valor, estoque_versao: versao })).status, 400);
    });
    await t.test('produto inativo não aceita reservas nem pedido com reserva anterior', async () => {
        await reset(); const token = randomUUID(); await reservar(token, 2); await db.exec('UPDATE vinhos SET ativo=FALSE WHERE id=1');
        assert.equal((await reservar(randomUUID(), 1)).status, 409); assert.equal((await criar(token)).status, 409);
        assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM pedidos')).rows[0].n, 0);
    });
    await t.test('cobrança antiga reserva ao gerar link; pagamento antigo sem contagem fica pendente até regularização', async () => {
        await reset();
        const id = (await db.query('INSERT INTO pedidos (usuario_id,total) VALUES (1,200) RETURNING id')).rows[0].id;
        await db.query("INSERT INTO pedidos_itens (pedido_id,vinho_id,vinho_nome,quantidade,preco_unitario,subtotal) VALUES ($1,1,'Merlot Teste',2,100,200)",[id]);
        const pagamento = await pagar(id);
        assert.equal(await stock(), 3); assert.equal(await fisico(), 5);
        // Simula um link já emitido antes da migração, ainda sem quantidade cadastrada.
        await db.query('DELETE FROM estoque_pedidos WHERE pedido_id=$1',[id]);
        await db.exec('UPDATE vinhos SET estoque_fisico=0');
        assert.equal((await pagamento.conferir()).pago, true);
        assert.equal((await db.query('SELECT estado FROM estoque_pedidos WHERE pedido_id=$1',[id])).rows[0].estado, 'pendente');
        const detalhe = await request(`/pedidos/${id}`, { admin: true });
        assert.equal(detalhe.body.estoque[0].estado, 'pendente');
        const regularizar = () => request(`/pedidos/${id}/estoque`, { method: 'POST', admin: true, body: {} });
        assert.equal((await regularizar()).status, 409);
        await db.exec('UPDATE vinhos SET estoque_fisico=4');
        assert.equal((await regularizar()).status, 200); assert.equal(await fisico(), 2);
        await regularizar(); assert.equal(await fisico(), 2);
        await cancelar(id); assert.equal(await fisico(), 4);
    });
});
