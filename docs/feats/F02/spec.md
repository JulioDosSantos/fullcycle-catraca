# F02 — Catálogo e vitrine

## Dados e ciclo editorial

`createEvents(db)` reúne operações de catálogo em torno de `events`. Cada evento recebe um ID opaco, `organizer_id`, nome, início UTC em ISO 8601, local, lotação inteira e preço em centavos. Novos eventos começam em `draft`. O catálogo público consulta apenas `published`. A gestão usa `listOwned` e `findOwned` para evitar que operações escapem do escopo do proprietário.

`create` e `update` recebem `{ name, startsAt, venue, capacity, priceCents }` e validam os campos no servidor. `update` e `publish` rejeitam o estado `cancelled`. A redução de lotação consulta os ingressos `pending` e `confirmed` na mesma transação de escrita da edição. O bloqueio segue a estratégia de compra da F03. Nenhuma edição sobrescreve o preço copiado para um ingresso existente.

## Fronteiras

- `listPublic()` e `findPublic(id)` retornam eventos vendidos, com `occupied` e `available_seats`. A listagem do parceiro é uma projeção de F04 sobre essa consulta.
- `listOwned(ownerId)` e `findOwned(ownerId, id)` alimentam o painel e vedam dados de outros organizadores. F05 cuida da interface de gestão, da identidade de organizador e do cancelamento.
- O `GET /` entrega a vitrine. Um participante pode enviar um cartão de 16 dígitos a `POST /comprar/:eventId`, provido por F03, quando há vagas. A vitrine informa `Ingressos esgotados` quando as vagas acabam.
