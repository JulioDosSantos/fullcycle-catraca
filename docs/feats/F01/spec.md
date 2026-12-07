# F01 — Identidade

## Escopo

Cadastro de participante, login, logout e contas de demonstração. O cadastro público recebe nome, e-mail e senha e sempre cria um participante. A seed é o caminho de criação das duas contas de organizador.

## Implementação

- As tabelas `users` e `sessions` da fundação mantêm identidades e sessões. E-mails de conta são únicos, normalizados e comparados sem diferença entre maiúsculas e minúsculas.
- Senhas são persistidas como derivação `scrypt` com salt aleatório. A sessão usa um token opaco aleatório no cookie `catraca_session`, com `HttpOnly`, `SameSite=Lax` e validade limitada. O banco guarda o hash do token, e o logout exclui a sessão.
- `createAuth(db)` expõe `seed()`, `authenticate(req)` e `registerRoutes(router)`. `authenticate` devolve `{id, name, email, role}` ou ausência de sessão.
- `GET /entrar` e `GET /cadastro` renderizam formulários. `POST /cadastro` cria e autentica o participante. `POST /entrar` autentica e encaminha organizadores a `/organizador` e participantes a `/`. `POST /sair` encerra a sessão e volta a `/`.
- A seed insere duas contas de organizador e uma de participante com e-mails fixos, preservando contas existentes em subidas repetidas. As credenciais de demonstração ficam no README. O navegador usa as mesmas rotas nos testes e no produto.

## Handoffs

- **X13 → F03** usa `id` e `role` autenticados para criar e listar ingressos do próprio participante. A regra de propriedade dos ingressos fica em F03.
- **X15 → F05** usa `id` e `role` autenticados para autorizar gestão. F05 confere a propriedade do evento em cada acesso, inclusive por URL direta.
