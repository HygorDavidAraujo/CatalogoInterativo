const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const { pool } = require('../config/database');
const { verificarAdminAuth } = require('../middleware/auth');
const { ErroPedido } = require('../services/pedidoService');
const Estoque = require('../services/estoqueService');
const router = express.Router();
router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
const id = z.number().int().min(1).max(2147483647);
function tratar(fn) {return async(req,res)=>{try {await fn(req,res);} catch(e) {
    if(e instanceof z.ZodError) return res.status(400).json({error:'Dados da reserva inválidos.'});
    if(e instanceof ErroPedido) return res.status(e.statusCode).json({error:e.message});
    if(['42P01','42703','42883'].includes(e.code)) return res.status(503).json({error:'O controle de estoque ainda precisa ser ativado no banco da loja.'});
    console.error('[estoque]',e.code||e.name);res.status(500).json({error:'Não foi possível atualizar o estoque. Tente novamente.'});
}};}
router.get('/',tratar(async(req,res)=>{
    const token=req.get('X-Carrinho-Token');
    const estoque=await Estoque.listar(pool);
    res.json({estoque,...(token?{carrinho:await Estoque.carrinho(pool,z.uuid().parse(token))}:{})});
}));
router.put('/carrinho',rateLimit({windowMs:60000,max:30,standardHeaders:true,legacyHeaders:false,
    message:{error:'Muitas alterações no carrinho. Aguarde um minuto.'}}),tratar(async(req,res)=>{
    const token=z.uuid().parse(req.get('X-Carrinho-Token'));
    const dados=z.object({revisao:z.number().int().min(0),itens:z.array(z.object({id,quantidade:z.number().int().min(1).max(999)}).strict()).max(100)}).strict().parse(req.body);
    if(new Set(dados.itens.map(i=>i.id)).size!==dados.itens.length) return res.status(400).json({error:'Produtos repetidos na reserva.'});
    res.json(await Estoque.alterarCarrinho(pool,token,dados.itens,dados.revisao));
}));
router.get('/produto/:id',verificarAdminAuth,tratar(async(req,res)=>{
    const produto=z.coerce.number().int().min(1).max(2147483647).parse(req.params.id);
    const {rows}=await pool.query('SELECT estoque_fisico,estoque_versao,preco,promocao_ativa,promocao_tipo,promocao_valor,unidades_reservadas(id) AS reservado FROM vinhos WHERE id = $1',[produto]);
    if(!rows.length)return res.status(404).json({error:'Produto não encontrado.'});res.json(rows[0]);
}));
module.exports=router;
