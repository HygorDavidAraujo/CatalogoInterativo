# Prévias de compartilhamento

O catálogo entrega Open Graph e Twitter Cards diretamente no HTML. Os robôs de compartilhamento conseguem ler a imagem, o título e a descrição sem executar o JavaScript do catálogo ou passar pela confirmação de idade. Navegadores e robôs recebem o mesmo HTML; a confirmação de idade continua funcionando na interface.

- O link principal usa a capa `images/compartilhamento-davini-v2.jpg`, com marca, taça e garrafa em vinho e dourado.
- Links no formato `/?vinho=ID` usam nome, informações públicas e foto do rótulo. As fotos públicas e não assinadas do Cloudinary recebem uma versão em JPEG, com margem e proporção de 1200 × 630. O arquivo original do produto permanece intacto.
- Produtos sem foto usam a capa. Produtos inativos, inexistentes ou links com IDs inválidos usam somente a prévia geral, preservando o comportamento atual da ficha.
- Nome da loja e descrição vêm das configurações existentes. A origem das URLs vem de `APP_URL`, com o domínio atual do catálogo como alternativa. Cabeçalhos Host e parâmetros de sessão não entram no canonical.
- Uma falha ou demora do banco mantém a página funcionando e utiliza a capa e os textos padrão. A disponibilidade de estoque continua sendo consultada pela API própria.

Os encaminhamentos de `/` e `/index.html` em `vercel.json` passam pelo backend para que a prévia individual também seja gerada na hospedagem. O `index.html` mantém metadados padrão como alternativa estática.

O endereço público `/catalogo` também entrega o catálogo completo e possui canonical próprio para novos compartilhamentos. `/catalogo/` redireciona para a versão sem barra, preservando o ID do vinho. Esse novo endereço permite testar uma prévia nova quando os aplicativos já guardaram a versão anterior da raiz ou de `index.html`.

Não há migração de banco nem novas variáveis de ambiente. Publique os arquivos pelo fluxo normal de commit e deploy. As plataformas mantêm seus próprios caches de prévias; mensagens antigas e aplicativos que já consultaram a URL podem continuar exibindo a apresentação anterior durante algum tempo.

## Capa e origem da arte

Arquivo de compartilhamento: `images/compartilhamento-davini-v2.jpg`, JPEG de 1732 × 908 e 174.770 bytes, convertido com qualidade 85 a partir da arte original. O PNG de aproximadamente 1,8 MB permanece preservado em `images/compartilhamento-davini.png`. A arte foi criada com a ferramenta nativa `imagegen`, usando como referência a logo pública já utilizada no catálogo. Não foi usada a alternativa por CLI/API.

A versão inicial não atendia ao tamanho específico do WhatsApp. A [documentação oficial de prévias](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews) pede imagem abaixo de 600 KB, largura mínima de 300 px, proporção até 4:1 e tags no primeiro trecho de 300 KB do HTML. Os testes agora verificam o formato real do JPEG, suas dimensões, o acesso público e um orçamento conservador abaixo de 300 KB. Uma resposta HTTP 200, sozinha, não comprova compatibilidade da prévia.

A capa otimizada recebe `Cross-Origin-Resource-Policy: cross-origin` para permitir incorporação por outras origens. A exceção vale apenas para esse arquivo público; as demais respostas mantêm sua política original. Consulte a [referência de CORP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Resource-Policy).

Prompt usado:

> Create a finished premium website social-sharing cover for DAVINI VINHOS FINOS, an elegant Brazilian wine catalog. Landscape Open Graph image, 1.91:1 aspect ratio, target exactly 1200 x 630 pixels if possible. Reference image is the EXISTING brand logo: faithfully retain its circular grapevine emblem and DAVINI lettering, do not invent or alter the brand wording. Deep burgundy #6B1C40 and very dark wine background, restrained warm gold accents, elegant editorial typography, spacious composition readable as a WhatsApp link preview thumbnail. Place the white actual circular Davini logo clearly on left, centered vertically, with generous safe margins. On right create a sophisticated still-life of a red-wine glass and a dark unbranded wine bottle, subtle soft studio lighting and fine grapevine shadows; no invented bottle brand label. Include crisp exact Portuguese text on the lower/right-center region: 'Catálogo de vinhos' and a smaller subtitle 'Conheça os rótulos. Encontre o seu vinho.' No prices, no promotions, no QR codes, no URLs, no extra text. Ensure strong contrast, refined premium look, absolutely no busy background, retain key elements within the central safe area for social crops. Deliver a single flat finished share cover, not a mockup of a browser, mobile phone, or card.

## Validação

Para diagnosticar o WhatsApp, cole o endereço principal em uma nova mensagem e aguarde dez segundos antes de enviar. Para testar a consulta de uma URL nova, use `/?previa=davini`. A URL canônica permanece a raiz. Filtre os registros da Vercel por `previa-social`. O servidor registra o tipo de cliente, o recurso, o status HTTP, a conclusão e a duração. A consulta da capa pode vir de outro cliente ou ser atendida por cache. O agente declarado não autentica quem fez o acesso e o registro não comprova a exibição da prévia.

`npm test` inclui testes de HTML recebido por robôs, prévias de produtos, imagens alternativas, privacidade de produtos inativos, escape de atributos, canonical, indisponibilidade do banco e dimensões da capa. A aprovação do layout de mensagens em cada aplicativo depende da plataforma; os testes verificam os metadados efetivamente entregues pelo site.

Referências: [Open Graph](https://ogp.me/), [encaminhamentos da Vercel](https://vercel.com/docs/project-configuration/vercel-json).
