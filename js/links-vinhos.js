(function () {
    'use strict';
    let iniciado = false;
    let sincronizando = false;

    function urlPublica(id) {
        id = window.RenderSeguro.id(id);
        if (!id) return '';
        const url = new URL('/', window.location.origin);
        url.searchParams.set('vinho', id);
        return url.href;
    }

    function abriu(id) {
        const aviso = document.getElementById('link-vinho-feedback');
        if (aviso) aviso.textContent = '';
        if (sincronizando) return;
        const url = new URL(window.location.href);
        if (url.searchParams.get('vinho') === String(id)) return;
        url.searchParams.set('vinho', id);
        window.history.pushState({ ...window.history.state, fichaVinho: true }, '', url);
    }

    function fechou() {
        if (sincronizando) return;
        const url = new URL(window.location.href);
        if (!url.searchParams.has('vinho')) return;
        if (window.history.state?.fichaVinho) window.history.back();
        else {
            url.searchParams.delete('vinho');
            window.history.replaceState(window.history.state, '', url);
        }
    }

    function sincronizar() {
        if (!iniciado) return;
        const valores = new URL(window.location.href).searchParams.getAll('vinho');
        const modal = document.getElementById('modal-vinho');
        if (!modal) return;
        sincronizando = true;
        try {
            if (!valores.length) { if (modal.style.display === 'block') fecharModal(); return; }
            if (window.idadeManager?.confirmacao === null) return;
            const id = valores.length === 1 && /^[1-9]\d*$/.test(valores[0]) ? window.RenderSeguro.id(valores[0]) : null;
            const vinho = id && vinhoManager.getVinhoPorId(id);
            if (vinho && isVinhoAtivo(vinho.ativo)) abrirModal(id);
            else {
                if (modal.style.display === 'block') fecharModal();
                const aviso = document.getElementById('link-vinho-feedback');
                if (aviso) aviso.textContent = 'Este vinho não está disponível no catálogo. Conheça os outros rótulos abaixo.';
            }
        } finally { sincronizando = false; }
    }

    function configurarModal(vinho, modalBody) {
        const url = urlPublica(vinho.id);
        if (!url) return;
        const grupo = document.createElement('div'); grupo.className = 'ficha-compartilhar';
        const botao = document.createElement('button'); botao.type = 'button'; botao.className = 'btn-detalhes';
        botao.textContent = 'Compartilhar vinho';
        const whatsapp = document.createElement('a'); whatsapp.className = 'btn-detalhes';
        whatsapp.textContent = 'Enviar pelo WhatsApp'; whatsapp.target = '_blank'; whatsapp.rel = 'noopener noreferrer';
        whatsapp.href = `https://wa.me/?text=${encodeURIComponent(`Conheça ${vinho.nome}: ${url}`)}`;
        const feedback = document.createElement('p'); feedback.className = 'ficha-compartilhar-feedback'; feedback.setAttribute('role', 'status');
        botao.addEventListener('click', async () => {
            try {
                if (typeof navigator.share === 'function') await navigator.share({ title: vinho.nome, text: `Conheça ${vinho.nome}`, url });
                else { await navigator.clipboard.writeText(url); feedback.textContent = 'Link do vinho copiado.'; }
            } catch (error) {
                if (error.name !== 'AbortError') feedback.textContent = `Copie o link deste vinho: ${url}`;
            }
        });
        grupo.append(botao, whatsapp, feedback);
        modalBody.querySelector('.modal-info').append(grupo);
    }

    function iniciar() {
        if (iniciado || !document.getElementById('modal-vinho')) return;
        iniciado = true;
        window.addEventListener('popstate', sincronizar);
        window.addEventListener('idade:confirmada', sincronizar);
        sincronizar();
    }
    window.linksVinhos = { urlPublica, abriu, fechou, configurarModal, iniciar };
})();
