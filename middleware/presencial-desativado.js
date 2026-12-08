const { verificarAdminAuth } = require('./auth');

function desativada(req, res) {
    res.set('Cache-Control', 'private, no-store');
    return res.status(410).json({
        error: 'A venda presencial e a integração InfiniteTap foram desativadas. O checkout online continua disponível.',
        code: 'VENDA_PRESENCIAL_DESATIVADA'
    });
}

// Mantém as URLs antigas bloqueadas inclusive em abas com JavaScript em cache.
// O checkout e seus webhooks continuam seguindo para o router de pagamentos.
function bloquearInfiniteTap(req, res, next) {
    if (!/^\/pedidos\/[^/]+\/(?:tap(?:\/.*)?|trocar)\/?$/i.test(req.path)) return next();
    return verificarAdminAuth(req, res, () => desativada(req, res));
}

module.exports = { desativada, bloquearInfiniteTap };
