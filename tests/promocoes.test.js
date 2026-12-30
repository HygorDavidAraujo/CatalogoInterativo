const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const express = require('express');
const { PGlite } = require('@electric-sql/pglite');
const Precos = require('../js/precos');
const { calcularPedido } = require('../services/pedidoService');
const Pagamentos = require('../services/infinitepayService');
const root = path.join(__dirname, '..');
const browser = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/precos.js'), 'utf8'), browser);
for (const [preco, tipo, valor, esperado] of [
    ['119.00','percentual','10',10710], ['119.00','valor_fixo','10',10900],
    ['10.50','percentual','3',1019], ['1.15','percentual','10',104],
    ['100','percentual','12.34',8766], ['100','valor_fixo','99.99',1]
]) test(`promoção ${tipo} ${valor} em ${preco} calcula igual no browser e no servidor`, () => {
    const vinho = { preco, promocao_ativa: true, promocao_tipo: tipo, promocao_valor: valor };
    for (const motor of [Precos, browser.window.Precos]) assert.equal(motor.detalharProduto(vinho).final, esperado);
});
test('VIP e promoção usam o menor preço, incluindo descontos fixos, sem acumular', () => {
    const vinho = { preco: '100', promocao_ativa: true, promocao_tipo: 'percentual', promocao_valor: '20' };
    for (const motor of [Precos, browser.window.Precos]) {
        assert.equal(motor.detalharProduto(vinho, { tipo_desconto: 'percentual', valor_desconto: '10' }).final, 8000);
        assert.equal(motor.detalharProduto(vinho, { tipo_desconto: 'percentual', valor_desconto: '30' }).final, 7000);
        assert.equal(motor.detalharProduto(vinho, { tipo_desconto: 'valor_fixo', valor_desconto: '25' }).final, 7500);
        assert.equal(motor.detalharProduto({ ...vinho, promocao_ativa: false }, null).final, 10000);
        assert.equal(motor.detalharProduto(vinho, { tipo_desconto: 'percentual', valor_desconto: '20' }).origem, 'promocao');
    }
});
for (const [tipo, valor, preco = '100'] of [['percentual','100'], ['percentual','101'], ['percentual','0'],
    ['percentual','-1'], ['valor_fixo','100'], ['valor_fixo','101'], ['valor_fixo','1.001'], ['outro','10'], ['percentual','0.01','0.01']]) {
    test(`promoção inválida ${tipo} ${valor} em ${preco} não produz cobrança incorreta`, () => {
        assert.throws(() => Precos.detalharProduto({ preco, promocao_ativa: true, promocao_tipo: tipo, promocao_valor: valor }), { code: 'PROMOCAO_INVALIDA' });
    });
}
function modulo(file, overrides) {
    const filename = path.join(root, file), local = createRequire(filename), module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename,'utf8'), { module, exports: module.exports,
        require: name => overrides[name] || local(name), console: { log() {}, error() {} } }, { filename });
    return module.exports;
}
test('promoção no PostgreSQL, administração e preço persistido no pedido e checkout', async t => {
    const db = new PGlite(); t.after(() => db.close());
    await db.exec(fs.readFileSync(path.join(root,'database/schema.postgresql.sql'),'utf8'));
    const migration = fs.readFileSync(path.join(root,'database/migrations/20261230_promocoes_vinhos.sql'),'utf8');
    await db.exec(migration); await db.exec(migration);
    await db.exec(`INSERT INTO usuarios(id,nome_completo,email,telefone,senha,is_vip,vip_tipo) VALUES
        (1,'Cliente','cliente@example.test','62999999999','hash',FALSE,NULL),
        (2,'Cliente VIP','vip@example.test','62988888888','hash',TRUE,'prata');
        INSERT INTO beneficios_vip(nome,slug,tipo_desconto,valor_desconto,ativo) VALUES ('Prata','prata','percentual',10,TRUE);
        INSERT INTO vinhos(id,nome,tipo,uva,preco,ativo,estoque_fisico) VALUES (1,'Merlot Teste','tinto','Merlot',100,TRUE,20);`);
    let fila = Promise.resolve();
    const pool = { async query(sql, params) { await fila; return db.query(sql,params); }, async connect() {
        const anterior = fila; let release; fila = new Promise(r=>{release=r;}); await anterior;
        return { query: (sql,params)=>db.query(sql,params), release };
    } };
    let invalidacoes = 0;
    const overrides = { '../config/database': { pool }, '../middleware/auth': { verificarAdminAuth(req,res,next) {
        if (req.get('X-Teste-Admin') !== 'sim') return res.status(403).json({ error:'Acesso negado' }); next();
    } }, '../config/cloudinary': { upload:{single:()=> (req,res,next)=>next()}, cloudinary:{} },
    '../config/logger':{info(){},warn(){}}, '../services/cacheService': { cacheMiddleware:()=> (req,res,next)=>next(),
        invalidateVinhosCache:async()=>{invalidacoes++;} } };
    const app = express(); app.use(express.json()); app.use('/vinhos',modulo('routes/vinhos.js',overrides));
    app.use((error,req,res,next)=>res.status(error.statusCode || (error.code==='23514'?400:500)).json({error:error.message}));
    const server = await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});
    t.after(()=>new Promise(r=>server.close(r)));
    const request = async (body,{admin=true,id=1,method='PATCH'}={})=>{
        const res=await fetch(`http://127.0.0.1:${server.address().port}/vinhos/${id}${method==='PATCH'?'/promocao':''}`,{
            method,headers:{'Content-Type':'application/json',...(admin?{'X-Teste-Admin':'sim'}:{})},body:JSON.stringify(body)});
        return {status:res.status,body:await res.json()};
    };
    await t.test('começa desativada; só administrador configura e alterna',async()=>{
        assert.equal((await db.query('SELECT promocao_ativa FROM vinhos')).rows[0].promocao_ativa,false);
        assert.equal((await request({promocao_ativa:true},{admin:false})).status,403);
        assert.equal((await request({promocao_ativa:true})).status,400);
        const r=await request({promocao_ativa:true,promocao_tipo:'percentual',promocao_valor:'20'});
        assert.equal(r.status,200); assert.equal(r.body.promocao_ativa,true); assert.equal(r.body.estoque_fisico,20);
        assert.equal(r.body.preco,'100.00'); assert.equal(invalidacoes,1);
    });
    await t.test('descontos inválidos e campos indevidos são recusados sem alterar a promoção',async()=>{
        for(const body of [{promocao_valor:100},{promocao_valor:-1},{promocao_valor:0},{promocao_tipo:'invalido'},
            {promocao_valor:'1.001'},{promocao_ativa:'invalido'},{preco:1},{}]) assert.equal((await request(body)).status,400,JSON.stringify(body));
        assert.equal((await request({promocao_ativa:false},{id:999})).status,404);
        assert.equal((await db.query('SELECT promocao_valor FROM vinhos')).rows[0].promocao_valor,'20.00');
    });
    await t.test('pedido usa a promoção do banco e escolhe o benefício VIP mais vantajoso',async()=>{
        assert.equal((await calcularPedido(pool,1,[{id:1,quantidade:2,preco:0.01,promocao_valor:99}])).total,160);
        assert.equal((await calcularPedido(pool,2,[{id:1,quantidade:2}])).total,160);
        await db.exec("UPDATE beneficios_vip SET valor_desconto=30 WHERE slug='prata'");
        assert.equal((await calcularPedido(pool,2,[{id:1,quantidade:2}])).total,140);
    });
    await t.test('desativar preserva configuração, e editar o preço não permite promoção inválida',async()=>{
        const off=await request({promocao_ativa:false}); assert.equal(off.status,200); assert.equal(off.body.promocao_valor,'20.00');
        assert.equal((await calcularPedido(pool,1,[{id:1,quantidade:1}])).total,100);
        assert.equal((await request({promocao_ativa:true,promocao_tipo:'valor_fixo',promocao_valor:10})).status,200);
        assert.equal((await request({preco:5},{method:'PUT'})).status,400);
        assert.equal((await calcularPedido(pool,1,[{id:1,quantidade:1}])).total,90);
        assert.equal((await request({preco:5,promocao_ativa:false},{method:'PUT'})).status,200);
        await db.exec("UPDATE vinhos SET preco=100,promocao_ativa=TRUE,promocao_tipo='percentual',promocao_valor=20 WHERE id=1");
    });
    await t.test('checkout cobra o preço gravado no pedido mesmo após desativar a promoção',async()=>{
        const calculado=await calcularPedido(pool,1,[{id:1,quantidade:2}]);
        const id=(await db.query('INSERT INTO pedidos(usuario_id,total) VALUES (1,$1) RETURNING id',[calculado.total])).rows[0].id;
        const item=calculado.itens[0];
        await db.query('INSERT INTO pedidos_itens(pedido_id,vinho_id,vinho_nome,quantidade,preco_unitario,subtotal) VALUES ($1,1,$2,2,$3,$4)',[id,item.nome,item.preco,item.subtotal]);
        await request({promocao_ativa:false});
        Object.assign(process.env,{APP_URL:'https://catalogo.example.test',INFINITEPAY_HANDLE:'loja-teste',INFINITEPAY_API_KEY:'inchk_somente_teste'});
        await Pagamentos.salvarEntrega(pool,id,{frete:10,entrega_tipo:'entrega',entrega_detalhes:'Entrega de teste'});
        let payload;
        await Pagamentos.gerarCheckout(pool,id,async(url,options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>({url:'https://buy.infinitepay.io/teste'})};});
        assert.equal(payload.items[0].price,8000); assert.equal(payload.items[0].quantity,2);
        assert.equal(payload.items.reduce((s,i)=>s+i.price*i.quantity,0),17000);
        assert.equal((await db.query('SELECT total FROM pedidos WHERE id=$1',[id])).rows[0].total,'170.00');
    });
});
