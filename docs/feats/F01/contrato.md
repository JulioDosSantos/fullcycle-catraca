# Contrato de F01 — Identidade

Pré-requisitos: clone limpo, Docker com Compose e Node.js LTS para o gate. Suba a aplicação pelo comando no README. Use endereços e credenciais de demonstração do README.

| Item | Mapeamento no PRD | Procedimento e resultado esperado |
| --- | --- | --- |
| F01-C1 | F01-A | Abra `Criar conta` na vitrine, preencha nome, e-mail e senha e envie. A vitrine mostra o nome e o link `Meus ingressos`. Verifique que o cadastro cria um participante. |
| F01-C2 | F01-A | Use `Sair` e confirme que a navegação volta a oferecer `Entrar` e `Criar conta`. Entre com a conta criada e confirme que a sessão fornece a mesma identidade. Entre com um organizador da seed e confira a URL `/organizador`. |
| F01-C3 | F01-A | Use a seed duas vezes em banco vazio e confira exatamente três contas, duas com papel de organizador e uma de participante. Faça login com as três credenciais do README, inclusive após reiniciar a aplicação com o banco persistido. |

As verificações cross-feature X13 e X15 são exercitadas nos contratos de [F03](../F03/contrato.md) e [F05](../F05/contrato.md). F01 fornece identidade e papel para ambos.
