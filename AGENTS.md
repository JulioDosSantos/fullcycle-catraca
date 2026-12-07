# Catraca

Use Node.js 24 LTS, Git e Docker Compose. Em Windows o enunciado recomenda WSL.

- Subir: `node scripts/up.mjs`
- Derrubar: `node scripts/down.mjs`
- Gates: `node scripts/gates.mjs`

A API de parceiros é descrita no [README](README.md). Os dados são de demonstração.

- [PRD, requisitos e waves](docs/PRD.md)
- [Contratos e avaliações](docs/feats/)
- [Estado das features](docs/estado.json)

Passe parâmetros de usuário a consultas preparadas, filtre gestão por organizador e mantenha a reserva e o cancelamento nas transações correspondentes. Use somente o gateway simulado. Valide a feature pelo contrato e registre cada avaliação em relatório novo.
