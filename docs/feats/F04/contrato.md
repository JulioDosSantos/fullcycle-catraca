# F04 · Contrato

Pré-requisitos: subir na configuração padrão, usar a chave de demonstração e publicar um evento pelas operações de organizador. Rodar `node scripts/gates.mjs` para checagens automatizadas e o roteiro público para os fluxos completos.

| Item | Critério do PRD | Procedimento e esperado |
| --- | --- | --- |
| F04-C1 | F04-A | Nas três rotas, omitir a chave e usar uma inválida. Cada chamada devolve 401 e apenas `error: unauthorized`. |
| F04-C2 | F04-A, X24 | Conferir as chaves exatas da listagem, preço em centavos, vagas, rascunho oculto, aparição ao publicar e remoção após cancelar. |
| F04-C3 | F04-A, X34 | Corpo inválido falha com 422 antes da busca. Com corpo válido, ausente/rascunho/cancelado retornam 404. Evento cheio retorna 409. Compra válida retorna somente id, código e pending com 202. Compras dos dois canais competem pela mesma vaga. |
| F04-C4 | F04-A, X34 | Consultar tickets dos dois canais. Conferir campos exatos e booleano `checkedIn` antes e depois de um check-in. Obter 404 `ticket_not_found` para id inexistente. |
