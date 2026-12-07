# F03 · Compra e pagamento

O participante autenticado compra um ingresso por vez. A mesma operação de reserva atende a API de parceiros. A compra devolve um ingresso pendente e o gateway simulado resolve o pagamento em segundo plano.

## Reserva

`createPurchases(db, { fastMs, slowMs })` expõe `buy({ eventId, participantId, buyerEmail, cardNumber })`, `find(id)`, `settle(now)` e `registerRoutes(router)`. A camada de compra aceita cartão com exatamente 16 dígitos. A rota da vitrine obtém o participante da sessão. A integração parceira encaminha o e-mail do comprador e deixa o vínculo com participante vazio.

Com `BEGIN IMMEDIATE`, a reserva consulta o evento e exige estado publicado, conta ingressos pendentes e confirmados, verifica a lotação e insere o ingresso. A transação captura o preço atual em centavos, o resultado previsto, o vencimento do pagamento e um código aleatório único. O número do cartão fica apenas na memória durante a requisição.

## Gateway

Os padrões são 2,6 segundos para finais `0001` e `0002` ou finais desconhecidos e 33 segundos para finais `0003` e `0004`. Os finais `0001` e `0003` aprovam. O worker consulta vencimentos persistidos. Um único comando SQL finaliza somente ingressos pendentes de eventos publicados e com vencimento alcançado. Uma recusa deixa de ocupar vaga. Uma resposta tardia preserva ingressos estornados ou cancelados.

## Interface

`POST /comprar/:eventId` recebe `cardNumber` e redireciona a compra bem-sucedida para `GET /meus-ingressos`. A lista filtra pelo participante da sessão e mostra nome do evento, rótulo em português e código. A pessoa pode recarregar para ver a confirmação. Em caso de lotação, a resposta mostra `Ingressos esgotados`. Evento inexistente, rascunho ou cancelado impede a compra.

O serviço de parceiros consulta ingressos por ID e a operação de eventos consome preço, status e informação de check-in pelo contrato persistido.
