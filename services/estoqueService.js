const { ErroPedido } = require('./pedidoService');
const MINUTOS_RESERVA = 15;

async function transacao(pool, executar) {
    const client = await pool.connect();
    try { await client.query('BEGIN'); const resultado = await executar(client); await client.query('COMMIT'); return resultado; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
}

async function listar(client) {
    const { rows } = await client.query(`SELECT id, preco, promocao_ativa, promocao_tipo, promocao_valor,
        GREATEST(0, estoque_fisico - unidades_reservadas(id))::int AS disponivel
        FROM vinhos WHERE ativo = TRUE OR ativo IS NULL ORDER BY id`);
    return rows;
}

async function carrinho(client, token) {
    const { rows } = await client.query(`SELECT c.revisao, COALESCE((SELECT json_agg(i ORDER BY i.id) FROM (
        SELECT r.vinho_id AS id, r.quantidade, r.expira_em, v.nome, v.tipo, v.preco, v.imagem,
            v.promocao_ativa, v.promocao_tipo, v.promocao_valor
        FROM reservas_carrinho r JOIN vinhos v ON v.id = r.vinho_id WHERE r.carrinho_id = c.id
        AND r.expira_em > CURRENT_TIMESTAMP AND (v.ativo = TRUE OR v.ativo IS NULL)
        ) i), '[]'::json) AS itens FROM carrinhos_estoque c WHERE c.id = $1`, [token]);
    const atual = rows[0] || { itens: [], revisao: 0 };
    return { ...atual, expira_em: atual.itens[0]?.expira_em || null, minutos_reserva: MINUTOS_RESERVA };
}

async function bloquearProdutos(client, ids) {
    if (!ids.length) return [];
    return (await client.query('SELECT id, nome, ativo, estoque_fisico FROM vinhos WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [ids])).rows;
}

async function alterarCarrinho(pool, token, itens, revisao) {
    return transacao(pool, async client => {
        await client.query('INSERT INTO carrinhos_estoque (id) VALUES ($1) ON CONFLICT DO NOTHING', [token]);
        const atual = (await client.query('SELECT revisao FROM carrinhos_estoque WHERE id = $1 FOR UPDATE', [token])).rows[0];
        if (atual.revisao !== revisao) throw new ErroPedido('O carrinho mudou em outra aba. Confira os itens atualizados e tente novamente.');
        const anteriores = await client.query('SELECT vinho_id FROM reservas_carrinho WHERE carrinho_id = $1', [token]);
        const ids = [...new Set([...itens.map(i => i.id), ...anteriores.rows.map(i => i.vinho_id)])].sort((a,b) => a-b);
        const produtos = new Map((await bloquearProdutos(client, ids)).map(p => [p.id,p]));
        for (const item of itens) {
            const p = produtos.get(item.id);
            if (!p || p.ativo === false) throw new ErroPedido('Um produto não está mais disponível. Revise o carrinho.');
            const r = await client.query('SELECT unidades_reservadas($1,$2) AS reservado', [item.id, token]);
            if (p.estoque_fisico - r.rows[0].reservado < item.quantidade) throw new ErroPedido(`Estoque insuficiente para ${p.nome}. Revise a quantidade.`);
        }
        await client.query('DELETE FROM reservas_carrinho WHERE carrinho_id = $1', [token]);
        for (const i of itens) await client.query(`INSERT INTO reservas_carrinho (carrinho_id,vinho_id,quantidade,expira_em)
            VALUES ($1,$2,$3,CURRENT_TIMESTAMP + INTERVAL '15 minutes')`, [token,i.id,i.quantidade]);
        await client.query('UPDATE carrinhos_estoque SET revisao = revisao + 1 WHERE id = $1', [token]);
        return { ...(await carrinho(client,token)), estoque: await listar(client) };
    });
}

// Deve rodar antes de calcular/gravar o pedido, na mesma transação.
async function validarReservaPedido(client, token, itens) {
    const c = await client.query('SELECT id FROM carrinhos_estoque WHERE id = $1 FOR UPDATE', [token]);
    if (!c.rows.length) throw new ErroPedido('Reserve os produtos no carrinho antes de enviar o pedido.');
    const ids = [...new Set(itens.map(i => i.id))].sort((a,b) => a-b);
    const produtos = await bloquearProdutos(client,ids);
    if (produtos.length !== ids.length) throw new ErroPedido('Um produto não está disponível.');
    const reservas = await client.query(`SELECT vinho_id,quantidade FROM reservas_carrinho
        WHERE carrinho_id = $1 AND expira_em > CURRENT_TIMESTAMP`, [token]);
    const pedido = new Map();
    for (const i of itens) pedido.set(i.id,(pedido.get(i.id)||0)+i.quantidade);
    if (reservas.rows.length !== pedido.size || reservas.rows.some(r => pedido.get(r.vinho_id) !== r.quantidade)) {
        throw new ErroPedido('A reserva expirou ou o carrinho mudou. Atualize a reserva antes de enviar o pedido.');
    }
}

async function transferirReserva(client, token, pedidoId) {
    await client.query(`INSERT INTO estoque_pedidos (pedido_id,vinho_id,quantidade,estado)
        SELECT $2,vinho_id,quantidade,'reservado' FROM reservas_carrinho WHERE carrinho_id = $1`, [token,pedidoId]);
    await client.query('DELETE FROM reservas_carrinho WHERE carrinho_id = $1', [token]);
    await client.query('UPDATE carrinhos_estoque SET revisao = revisao + 1 WHERE id = $1', [token]);
}

async function reservarPedidoExistente(client, pedido) {
    const existentes = await client.query('SELECT vinho_id FROM estoque_pedidos WHERE pedido_id = $1', [pedido.id]);
    if (existentes.rows.length || pedido.status === 'cancelado') return;
    const itens = await client.query('SELECT vinho_id, SUM(quantidade)::int AS quantidade FROM pedidos_itens WHERE pedido_id = $1 GROUP BY vinho_id ORDER BY vinho_id', [pedido.id]);
    const produtos = new Map((await bloquearProdutos(client,itens.rows.map(i => i.vinho_id))).map(p=>[p.id,p]));
    for (const i of itens.rows) {
        const p = produtos.get(i.vinho_id);
        const r = await client.query('SELECT unidades_reservadas($1) AS reservado',[i.vinho_id]);
        if (!p || p.estoque_fisico - r.rows[0].reservado < i.quantidade) throw new ErroPedido('O pedido antigo precisa de estoque disponível antes de emitir uma cobrança.');
        await client.query("INSERT INTO estoque_pedidos (pedido_id,vinho_id,quantidade,estado) VALUES ($1,$2,$3,'reservado')",[pedido.id,i.vinho_id,i.quantidade]);
    }
}

async function baixarPedido(client, pedido) {
    if (pedido.status === 'cancelado') return;
    const itens = await client.query('SELECT vinho_id,quantidade,estado FROM estoque_pedidos WHERE pedido_id = $1 ORDER BY vinho_id', [pedido.id]);
    if (!itens.rows.length) {
        // Pagamentos de links anteriores à implantação precisam ser reconhecidos,
        // mesmo quando ainda não existe contagem física cadastrada.
        const antigos = await client.query('SELECT vinho_id,SUM(quantidade)::int AS quantidade FROM pedidos_itens WHERE pedido_id = $1 GROUP BY vinho_id ORDER BY vinho_id',[pedido.id]);
        const produtos = new Map((await bloquearProdutos(client,antigos.rows.map(i=>i.vinho_id))).map(p=>[p.id,p]));
        for (const i of antigos.rows) {
            const p = produtos.get(i.vinho_id);
            const r = await client.query('SELECT unidades_reservadas($1) AS reservado',[i.vinho_id]);
            const podeBaixar = p && p.estoque_fisico-r.rows[0].reservado>=i.quantidade;
            await client.query('INSERT INTO estoque_pedidos (pedido_id,vinho_id,quantidade,estado) VALUES ($1,$2,$3,$4)',[pedido.id,i.vinho_id,i.quantidade,podeBaixar?'baixado':'pendente']);
            if (podeBaixar) await client.query('UPDATE vinhos SET estoque_fisico = estoque_fisico - $2 WHERE id = $1',[i.vinho_id,i.quantidade]);
        }
        return;
    }
    await bloquearProdutos(client,itens.rows.map(i=>i.vinho_id));
    for (const i of itens.rows.filter(i=>i.estado==='reservado')) {
        await client.query("UPDATE estoque_pedidos SET estado = 'baixado', atualizado_em = CURRENT_TIMESTAMP WHERE pedido_id = $1 AND vinho_id = $2",[pedido.id,i.vinho_id]);
        await client.query('UPDATE vinhos SET estoque_fisico = estoque_fisico - $2 WHERE id = $1',[i.vinho_id,i.quantidade]);
    }
}

async function cancelarPedido(client, pedidoId) {
    const itens = await client.query('SELECT vinho_id,quantidade,estado FROM estoque_pedidos WHERE pedido_id = $1 ORDER BY vinho_id',[pedidoId]);
    await bloquearProdutos(client,itens.rows.map(i=>i.vinho_id));
    for (const i of itens.rows) {
        if (i.estado === 'liberado') continue;
        await client.query("UPDATE estoque_pedidos SET estado = 'liberado', atualizado_em = CURRENT_TIMESTAMP WHERE pedido_id = $1 AND vinho_id = $2",[pedidoId,i.vinho_id]);
        if (i.estado === 'baixado') await client.query('UPDATE vinhos SET estoque_fisico = estoque_fisico + $2 WHERE id = $1',[i.vinho_id,i.quantidade]);
    }
}

async function regularizarPedido(pool, pedidoId) {
    return transacao(pool, async client => {
        const pedido = (await client.query('SELECT id,status FROM pedidos WHERE id = $1 FOR UPDATE',[pedidoId])).rows[0];
        if (!pedido || pedido.status === 'cancelado') throw new ErroPedido('Pedido inexistente ou cancelado.');
        const pago = await client.query("SELECT id FROM pagamentos WHERE pedido_id = $1 AND status = 'pago' AND ativa = TRUE",[pedidoId]);
        if (!pago.rows.length) throw new ErroPedido('A baixa exige pagamento aprovado.');
        const pendentes = (await client.query("SELECT vinho_id,quantidade FROM estoque_pedidos WHERE pedido_id = $1 AND estado = 'pendente' ORDER BY vinho_id",[pedidoId])).rows;
        const produtos = new Map((await bloquearProdutos(client,pendentes.map(i=>i.vinho_id))).map(p=>[p.id,p]));
        for (const i of pendentes) {
            const r = await client.query('SELECT unidades_reservadas($1) AS reservado',[i.vinho_id]);
            if (produtos.get(i.vinho_id).estoque_fisico - r.rows[0].reservado < i.quantidade) {
                throw new ErroPedido('Confira o estoque físico do produto antes de regularizar esta baixa.');
            }
            await client.query('UPDATE vinhos SET estoque_fisico = estoque_fisico - $2 WHERE id = $1',[i.vinho_id,i.quantidade]);
            await client.query("UPDATE estoque_pedidos SET estado = 'baixado', atualizado_em = CURRENT_TIMESTAMP WHERE pedido_id = $1 AND vinho_id = $2",[pedidoId,i.vinho_id]);
        }
        return { success: true };
    });
}

module.exports = { listar,carrinho,alterarCarrinho,validarReservaPedido,transferirReserva,reservarPedidoExistente,baixarPedido,cancelarPedido,regularizarPedido,transacao };
