const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const seguro = require('../js/render-seguro');

function pagina(endereco = 'https://catalogo.example.test/', idade = true) {
    const eventos = {}, abertos = [];
    const modal = { style: { display: 'none' } }, aviso = { textContent: '' };
    let fechados = 0;
    const win = { location: { href: endereco, origin: new URL(endereco).origin }, RenderSeguro: seguro,
        idadeManager: { confirmacao: idade }, addEventListener: (nome, callback) => { eventos[nome] = callback; } };
    const pilha = [{ url: endereco, state: null }]; let indice = 0;
    win.history = { state: null,
        pushState(state, _, url) { pilha.splice(++indice); pilha.push({ url: String(url), state }); win.location.href = String(url); this.state = state; },
        replaceState(state, _, url) { pilha[indice] = { url: String(url), state }; win.location.href = String(url); this.state = state; },
        back() { if (indice) { const atual = pilha[--indice]; win.location.href = atual.url; this.state = atual.state; eventos.popstate?.(); } }
    };
    const context = { window: win, URL, navigator: {},
        document: { getElementById: id => id === 'modal-vinho' ? modal : id === 'link-vinho-feedback' ? aviso : null },
        vinhoManager: { getVinhoPorId: id => ({ 1: { id: 1, ativo: true }, 2: { id: 2, ativo: true }, 3: { id: 3, ativo: false } })[id] },
        isVinhoAtivo: value => value === true,
        abrirModal(id) { abertos.push(id); modal.style.display = 'block'; win.linksVinhos.abriu(id); },
        fecharModal() { fechados++; modal.style.display = 'none'; win.linksVinhos.fechou(); }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/links-vinhos.js'), 'utf8'), context);
    return { win, eventos, abertos, modal, aviso, fechados: () => fechados };
}

test('link individual abre a ficha e o compartilhamento não carrega parâmetros privados', () => {
    const p = pagina('https://catalogo.example.test/?vinho=2&token=privado&utm_source=campanha');
    p.win.linksVinhos.iniciar();
    assert.deepEqual(p.abertos, [2]);
    assert.equal(p.win.linksVinhos.urlPublica(2), 'https://catalogo.example.test/?vinho=2');
    assert.equal(p.win.history.state, null);
    p.win.linksVinhos.fechou();
    assert.equal(new URL(p.win.location.href).searchParams.has('vinho'), false);
});

test('confirmação de idade acontece antes de abrir a ficha compartilhada', () => {
    const p = pagina('https://catalogo.example.test/?vinho=1', null);
    p.win.linksVinhos.iniciar(); assert.deepEqual(p.abertos, []);
    p.win.idadeManager.confirmacao = true;
    p.eventos['idade:confirmada'](); assert.deepEqual(p.abertos, [1]);
});

test('links ocultos, inexistentes, duplicados e inválidos não abrem fichas', () => {
    for (const query of ['vinho=3', 'vinho=999', 'vinho=-1', 'vinho=1.2', 'vinho=2147483648', 'vinho=1&vinho=2', 'vinho=%3Cscript%3E']) {
        const p = pagina(`https://catalogo.example.test/?${query}`);
        p.win.linksVinhos.iniciar(); assert.deepEqual(p.abertos, []);
        assert.match(p.aviso.textContent, /não está disponível/);
    }
});

test('abrir pelo catálogo atualiza o link e Voltar fecha a ficha sem sair do catálogo', () => {
    const p = pagina('https://catalogo.example.test/?utm_source=teste#catalogo');
    p.win.linksVinhos.iniciar(); p.modal.style.display = 'block'; p.win.linksVinhos.abriu(1);
    assert.equal(new URL(p.win.location.href).searchParams.get('vinho'), '1');
    p.win.history.back();
    assert.equal(p.modal.style.display, 'none'); assert.equal(p.fechados(), 1);
    assert.equal(p.win.location.href, 'https://catalogo.example.test/?utm_source=teste#catalogo');
});
