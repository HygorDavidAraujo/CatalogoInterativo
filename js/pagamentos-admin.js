(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const texto = v => window.RenderSeguro.texto(v);
    const moeda = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    async function api(caminho, dados, method = 'POST') {
        const token = window.authManager?.obterToken();
        const response = await fetch(`${API_URL}${caminho}`, { method, cache: 'no-store',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
            ...(dados === undefined ? {} : { body: JSON.stringify(dados) }) });
        if (token !== window.authManager?.obterToken()) throw new Error('Sessão alterada. Recarregue o painel.');
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Não foi possível concluir a operação.');
        return body;
    }
    async function executar(form, mensagem, acao) {
        if (form.dataset.enviando) return;
        form.dataset.enviando = 'true';
        const controles = [...form.querySelectorAll('button, input, select, textarea')];
        const estados = controles.map(c => c.disabled);
        controles.forEach(c => { c.disabled = true; });
        mensagem.textContent = 'Processando…';
        try { await acao(); }
        catch (error) { mensagem.textContent = error.message; }
        finally { delete form.dataset.enviando; controles.forEach((c, i) => { c.disabled = form.dataset.registrado === 'true' || estados[i]; }); }
    }
    function whatsapp(telefone, mensagem) {
        let numero = String(telefone || '').replace(/\D/g, '');
        if (/^\d{10,11}$/.test(numero)) numero = `55${numero}`;
        return /^55\d{10,11}$/.test(numero) ? `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}` : '';
    }

    window.pagamentosAdmin = {
        async montar(pedido, alvo) {
            try {
                const { pagamento: p, historico = [] } = await api(`/pagamentos/pedidos/${pedido.id}`, undefined, 'GET');
                if (!alvo.isConnected) return;
                const bloqueado = Boolean(p) || ['cancelado', 'finalizado'].includes(pedido.status);
                const totalProdutos = pedido.itens.reduce((s, i) => s + Number(i.subtotal), 0);
                alvo.innerHTML = `<h3>Entrega e pagamento</h3>
                    <p>Produtos: <strong>${moeda(totalProdutos)}</strong> · Desconto manual: <strong>${moeda(pedido.desconto_manual || 0)}</strong> · Frete: <strong>${pedido.frete == null ? 'a combinar' : moeda(pedido.frete)}</strong></p>
                    <form id="pedido-entrega-form" class="cobranca-form">
                        <div><label for="cobranca-entrega">Forma de entrega</label><select id="cobranca-entrega" ${bloqueado ? 'disabled' : ''}><option value="entrega">Entrega</option><option value="retirada" ${pedido.entrega_tipo === 'retirada' ? 'selected' : ''}>Retirada</option></select></div>
                        <div><label for="cobranca-frete">Frete (R$)</label><input id="cobranca-frete" type="number" min="0" max="99999999.99" step="0.01" required value="${pedido.frete == null ? '' : Number(pedido.frete)}" ${bloqueado ? 'disabled' : ''}></div>
                        <div class="campo-inteiro"><label for="cobranca-detalhes">Endereço, prazo ou local de retirada combinado</label><textarea id="cobranca-detalhes" minlength="3" maxlength="1000" required ${bloqueado ? 'disabled' : ''}>${texto(pedido.entrega_detalhes || '')}</textarea></div>
                        <button type="submit" class="btn btn-secondary" ${bloqueado ? 'disabled' : ''}>Salvar entrega e recalcular total</button>
                    </form><p id="cobranca-feedback" role="status"></p><div id="cobranca-acoes"></div>`;
                const feedback = alvo.querySelector('#cobranca-feedback');
                const form = alvo.querySelector('#pedido-entrega-form');
                form.addEventListener('submit', event => {
                    event.preventDefault();
                    const dados = { frete: $('cobranca-frete').value, entrega_tipo: $('cobranca-entrega').value,
                        entrega_detalhes: $('cobranca-detalhes').value.trim() };
                    executar(form, feedback, async () => {
                        await api(`/pagamentos/pedidos/${pedido.id}/entrega`, dados, 'PUT');
                        await window.pedidosAdmin.abrir(pedido.id);
                        window.pedidosAdmin.listar();
                    });
                });
                const acoes = alvo.querySelector('#cobranca-acoes');
                if (p?.status === 'pago') {
                    acoes.innerHTML = `<p class="cobranca-paga"><strong>Pagamento registrado</strong> · ${p.confirmacao === 'manual_admin' ? 'Conferido pelo administrador' : 'Confirmado pela API InfinitePay'}</p><p>Identificador da transação: ${texto(p.transaction_nsu)}</p>${pedido.status === 'cancelado' ? '<p role="alert">Pedido cancelado com pagamento registrado. Confira e trate o estorno na InfinitePay.</p>' : ''}`;
                } else if (pedido.status === 'cancelado') {
                    acoes.textContent = 'Pedido cancelado: cobrança e confirmação manual de recebimento estão bloqueadas. Se houver uma cobrança anterior, confira a situação e eventual estorno na InfinitePay.';
                } else if (p?.metodo === 'tap') {
                    acoes.textContent = 'Tentativa presencial histórica. A integração InfiniteTap está desativada. Confira qualquer cobrança pendente diretamente na InfinitePay.';
                } else if (p?.checkout_url) {
                    if (new Date(p.expira_em) <= new Date()) {
                        acoes.textContent = 'Link expirado. Confira a cobrança na InfinitePay antes de emitir outro pedido.';
                    } else if (pedido.status === 'cancelado') {
                        acoes.textContent = 'Pedido cancelado. O cancelamento do pedido não invalida o link na InfinitePay. Confira a cobrança no aplicativo.';
                    } else {
                        const url = window.RenderSeguro.url(p.checkout_url);
                        acoes.innerHTML = `<p>Link válido até ${texto(new Date(p.expira_em).toLocaleString('pt-BR'))}. Entrega e valor bloqueados após a emissão.</p>
                            <div class="cobranca-botoes"><a class="btn btn-primary" href="${texto(url)}" target="_blank" rel="noopener noreferrer">Abrir checkout</a><button class="btn btn-secondary" type="button" id="cobranca-copiar">Copiar link</button></div>`;
                        $('cobranca-copiar').addEventListener('click', async () => {
                            try { await navigator.clipboard.writeText(url); feedback.textContent = 'Link copiado.'; }
                            catch { feedback.textContent = `Copie o link: ${url}`; }
                        });
                        const wa = whatsapp(pedido.telefone, `Olá, ${pedido.nome_completo}! Pedido #${pedido.id}\nProdutos: ${moeda(totalProdutos)}\nDesconto: ${moeda(pedido.desconto_manual || 0)}\nFrete: ${moeda(pedido.frete)}\nTotal: ${moeda(pedido.total)}\n${pedido.entrega_detalhes}\nFinalize o pagamento: ${url}`);
                        if (wa) {
                            const link = document.createElement('a'); link.className = 'btn btn-secondary';
                            link.textContent = 'Enviar link pelo WhatsApp'; link.href = wa; link.target = '_blank'; link.rel = 'noopener noreferrer';
                            acoes.querySelector('.cobranca-botoes').append(link);
                        }
                    }
                } else if (!bloqueado || (p?.metodo === 'checkout' && !['cancelado', 'finalizado'].includes(pedido.status))) {
                    acoes.innerHTML = `<p>Confirme a entrega e o valor antes de emitir. O link aceitará um pagamento e terá validade de 24 horas.</p>
                        <p>O checkout oferece Pix e cartão de crédito parcelado. As taxas, descontos por meio de pagamento e condições são definidos na conta InfinitePay. O total enviado aqui inclui somente produtos, desconto manual e frete.</p>
                        <div class="cobranca-botoes"><button type="button" id="cobranca-gerar" class="btn btn-primary">${p ? 'Recuperar cobrança Pix / crédito' : 'Gerar checkout Pix / crédito'}</button></div>`;
                    $('cobranca-gerar').disabled = pedido.frete == null || !pedido.entrega_tipo;
                    $('cobranca-gerar').addEventListener('click', () => executar(acoes, feedback, async () => {
                        await api(`/pagamentos/pedidos/${pedido.id}/checkout`, {});
                        await window.pedidosAdmin.abrir(pedido.id);
                        window.pedidosAdmin.listar();
                    }));
                }
                if (historico.length) {
                    const detalhes = document.createElement('details');
                    const titulo = document.createElement('summary'); titulo.textContent = 'Tentativas anteriores de pagamento'; detalhes.append(titulo);
                    const lista = document.createElement('ul');
                    historico.forEach(tentativa => {
                        const item = document.createElement('li');
                        item.textContent = `${tentativa.modalidade === 'debit' ? 'Débito' : 'Crédito'} · ${Number(tentativa.parcelas || 1)}x · substituída em ${new Date(tentativa.substituida_em).toLocaleString('pt-BR')} após conferência do operador.`;
                        lista.append(item);
                    });
                    detalhes.append(lista); alvo.append(detalhes);
                }
            } catch (error) { if (alvo.isConnected) alvo.textContent = error.message; }
        }
    };

})();
