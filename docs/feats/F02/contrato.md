# Contrato de avaliação de F02

Pré-requisitos de teste local. Use Node.js 24 ou o comando Docker do README. Para o domínio isolado, rode `node --test test/f02.test.mjs`. Para os itens integrados, suba a aplicação com uma seed limpa conforme o README.

| Item | Aceite do PRD | Verificação |
| --- | --- | --- |
| F02-C1 | F02-A · R01 | Criação ou edição com dados inválidos e início no passado retorna erro. Uma data futura e os demais campos válidos são persistidos. |
| F02-C2 | F02-B · R02, R03, R05 | Começa `draft`, fica fora da vitrine e aparece após publicar. Com um pendente e um confirmado, reduzir a lotação para um lugar falha. Aumentar a lotação e alterar o preço funciona. Recusados, cancelados e estornados ficam fora da ocupação. |
| F02-C3 | X23 · R02, R03, R05 | F03 usa a disponibilidade publicada e congela o preço no ingresso. Uma alteração de preço só afeta compras futuras. Verificação também coberta pelo contrato de F03. |
| F02-C4 | X24 · R02, R05, R11 | A API parceira lista o mesmo evento publicado com as vagas calculadas e o retira no cancelamento. Verificação também coberta pelo contrato de F04. |
| F02-C5 | X25 · R03, R11, R13 | Somente o proprietário consulta e opera a gestão. O cancelado fica fora da vitrine e a edição e republicação falham. Verificação de interface também coberta pelo contrato de F05. |
