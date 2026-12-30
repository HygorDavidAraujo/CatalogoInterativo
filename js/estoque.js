// Disponibilidade vem sempre do servidor; localStorage guarda apenas a identificação do carrinho.
class EstoqueManager {
    constructor() {
        let token = localStorage.getItem('carrinho_estoque_token');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token || '')) {
            token = crypto.randomUUID();
            localStorage.setItem('carrinho_estoque_token', token);
        }
        this.token = token;
        this.produtos = new Map();
        this.revisao = 0;
        this.pendentes = 0;
        this.fila = Promise.resolve();
        this.pronto = new Promise(resolve => { this.concluirInicio = resolve; });
        document.addEventListener('DOMContentLoaded', async () => {
            try { await this.consultar(); }
            catch (_) { this.avisar('Não foi possível consultar o estoque. Tente novamente em instantes.'); }
            finally { this.concluirInicio(); this.atualizarCards(); }
            setInterval(() => { if (!document.hidden) this.atualizar(); }, 5000);
        });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) this.atualizar(); });
    }

    async requisicao(path = '', dados) {
        const response = await fetch(`/api/estoque${path}`, {
            method: dados ? 'PUT' : 'GET', cache: 'no-store',
            signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json', 'X-Carrinho-Token': this.token },
            ...(dados ? { body: JSON.stringify(dados) } : {})
        });
        const resultado = await response.json();
        if (!response.ok) throw new Error(resultado.error || 'Não foi possível atualizar a reserva.');
        return resultado;
    }

    avisar(mensagem, tipo = 'erro') { window.carrinhoManager?.mostrarMensagem(mensagem, tipo); }

    aplicar(dados) {
        if (dados.estoque) this.produtos = new Map(dados.estoque.map(p => [p.id, p.disponivel]));
        const atual = dados.carrinho || dados;
        if (Array.isArray(atual.itens) && atual.revisao >= this.revisao) {
            const carrinho = window.carrinhoManager;
            const tinhaItens = Boolean(carrinho?.itens.length);
            this.revisao = atual.revisao;
            this.expiraEm = atual.expira_em;
            if (carrinho) {
                carrinho.itens = atual.itens.map(i => ({ ...i, preco: Number(i.preco),
                    alcoolica: carrinho.determinarFlagAlcoolica(i) }));
                carrinho.salvarCarrinho();
                if (tinhaItens && !atual.itens.length && !this.pendentes && !carrinho.finalizandoPedido) {
                    this.avisar('A reserva terminou ou o carrinho foi atualizado em outra aba. Confira os itens.');
                }
            }
        }
        if (dados.estoque) window.atualizarPromocoesCatalogo?.(dados.estoque);
        this.atualizarCards();
    }

    async consultar() { const dados = await this.requisicao(); this.aplicar(dados); return dados; }

    async atualizar() {
        if (this.consultando || this.pendentes || window.carrinhoManager?.finalizandoPedido) return;
        this.consultando = true;
        const revisao = this.revisao;
        try {
            const dados = await this.requisicao();
            // Uma leitura iniciada antes de uma alteração não pode sobrescrever sua resposta.
            if (!this.pendentes && this.revisao === revisao && !window.carrinhoManager?.finalizandoPedido) {
                this.falha = false;
                this.aplicar(dados);
            }
        } catch (_) { if (!this.pendentes && this.revisao === revisao) this.falha = true; }
        finally { this.consultando = false; this.atualizarCards(); }
    }

    alterar(transformar) {
        if (window.carrinhoManager?.finalizandoPedido) return Promise.resolve(false);
        this.pendentes++;
        this.atualizarCards();
        const operacao = this.fila.then(async () => {
            await this.pronto;
            try {
                // Consultar antes de transformar evita sobrescrever a edição de outra aba.
                await this.consultar();
                const itens = transformar(window.carrinhoManager.itens.map(i => ({ id: i.id, quantidade: i.quantidade })));
                const dados = await this.requisicao('/carrinho', { revisao: this.revisao, itens });
                this.falha = false;
                this.aplicar(dados);
                return true;
            } catch (error) {
                this.avisar(error.message);
                try { await this.consultar(); } catch (_) { this.falha = true; }
                return false;
            } finally { this.pendentes--; this.atualizarCards(); }
        });
        this.fila = operacao.catch(() => false);
        return operacao;
    }

    async adicionar(vinho, quantidade) {
        const ok = await this.alterar(itens => {
            const atual = itens.find(i => i.id === vinho.id);
            if (atual) atual.quantidade += quantidade;
            else itens.push({ id: vinho.id, quantidade });
            if (itens.some(i => i.quantidade > 999)) throw new Error('A quantidade máxima por produto é 999.');
            return itens;
        });
        if (ok) this.avisar('Produto reservado no carrinho por 15 minutos.', 'sucesso');
        return ok;
    }

    quantidade(id, quantidade) {
        const anterior = Number(window.carrinhoManager.itens.find(i => i.id === id)?.quantidade || 0);
        const diferenca = quantidade - anterior;
        return this.alterar(itens => itens.flatMap(i => {
            if (i.id !== id) return [i];
            const nova = quantidade > 0 ? i.quantidade + diferenca : 0;
            return nova > 0 ? [{ id, quantidade: nova }] : [];
        }));
    }

    substituir(itens) { return this.alterar(() => itens.map(i => ({ id: i.id, quantidade: i.quantidade }))); }

    async prepararPedido() {
        await this.pronto;
        await this.fila;
        try {
            await this.consultar();
            if (!window.carrinhoManager.itens.length) throw new Error('Sua reserva expirou. Adicione os produtos novamente.');
            return true;
        } catch (error) { this.avisar(error.message); return false; }
    }

    async aposPedido() {
        // O pedido já assumiu a reserva. Uma falha na consulta não deve reenviá-lo.
        window.carrinhoManager.itens = [];
        window.carrinhoManager.salvarCarrinho();
        this.expiraEm = null;
        try { await this.consultar(); } catch (_) { this.falha = true; }
    }

    atualizarCards() {
        document.querySelectorAll('[data-estoque-vinho]').forEach(el => {
            const qtd = this.produtos.get(Number(el.dataset.estoqueVinho));
            el.textContent = this.falha ? 'Estoque indisponível no momento' : qtd === undefined ? 'Consultando estoque…'
                : qtd === 0 ? 'Esgotado' : `${qtd} ${qtd === 1 ? 'disponível' : 'disponíveis'}`;
            el.classList.toggle('esgotado', qtd === 0);
        });
        document.querySelectorAll('[data-comprar-vinho]').forEach(el => {
            const qtd = this.produtos.get(Number(el.dataset.comprarVinho));
            el.disabled = this.pendentes > 0 || this.falha || !(qtd > 0);
        });
        const carrinho = window.carrinhoManager;
        document.querySelectorAll('[data-carrinho-acao]').forEach(el => {
            el.disabled = Boolean(this.pendentes || carrinho?.finalizandoPedido);
        });
        const finalizar = document.getElementById('btn-finalizar-pedido');
        if (finalizar) {
            let aviso = document.getElementById('reserva-carrinho-aviso');
            if (!aviso) {
                aviso = document.createElement('p'); aviso.id = 'reserva-carrinho-aviso';
                aviso.className = 'reserva-carrinho-aviso'; aviso.setAttribute('role', 'status');
                finalizar.before(aviso);
            }
            const minutos = Math.max(0, Math.ceil((new Date(this.expiraEm).getTime() - Date.now()) / 60000));
            aviso.textContent = this.pendentes ? 'Atualizando reserva…' : this.falha ? 'Não foi possível conferir a reserva. Verifique sua conexão.'
                : carrinho?.itens.length && minutos ? `Reservado por mais ${minutos} min. Alterar os itens renova a reserva. Após enviar, os produtos ficam reservados para o pedido.` : '';
            finalizar.disabled = Boolean(this.pendentes || this.falha || carrinho?.finalizandoPedido || !carrinho?.itens.length || !minutos);
        }
    }
}
window.estoqueManager = new EstoqueManager();
