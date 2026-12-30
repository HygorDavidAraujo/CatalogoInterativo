# Promoções de vinhos

## Operação

Em **Catálogo → Vinhos cadastrados**, cada produto possui um botão de configuração e uma chave **Promoção**. Ativar pela primeira vez abre o cadastro para informar o desconto. Nas vezes seguintes, a chave reutiliza o desconto salvo. Desativar preserva os valores para a próxima campanha.

No cadastro, marque **Habilitar promoção**, escolha **Percentual (%)** ou **Valor em dinheiro (R$)** e informe quanto será descontado. Confira a prévia do preço final e salve. Um desconto em reais representa o abatimento, e não o novo preço do produto: R$ 100 menos R$ 15 resulta em R$ 85.

O desconto deve ser positivo, reduzir o preço em pelo menos um centavo e manter o preço promocional acima de zero. Valores percentuais são menores que 100%. Alterar o preço normal também verifica se a promoção continua válida. Os limites são conferidos na interface, na API e no banco.

## Catálogo e preços

- Os cards, o destaque e a ficha mostram a tag **Promoção**, o preço normal riscado e o preço final em negrito, abaixo do original.
- O botão **Vinhos em Promoção** filtra apenas produtos com promoção ativa. Pode ser combinado com categoria, busca e ordenação pelo preço final.
- Para VIP, vale o **menor preço entre a promoção e o benefício VIP**, sem acumular descontos. Por exemplo, em um vinho de R$ 100 com promoção de 20%, o VIP de 10% paga R$ 80; o VIP de 30% paga R$ 70.
- A mesma regra em centavos é usada pelo navegador e pelo servidor. O servidor ignora preços e descontos enviados pelo cliente e calcula o pedido com os valores atuais do banco.
- Pedidos já enviados mantêm os preços gravados. Desativar ou modificar uma promoção afeta novos pedidos e carrinhos; o link de pagamento de um pedido existente continua usando seu valor registrado.
- A consulta periódica de disponibilidade também atualiza preços e promoções na página aberta, normalmente em até cinco segundos enquanto a aba está visível. A reserva do carrinho garante as unidades, e não congela uma campanha. O preço é confirmado ao enviar o pedido.
- O benefício VIP pode produzir um valor menor que o preço promocional público. Nesse caso, esse menor valor aparece no card e no carrinho.

## Implantação

Execute `database/migrations/20261230_promocoes_vinhos.sql` antes de publicar o código. A migração é repetível e acrescenta três campos e uma restrição de integridade. Todos os produtos existentes começam com a promoção **desativada**, preservando preços, estoques, pedidos e pagamentos.

Não há novas variáveis de ambiente. A atualização da aplicação ocorre por commit na `main` e deploy automático da Vercel. O cache de produtos e a versão do service worker foram atualizados para carregar o formato novo.

Os testes incluem porcentagem, valor fixo, arredondamento, comparação com VIP, habilitar/desabilitar, validação de preço e cobrança do valor congelado no pedido, além da integração com estoque. A conferência em navegador cobre filtro combinado, atualização automática, cadastro, carrinho e cards em seis tamanhos de celular.
