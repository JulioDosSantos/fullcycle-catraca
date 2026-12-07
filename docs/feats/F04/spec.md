# F04 · API de parceiros

A API usa `X-Api-Key` com a chave local informada no README. A chave vem antes da leitura ou validação do corpo. A vitrine e a API compartilham a origem de disponibilidade de F02. Compras passam por F03 e não se vinculam a um participante. A consulta usa F03 e retorna `checkedIn` como booleano.

- `GET /api/partner/events` retorna só eventos à venda com `id`, `name`, `startsAt`, `priceCents`, `availableSeats`.
- `POST /api/partner/events/:eventId/purchases` valida e-mail e 16 dígitos, chama a compra e responde `202` com `ticketId`, `code`, `status`.
- `GET /api/partner/tickets/:ticketId` responde com `ticketId`, `code`, `eventId`, `status`, `checkedIn`. Código de erro de inexistente é `ticket_not_found`.

A ordem é `401 unauthorized`, `422 invalid_request`, `404 event_not_available`, `409 sold_out` e `202`, conforme o caso. O gateway e o banco são os mesmos para os dois canais.
