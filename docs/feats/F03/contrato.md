# Contrato · F03

Pré-requisitos. Node.js 24 LTS, Docker Compose para o fluxo HTTP, banco temporário para `node --test`, contas da seed e eventos futuros criados pelo organizador. Usar os cartões fictícios do brief e o modo simulado padrão na verificação de tempo.

| Item | Critério PRD | Verificação e resultado esperado |
| --- | --- | --- |
| C03-01 | F03-A, X13 | Com participante autenticado, comprar pela vitrine e seguir o redirecionamento. Meus ingressos identifica o evento, o status pendente e o código da compra. Fazer nova compra em outro evento e conferir código distinto. Outra conta autenticada não vê esses ingressos. |
| C03-02 | F03-A, X23 | Criar evento rascunho e rejeitar compra. Publicar evento de lotação 1, reservar um ingresso pendente com o preço inicial e verificar que a disponibilidade cai para zero antes do pagamento. Editar o preço e verificar que o valor registrado da primeira compra permanece. |
| C03-03 | F03-B, X23 | Com final `0001`, observar confirmação em 2–5 segundos com a vaga ainda ocupada. Com final `0002`, observar recusa em 2–5 segundos e liberação da vaga. Repetir com finais `0003` e `0004`, verificando que continuam pendentes antes de 30 segundos e finalizam até 40 segundos. |
| C03-04 | F03-B | A cada rodada, criar novo evento publicado de lotação 5. Disparar 30 compras concorrentes. Exigir 5 reservas e 25 rejeições por lotação, com vagas ocupadas iguais a 5. Executar duas rodadas independentes. |
| C03-05 | F03-A, X34 | Comprar uma vaga pela vitrine e outra como parceiro. A consulta de F03 devolve ambos os ingressos pelo ID. A compra do parceiro não aparece no histórico do participante e ambas contam na disponibilidade. |
| C03-06 | F03-B, X35 | Com um ingresso confirmado e um pagamento lento pendente, cancelar o evento antes da resposta lenta. Conferir estorno e cancelamento no estado persistido. Processar a resposta tardia e conferir que os dois estados terminais continuam. |
| C03-07 | F03-A | Enviar cartão com menos de 16 dígitos e conferir rejeição sem novo ingresso. O esquema e os registros de compra contêm somente o resultado simulado e seu vencimento, além dos metadados do ingresso e comprador. |
