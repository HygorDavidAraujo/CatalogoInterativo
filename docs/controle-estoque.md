# Controle de estoque

## Ativação no Neon e na Vercel

1. Antes de publicar o código, execute `database/migrations/20261230_controle_estoque.sql` no SQL Editor do mesmo banco Neon usado na produção. A migração é aditiva e repetível; não apaga produtos, pedidos ou pagamentos.
2. Faça commit e publique pelo fluxo GitHub → Vercel. Não há novas variáveis de ambiente ou serviços para configurar.
3. Em **Catálogo → Editar produto**, informe o estoque físico de cada rótulo e salve. Produtos existentes começam com **zero**, para não oferecer unidades sem contagem. Durante o preenchimento, esses produtos aparecem esgotados.
4. Confira a disponibilidade no catálogo. Não execute o arquivo completo `schema.postgresql.sql` em uma base existente; ele serve para novas instalações.

## Uso no dia a dia

O campo **Estoque físico (unidades)** representa o total de garrafas que a loja possui, incluindo as unidades reservadas e ainda não pagas. Ele substitui o valor anterior; não soma uma entrada.

Não inclua na contagem unidades já pagas e separadas para entrega: a baixa delas já ocorreu, mesmo que as garrafas ainda estejam na loja.

Exemplo: a loja possui 10 unidades e há 2 reservadas. O cadastro mostra 10 e o catálogo mostra 8 disponíveis. Se chegarem mais 6 unidades, informe 16. Se vender uma unidade fora do site antes de qualquer pagamento desses pedidos, informe 9. Depois de um pagamento aprovado, o sistema já descontou as unidades vendidas: use o novo total físico exibido ao reabrir o cadastro.

O sistema impede gravar quantidade menor que as reservas ativas. Nesse caso, confira os pedidos em aberto, cancele os que não serão atendidos ou aguarde a expiração dos carrinhos. Se um pagamento alterar a contagem durante a edição, reabra o cadastro e confira o valor antes de salvar novamente.

## Reservas e baixa

- Adicionar, alterar ou remover itens exige confirmação do servidor. A reserva vale por **15 minutos** e a alteração dos itens renova esse prazo para o carrinho inteiro. Ler a página ou deixá-la aberta não renova a reserva.
- A disponibilidade de todos os clientes considera reservas em carrinhos e pedidos. Alterações próprias aparecem após a confirmação da API; as de outros clientes são consultadas a cada **5 segundos**, enquanto a página está visível. Nenhuma disponibilidade é servida pelo cache do service worker.
- Ao enviar o pedido, as mesmas unidades passam do carrinho para uma reserva do pedido. Essa reserva permanece até pagamento ou cancelamento, inclusive durante o cálculo do frete. Cancele pedidos abandonados para liberar o estoque; a expiração de um link de pagamento não cancela o pedido automaticamente.
- A baixa física ocorre apenas após a aprovação verificada na InfinitePay. Mudar manualmente o status para “confirmado” não registra pagamento nem dá baixa.
- Cancelar antes do pagamento libera a reserva. Cancelar depois da baixa devolve as unidades uma única vez. O cancelamento do pedido **não realiza estorno financeiro**; mantenha o procedimento de conferência e estorno na InfinitePay.
- Pedidos cancelados não podem ser reabertos: crie outro pedido para reservar novamente. Pagamentos tardios de pedidos já cancelados mantêm o alerta financeiro existente e não consomem o estoque liberado.
- A identificação do carrinho fica no navegador e é enviada em cabeçalho. Outra aba do mesmo navegador compartilha o carrinho; revisões impedem sobrescritas concorrentes. Limpar os dados do navegador perde essa identificação, e a reserva anterior expira normalmente.

## Pedidos anteriores à implantação

A migração não recria movimentações antigas. Uma cobrança nova para pedido antigo exige estoque disponível e cria sua reserva. Links emitidos anteriormente continuam tendo os pagamentos reconhecidos. Se o estoque não permitir a baixa, o pedido recebe um aviso de **baixa pendente** no painel: confira o estoque físico no cadastro e use **Regularizar baixa de estoque** no detalhe do pedido. Esse botão desconta as unidades pendentes com proteção contra repetição. Faça a contagem antes de entregar esses pedidos para evitar descontar a mesma venda duas vezes manualmente.

## Verificação

`npm test` inclui testes com PostgreSQL em memória para falta de estoque, disputa entre carrinhos, expiração, versões, reserva de pedido, pagamento verificado, callbacks repetidos, cancelamento e cobranças antigas. Os testes usam provedor e notificações isolados, sem pagamentos, mensagens ou alterações na produção.
