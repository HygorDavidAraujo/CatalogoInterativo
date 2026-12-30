# Catálogo Interativo - Davini Vinhos Finos

Sistema web completo de catálogo interativo para exibição de vinhos da vinícola com backend Node.js, banco de dados PostgreSQL (Neon) e upload de imagens.

## 📋 Sobre o Projeto

Este é um catálogo interativo moderno desenvolvido para a Davini Vinhos Finos, permitindo a exibição organizada dos vinhos disponíveis com informações detalhadas e um sistema de administração completo para gerenciamento dos produtos e configurações do site.

## ✨ Funcionalidades

### Página Principal
- **Catálogo de Vinhos**: Exibição em cards com foto, tipo, uva, safra e preço
- **Filtros por Tipo**: Todos, Tintos, Brancos, Rosés e Espumantes
- **Modal de Detalhes**: Informações completas ao clicar em um vinho
- **Seção de Contato**: Telefone, e-mail, endereço e links para redes sociais
- **Design Responsivo**: Adaptável a diferentes tamanhos de tela

### Painel Administrativo
- **Cadastro de Vinhos**: Formulário completo para adicionar novos vinhos
- **Edição**: Modificar informações de vinhos existentes
- **Exclusão**: Remover vinhos com confirmação
- **Campos do Vinho**:
  - Nome
  - Tipo (Tinto, Branco, Rosé, Espumante)
  - Tipo de Uva
  - Ano de Safra
  - Tempo de Guarda
  - Harmonização
  - Descrição
  - Preço
  - URL da Imagem

## 🎨 Características do Design

- **Cores**: Paleta inspirada em vinhos com tons de borgonha, dourado e marrom
- **Tipografia**: Moderna e legível
- **Animações**: Transições suaves e efeitos hover
- **Layout**: Grid responsivo para os cards de vinhos

## 🚀 Como Instalar e Executar

### Pré-requisitos
- **Node.js** (versão 20 ou superior)
- **PostgreSQL** (ou um projeto Neon)
- **npm** (gerenciador de pacotes do Node.js)

### Passo 1: Clonar o Repositório
```bash
git clone https://github.com/SEU_USUARIO/CatalogoInterativoDaviniVinhosFinos.git
cd CatalogoInterativoDaviniVinhosFinos
```

### Passo 2: Instalar Dependências
```bash
npm install
```

### Passo 3: Configurar Banco de Dados
1. Crie um banco PostgreSQL no Neon.
2. Execute `database/schema.postgresql.sql` no SQL Editor do Neon.
3. Copie a connection string pooled do Neon para `DATABASE_URL`.

Para executar localmente, use `.env` com:
```bash
DATABASE_URL=postgresql://usuario:senha@host-neon/nome_do_banco?sslmode=require
```

### Passo 4: Configurar Variáveis de Ambiente
1. Copie o arquivo `.env.example` para `.env`:
```bash
cp .env.example .env
```

2. Edite o arquivo `.env` com suas configurações:
```env
DATABASE_URL=postgresql://usuario:senha@host-neon/nome_do_banco?sslmode=require
JWT_SECRET=gere-uma-chave-aleatoria-forte
PORT=3000
```

### Passo 5: Iniciar o Servidor
```bash
npm start
```

Ou para desenvolvimento com auto-reload:
```bash
npm run dev
```

### Passo 6: Acessar o Sistema
- **Site Principal**: http://localhost:3000
- **Painel Admin**: http://localhost:3000/admin.html
- **API Status**: http://localhost:3000/api/status

### Testes de pedidos

Execute `npm test` para verificar a criação de pedidos, autenticação, descontos VIP,
validação de produtos, rollback e os valores enviados ao WhatsApp. Os testes usam
um banco simulado, sem acessar o Neon ou enviar mensagens.

Na criação do pedido, o navegador envia os IDs dos produtos e suas quantidades.
A API consulta preços, nomes, disponibilidade e benefícios VIP no PostgreSQL e
calcula os valores em centavos. Campos financeiros enviados por versões anteriores
do carrinho são ignorados. A resposta mantém `pedidoId` e inclui `total` e `itens`
confirmados, usados na mensagem do WhatsApp. Navegador e servidor compartilham a
regra de `js/precos.js`: desconto percentual ou fixo, preço unitário arredondado ao
centavo mais próximo (meio centavo sobe) e total calculado pela soma dos subtotais
em centavos. O desconto nunca aumenta o preço nem gera valor negativo. A regra
antiga que forçava preços terminados em `,90` foi removida. Pedidos já gravados
mantêm seus valores históricos; a regra vale para exibição e novos pedidos.

Catálogo, destaque, ficha e carrinho usam o mesmo cálculo. Login, logout e
atualização dos benefícios atualizam os preços exibidos. Falhas na API de benefícios
não geram descontos de fallback: a interface volta ao preço base até conseguir
consultar os benefícios vigentes. O servidor sempre confirma os preços no Neon.
Ao carregar o catálogo, o carrinho atualiza os preços base dos produtos e sinaliza
itens que saíram da venda. A recompra consulta os produtos atuais; não reaproveita
preços do pedido antigo nem adiciona produtos ocultos/removidos.

Não é necessária migração de banco ou nova variável de ambiente para essas regras.

## 📖 Como Usar

### Visualizar o Catálogo
1. Acesse http://localhost:3000
2. Navegue pelos vinhos usando os filtros por tipo
3. Clique em um vinho para ver detalhes completos

### Gerenciar Vinhos (Painel Admin)
1. Acesse http://localhost:3000/admin.html
2. **Configurar Site**: Edite informações de contato e redes sociais
3. **Cadastrar Vinho**: Preencha o formulário com:
   - Nome, tipo, uva, safra, preço
   - Upload de imagem do computador OU URL externa
   - Informações adicionais (guarda, harmonização, descrição)
4. **Editar/Excluir**: Use os botões na lista de vinhos

## 📁 Estrutura de Arquivos

Para migrar os dados da instância MySQL antiga para o Neon e publicar na Vercel, siga [DEPLOY-VERCEL-NEON.md](./DEPLOY-VERCEL-NEON.md).

```
CatalogoInterativo/
├── api/index.js                    # Entrada da função Vercel
├── config/                         # PostgreSQL, logs e serviços
├── database/schema.postgresql.sql  # Schema do Neon
├── middleware/                     # Autenticação, erros e validação
├── routes/                         # Endpoints Express
├── scripts/                        # Migração MySQL → Neon e testes de e-mail
├── services/                       # Cache e serviços compartilhados
├── css/                            # Estilos do catálogo e do painel
├── images/                         # Ícones e imagens estáticas
├── js/                             # Código do frontend
├── server.js                       # Aplicação Express
└── vercel.json                     # Rotas da implantação Vercel
```

## 💾 Banco de Dados

### Atualização da ficha técnica e do catálogo

Antes do push que dispara o deploy desta versão, execute no SQL Editor do Neon
[`database/migrations/20261119_ficha_tecnica_vinhos.sql`](./database/migrations/20261119_ficha_tecnica_vinhos.sql).
A migração adiciona `vinhos.ficha_tecnica` como JSONB com padrão `{}` e permite
`ano = NULL` para representar um produto sem safra. Ela é repetível e não regrava
vinhos, preços, usuários ou pedidos. A versão anterior pode continuar atendendo
enquanto a migração é aplicada. Para banco novo, use o schema completo atualizado.
Não há novas dependências nem variáveis de ambiente.

O painel possui uma seção opcional de perfil e ficha técnica: produtor, região,
volume, teor alcoólico, estilo/doçura, corpo, acidez, taninos, aromas, intervalo de
serviço, resumo, vinificação, amadurecimento, premiações e link da fonte. Informe
somente dados conferidos; os campos vazios não recebem características presumidas.
Cadastros antigos continuam funcionando com a ficha vazia. O formulário oferece
a opção explícita **Produto sem safra**; na API, informe `ano: null`.

`ficha_tecnica` aceita um objeto no JSON ou um objeto serializado no multipart.
Omissão de um campo na edição preserva o valor salvo; `null` limpa o campo.
A API valida limites, opções, URLs e coerência do intervalo de temperaturas,
inclusive em edições parciais. O banco valida o objeto JSON e a ordem das temperaturas.

O catálogo mostra 2 colunas abaixo de 600 px, 3 de 600 a 1023 px, 4 de 1024 a
1439 px e 5 a partir de 1440 px. Os nomes não são cortados. Busca por nome,
uva, produtor e origem ignora acentos; os filtros reutilizam os dados recentes
por até um minuto e mantêm a contagem e a opção de limpar filtros. A ficha possui
rolagem independente, preço e compra fixos, quantidade, atendimento pelo WhatsApp,
fechamento por Escape, contenção de foco e retorno ao controle de origem.

### Estrutura
O sistema utiliza **PostgreSQL no Neon**. O schema completo das tabelas de catálogo, usuários, pedidos, configurações, benefícios VIP e recuperação de senha está em `database/schema.postgresql.sql`.

### API Endpoints

**Vinhos:**
- `GET /api/vinhos` - Listar todos os vinhos
- `GET /api/vinhos/:id` - Buscar vinho específico
- `POST /api/vinhos` - Criar novo vinho (com upload)
- `PUT /api/vinhos/:id` - Atualizar vinho
- `DELETE /api/vinhos/:id` - Excluir vinho
- `GET /api/vinhos/tipo/:tipo` - Filtrar por tipo

**Configurações:**
- `GET /api/configuracoes` - Buscar todas configurações
- `POST /api/configuracoes` - Atualizar configurações
- `GET /api/configuracoes/:chave` - Buscar configuração específica
- `PUT /api/configuracoes/:chave` - Atualizar configuração específica

## 🔧 Tecnologias Utilizadas

### Frontend
- **HTML5**: Estrutura das páginas
- **CSS3**: Estilização e design responsivo
- **JavaScript**: Funcionalidades e interatividade
- **Font Awesome**: Ícones

### Backend
- **Node.js**: Servidor backend
- **Express**: Framework web
- **PostgreSQL (Neon)**: Banco de dados relacional
- **Vercel**: Hospedagem do site e das rotas Express
- **Multer**: Upload de arquivos
- **CORS**: Comunicação entre frontend e backend

## 📱 Redes Sociais

O site inclui links para:
- Instagram
- Facebook
- WhatsApp

(Os links devem ser atualizados no arquivo `index.html` com os perfis reais da vinícola)

## 📤 Upload de Imagens

Na Vercel, configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` e
`CLOUDINARY_API_SECRET` para o ambiente **Production**, com os dados da conta
Cloudinary. Depois gere um novo deployment pelo fluxo GitHub já configurado;
variáveis adicionadas não atualizam um deployment existente. Não coloque os
valores no código ou em arquivos versionados.

Sem essas variáveis, o upload responde HTTP 503 com `UPLOAD_NOT_CONFIGURED` e
não grava o produto. Cadastro sem foto e imagem por URL continuam disponíveis.
O formulário preserva os dados em caso de falha e impede envios simultâneos.

O sistema suporta duas formas de adicionar imagens:

1. **Upload via Cloudinary**: Configure as variáveis Cloudinary no ambiente para armazenar as imagens de forma persistente. O disco local de funções Vercel não deve ser usado como armazenamento permanente.

2. **URL Externa**: Cole uma URL de imagem hospedada externamente

## 🔒 Segurança

### Consultas e validação de produtos e benefícios

`GET /api/vinhos` é público e lista somente produtos ativos (incluindo o legado
`ativo IS NULL`). Para listar inativos, utilize `?admin=true` com um Bearer token
de uma sessão administrativa válida. A autorização acontece antes do cache;
respostas administrativas usam `Cache-Control: private, no-store` e não são
armazenadas no cache compartilhado. A listagem pública utiliza um novo namespace
para não reutilizar respostas de versões anteriores.

`GET /api/vinhos/:id` responde 404 para produtos ocultos na consulta pública.
Administradores podem consultá-los com `?admin=true` e autenticação. Detalhes são
consultados no banco, sem reaproveitar entradas em cache. O frontend administrativo
envia o token ao carregar a lista. IDs, paginação, ordenação e tipos são validados.

Cadastro e edição usam as mesmas restrições: nome de 3 a 200 caracteres, uva de
2 a 255, safra inteira de 1900 até o próximo ano e preço de R$ 0,01 a R$ 999.999,99,
com até duas casas decimais. Uva é obrigatória no cadastro; informe o ano ou
`null` para produto sem safra. A edição parcial preserva os campos não informados. Os seis
tipos aceitos correspondem aos tipos do banco. `suco_integral` é apenas um filtro
que agrupa os dois tipos de suco, e não um tipo de produto gravável. O estoque é
gravado em `estoque_fisico`, como total absoluto de unidades, com `estoque_versao`
na edição para proteger alterações simultâneas.

Para ativar e operar reservas, baixa por pagamento e reposição manual, consulte
[Controle de estoque](docs/controle-estoque.md).

O catálogo também tem [prévias de compartilhamento](docs/previa-compartilhamento.md),
com capa da loja no link principal e foto e nome do rótulo nos links individuais.

As [promoções de vinhos](docs/promocoes-vinhos.md) permitem desconto percentual ou
em reais, filtro público e aplicação do menor preço entre a oferta e o benefício VIP.

Benefícios percentuais aceitam valores de 0 a 100; descontos fixos aceitam valores
não negativos, com até duas casas decimais. Cadastro e edição validam também nome,
slug, cor hexadecimal e ordem. Essas validações são aplicadas na API; não regravam
produtos ou benefícios antigos e não substituem a revisão de dados alterados
diretamente no banco. O formulário calcula dinamicamente o limite de safra.

### Renderização e política de conteúdo

O helper `js/render-seguro.js` trata texto e atributos HTML, valida URLs HTTP/HTTPS
e limita cores VIP a hexadecimal. Catálogo, destaque, carrinho, administração,
clientes e históricos escapam os dados no momento de exibição, preservando os
valores originais usados pelos formulários e pedidos. Mensagens dinâmicas usam
`textContent`. Descrições são exibidas como texto, sem suporte a HTML cadastrado.

Botões e seletores utilizam `addEventListener`; os scripts das páginas são externos.
A CSP permite scripts somente da própria origem e bloqueia eventos inline e
`eval`. O Express configura essa política pelo Helmet; `vercel.json` também
configura a política para os arquivos estáticos servidos diretamente pela Vercel.
Estilos inline permanecem permitidos para compatibilidade com a interface atual.

O Service Worker usa uma nova versão de cache e revalidação de `/sw.js` na Vercel.
As alterações seguem o deploy GitHub → Vercel e não exigem migração no Neon,
novas dependências ou variáveis de ambiente. Depois do deploy, confira os headers
na página principal e em uma página HTML, além dos fluxos de catálogo e administração.

`npm test` inclui regressões com conteúdo malicioso em produtos, clientes,
pedidos e benefícios, além de conferir scripts externos e CSP. A verificação
adicional em navegador foi feita com API e dados simulados locais, sem gravar no
Neon, enviar pedidos reais ou comprovar a configuração do deployment publicado.

### Status dos pedidos

API, administração e perfil usam as definições de `js/pedido-status.js`:
Pendente, Aguardando Pagamento, Confirmado, Em Preparação, Em Rota de Entrega,
Finalizado e Cancelado. A seleção do administrador só confirma a mudança após
resposta da API; falhas restauram o status anterior. Apenas administradores
podem atualizar status, e pedidos inexistentes retornam HTTP 404.

Os registros antigos são preservados. Na leitura, `processando` é exibido como
`em_preparacao`, `enviado` como `em_rota_entrega` e `entregue` como `finalizado`.
A API também aceita esses nomes antigos ao atualizar e grava o valor padronizado.

Antes do push desta atualização, execute no Neon
`database/migrations/20261110_status_pedidos.sql`. A migração atualiza somente
a restrição de status, mantendo os nomes antigos aceitos no banco e sem regravar
pedidos. Para bancos novos, use o schema completo atualizado.

### Autenticação e sessões

Contas com senhas antigas devem usar **Esqueci minha senha**. O login encaminha
essas contas para a recuperação por e-mail; a nova senha só é gravada após a
confirmação de um token válido. A rota antiga `POST /api/auth/atualizar-senha`
responde com HTTP 410 e não consulta nem altera usuários. O login com bcrypt e
os links de recuperação existentes continuam funcionando.

As sessões são registradas no PostgreSQL e verificadas em cada chamada autenticada.
O endpoint legado `GET /api/auth/verificar` está desativado: responde HTTP 410
com `AUTH_ENDPOINT_RETIRED`, independentemente do e-mail ou token informado,
sem consultar usuários nem revelar dados ou a existência de uma conta.
O frontend utiliza `GET /api/auth/me`, que exige uma sessão válida e retorna
somente os dados do titular autenticado. Esta desativação não exige migração
de banco. Os testes cobrem consultas anônimas, tokens inválidos e sessões válidas.

O logout encerra a sessão atual e limpa as credenciais das abas do navegador,
preservando o carrinho. Trocas de senha ou de permissão administrativa revogam
todas as sessões da conta por um trigger no banco; alterações comuns de perfil
ou de benefício VIP não encerram as sessões.

**Antes de publicar esta versão em um banco já existente**, execute no SQL Editor
do Neon o arquivo `database/migrations/20261110_sessoes_usuario.sql`. O arquivo é
aditivo e pode ser aplicado com a versão anterior ainda em uso. Após o deploy,
usuários com tokens anteriores precisarão entrar novamente uma vez. Para bancos
novos, o schema completo já contém a tabela e o trigger. Veja também
[DEPLOY-VERCEL-NEON.md](./DEPLOY-VERCEL-NEON.md).

Execute `npm test` para rodar os testes de pedidos e autenticação. Os testes usam
banco e envio de e-mail simulados, sem acessar o Neon ou enviar mensagens reais.

**Importante**:
- Defina um `JWT_SECRET` forte e exclusivo na Vercel.
- Armazene URLs e credenciais somente em variáveis de ambiente; não as versione.
- Faça backups protegidos e teste a restauração.
- Depois de remover segredos do diretório de trabalho, avalie também a limpeza coordenada do histórico Git.

## Envio de e-mails

O envio é centralizado em `services/emailService.js`: tenta primeiro a API do
Resend e, em caso de erro, tenta SMTP (Gmail ou outro provedor). O Gmail usa SMTP
com senha de aplicativo, sem integração com a API do Google. Uma resposta do
Resend com `error` ou sem ID não é considerada sucesso.

| Evento | Destinatário |
| --- | --- |
| Cadastro de nova conta | Cliente: boas-vindas, nome, e-mail, telefone e link do catálogo |
| Recuperação de senha | Titular da conta, link válido por uma hora |
| Novo pedido confirmado no banco | Cliente e loja, em mensagens separadas |
| Mudança de status, incluindo cancelamento | Cliente |

Salvar novamente o mesmo status não reenvia a mensagem. Notificações de pedidos
são aguardadas antes da resposta HTTP, inclusive em ambiente serverless, e somente
começam após a confirmação da transação. Os valores vêm do pedido gravado.

O e-mail de cadastro é enviado depois de gravar a conta e usa os mesmos provedores
e fallback. Inclui orientação para recuperar o acesso em "Esqueci minha senha";
a senha e seu hash nunca entram na mensagem. Uma falha de envio preserva a conta
criada e não bloqueia o login. Essa mensagem é uma confirmação do cadastro realizado,
sem exigir ativação da conta por link. O envio vale para novos cadastros; não há
disparo retroativo para contas existentes.

Após o cadastro, o formulário de login mostra uma confirmação persistente com o
endereço de destino e orientação para verificar spam ou lixo eletrônico. A API
informa `emailEnviado` conforme a aceitação pelo provedor. Se o envio falhar, a tela
informa a falha e confirma que a conta já pode ser acessada. O aviso não afirma que
a mensagem chegou à caixa de entrada. Cadastro não inicia uma sessão automaticamente.

O cadastro exige senha de 6 a 100 caracteres com pelo menos uma letra minúscula.
A tela apresenta os motivos da validação e evita dois envios simultâneos. Por IP,
há limite de 3 contas criadas por hora e 20 tentativas a cada 15 minutos; requisições
recusadas não consomem a cota de contas criadas. Respostas 429 incluem `Retry-After`,
usado pela interface para informar o tempo de espera.

Configure as variáveis de `.env.example` também na hospedagem:

- `APP_URL`: endereço público HTTPS do catálogo, sem caminho de página. Em produção,
  localhost é recusado. Na ausência da variável, utiliza
  `VERCEL_PROJECT_PRODUCTION_URL`, se disponível.
- `RESEND_API_KEY` e `RESEND_FROM`: chave e remetente de domínio verificado. O domínio
  `resend.dev` é destinado a testes e restringe destinatários. Consulte a
  [documentação do Resend](https://resend.com/docs/send-with-nodejs).
- `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_PORT`: credenciais e remetente do
  fallback. Gmail exige senha de aplicativo; use 465 para TLS ou 587 para STARTTLS.
  Para outros provedores, configure também `SMTP_HOST`. O remetente SMTP deve ser
  autorizado pelo provedor e é independente de `RESEND_FROM`. Não omita as
  dependências opcionais na instalação se precisar do Nodemailer.
- `ORDER_NOTIFICATION_EMAIL`: e-mails da loja separados por vírgula. Sem essa
  variável, usa o e-mail das configurações do catálogo; se vazio, usa as contas
  administrativas cadastradas.

Administradores autenticados podem consultar `GET /api/auth/test-email` para
diagnosticar a presença da configuração sem enviar mensagens. Para um envio real,
use `POST /api/auth/test-email` com `Authorization: Bearer <token-do-admin>` e
corpo JSON `{"email":"destinatario@dominio.com"}`. Sucesso significa aceitação pelo
provedor; confirme também o recebimento, a pasta de spam e os registros do provedor.

`npm test` inclui testes com banco e provedores simulados para recuperação,
fallback, destinatários, conteúdo, permissões e eventos dos pedidos. Esses testes
não comprovam credenciais, DNS, acesso SMTP da hospedagem ou entrega real.

Falhas dos dois provedores ficam nos logs com prefixo `[email]`, sem conteúdo dos
e-mails ou links de recuperação. O pedido permanece gravado; não há fila persistente
de reenvio automático após a falha de ambos os provedores. Na recuperação, a resposta
continua genérica para não revelar contas cadastradas; o cliente pode solicitar
outro link. Há limite de cinco solicitações por IP a cada 15 minutos.

## Navegação do painel

O painel é dividido nas guias Pedidos, Catálogo, Clientes e Configurações, todas na
mesma página. Clientes reúne lista, edição e histórico, mantendo os filtros ao
alternar seções. Os vínculos entre cliente e pedido também abrem sem recarregar o
painel. O endereço antigo `clientes.html` redireciona para `admin.html#clientes`,
preservando o cliente solicitado. O Catálogo possui as guias Vinhos cadastrados e
Cadastro e edição. Editar um rótulo abre o formulário; salvar ou cancelar retorna à
lista, preservando a busca e o filtro de tipo. Alternar entre seções mantém o
rascunho durante a página aberta; recarregar a página descarta dados não salvos.
Os endereços `admin.html#catalogo` e `admin.html#configuracoes` abrem as respectivas
seções. Links de pedidos vindos do histórico continuam abrindo o pedido correto.

## Pedidos recebidos no painel

O painel administrativo reúne os pedidos existentes, com busca por cliente, e-mail
ou número, filtro de status e páginas de 20 registros. Os detalhes exibem os itens,
valores e observações gravados no pedido. A alteração de status usa a mesma API do
histórico do cliente. Há links entre o pedido no painel e o cadastro do cliente.

O contador de Pedidos informa os pedidos em aberto. O botão Avisos mostra as
notificações não lidas do administrador. A Central de notificações salva as leituras
no Neon, mantendo-as após recarregar, sair e entrar novamente. Abrir um pedido marca
o aviso correspondente como lido; a leitura de um administrador não afeta os outros.
O monitoramento com o painel visível consulta o resumo a cada 30 segundos.

O push é opcional por dispositivo, ativado por um clique explícito na central.
Cada inscrição no servidor está vinculada à sessão: sair do sistema a remove e
suspende os avisos localmente. A preferência do dispositivo é preservada e o push
é restaurado ao retornar ao painel com a mesma conta. O aviso externo
usa texto genérico, sem dados pessoais do cliente. O toque abre o pedido no painel,
com autenticação. A ativação é descrita em [NOTIFICACOES-PUSH.md](NOTIFICACOES-PUSH.md).

A migração `database/migrations/20261119_notificacoes_push.sql` deve ser executada
antes do deploy desta versão. Ela cria os avisos na mesma transação do pedido e não
gera notificações retroativas para pedidos antigos. Todas as consultas operacionais
exigem administrador e desabilitam cache.

## Links individuais e cards do catálogo

Cada rótulo pode ser compartilhado por `/?vinho=ID`. Ao abrir o endereço, o catálogo
carrega e exibe a ficha no pop-up, respeitando a confirmação de idade. A ficha oferece
compartilhamento nativo (ou cópia do link) e envio pelo WhatsApp. O link público contém
somente a identificação do vinho. Vinhos ocultos ou inexistentes não abrem ficha.
Os botões Voltar e Avançar acompanham a abertura do pop-up.

Os cards usam imagens e espaçamentos mais compactos, mantendo nomes completos,
botões de pelo menos 44 pixels e a grade de duas a cinco colunas. Não há mudança
de banco ou configuração de hospedagem para publicar esses ajustes.

No celular, a altura da foto acompanha a altura disponível da tela. O card prioriza
nome, origem/volume e preço, com detalhes e carrinho lado a lado; uvas, safra,
produtor e perfil sensorial permanecem na ficha. O botão de carrinho usa um ícone
com nome acessível. A grade foi validada com duas linhas completas em telas de
320×568 a 430×932, usando os rótulos de teste. Nomes maiores, zoom e preferências
de tamanho de texto podem aumentar a altura para preservar a leitura.

## Pagamentos online InfinitePay

O painel permite definir entrega/frete antes de gerar um checkout de uso único,
e compartilhar o link pelo WhatsApp. A confirmação online consulta a API InfinitePay.
Em 07/12/2026, a venda presencial e a comunicação com InfiniteTap foram desativadas
no painel e bloqueadas no servidor. Os registros anteriores permanecem disponíveis
para consulta. A desativação não exige migração SQL.

Antes do deploy, execute a migração e configure as variáveis da conta da loja.
Consulte [PAGAMENTOS-INFINITEPAY.md](PAGAMENTOS-INFINITEPAY.md) para ativação,
operação, testes e limitações de cancelamento e estorno.

## 🎯 Melhorias Futuras

- ✅ Sistema completo de backend com Node.js
- ✅ Banco de dados PostgreSQL (Neon)
- ✅ Upload de imagens
- ✅ API RESTful
- 🔲 Autenticação de administrador
- 🔲 Sistema de busca por nome
- 🔲 Exportação de catálogo em PDF
- 🔲 Relatórios e estatísticas
- 🔲 Sistema de categorias personalizadas
- 🔲 Integração com WhatsApp Business API

## 📝 Licença

© 2025 Davini Vinhos Finos. Todos os direitos reservados.

---

Desenvolvido para a Vinícola Jolimont
