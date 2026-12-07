# Catraca

MVP de venda de ingressos para eventos locais, com vitrine pública, área do participante, gestão do organizador e API de parceiros.

## Como rodar

Use Node.js 24 LTS, Git e Docker com Compose. No Windows, o fluxo recomendado pelo enunciado usa WSL integrado ao Docker Desktop.

```sh
node scripts/up.mjs
node scripts/down.mjs
node scripts/gates.mjs
```

A subida constrói a imagem, inicia o serviço, aplica a estrutura do banco, carrega a seed e espera o health check. A descida encerra os contêineres e mantém o volume local. Subir novamente preserva os registros.

## Endereços

- Produto e API de parceiros: `http://127.0.0.1:3011`.
- Vitrine em `/`, área do organizador em `/organizador` e ingressos do participante em `/meus-ingressos`.
- API: `GET /api/partner/events`, `POST /api/partner/events/{eventId}/purchases` e `GET /api/partner/tickets/{ticketId}`.
- `CATRACA_HOST_PORT` troca a porta publicada quando necessário. O gateway padrão é sempre simulado.

## Credenciais locais de demonstração

| Papel | E-mail | Senha |
| --- | --- | --- |
| Organizador A | `organizador.a@catraca.test` | `CatracaDemo-A1` |
| Organizador B | `organizador.b@catraca.test` | `CatracaDemo-B1` |
| Participante | `participante@catraca.test` | `CatracaDemo-P1` |

Use `X-Api-Key: catraca-demo-partner-2026` na API. Essa chave é exclusiva do ambiente local de demonstração. Nenhuma credencial de pagamento é necessária.

## Mapa dos artefatos

- [PRD e waves](docs/PRD.md)
- [F01 · Identidade](docs/feats/F01)
- [F02 · Catálogo](docs/feats/F02)
- [F03 · Compra e pagamento](docs/feats/F03)
- [F04 · Parceiros](docs/feats/F04)
- [F05 · Operação do evento](docs/feats/F05)
- [Estado das features e última avaliação de cada uma](docs/estado.json)
- [Roteiros e evidências da avaliação](docs/evidencias/)
- [Instruções para agentes](AGENTS.md)

### PRs da wave paralela

| Feature | PR integrado | Primeiro commit | Último commit |
| --- | --- | --- | --- |
| F01 · Identidade | [PR #1](https://github.com/JulioDosSantos/fullcycle-catraca/pull/1) | `96da582`, 11:54:08 | `03c898e`, 11:59:34 |
| F02 · Catálogo | [PR #2](https://github.com/JulioDosSantos/fullcycle-catraca/pull/2) | `c08f537`, 11:55:49 | `ea42690`, 11:58:34 |

Os horários acima são de 07/12/2026, em Brasília. As duas features foram desenvolvidas simultaneamente em worktrees separadas e integradas à `main` por PR.

## Decisões

- Node.js 24 serve o HTML e a API com SQLite persistido em volume. Um processo atende as requisições e processa as respostas de pagamento. O Docker torna o ambiente reproduzível sem instalação de bibliotecas externas.
- Uma transação SQLite `BEGIN IMMEDIATE` reserva o direito de escrita antes de ler a ocupação e gravar o ingresso. Compras de ambos os canais e mudanças de lotação passam pelo mesmo banco. A mesma confirmação de compra preserva o preço do ingresso.
- O simulador persiste o horário em que o resultado fica disponível e se foi aprovado. O navegador recebe o ingresso pendente antes do processamento. O worker aplica somente resultados vencidos e pendentes, inclusive depois de uma reinicialização. Números de cartão não são armazenados.
- O check-in não muda o status do ingresso. O cancelamento altera o evento e seus ingressos na mesma transação. O painel calcula receita com os valores registrados nos ingressos confirmados.
- A implementação foi dividida por dependências. Um agente em contexto separado avaliou os contratos por efeito observável. Os relatórios em cada pasta de feature identificam a versão e as evidências.
