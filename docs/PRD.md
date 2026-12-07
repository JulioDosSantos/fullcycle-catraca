# PRD do Catraca

A Catraca oferece ingressos de eventos pequenos. Visitantes descobrem eventos publicados, participantes compram um ingresso por vez, organizadores operam somente os próprios eventos e parceiros vendem pela API.

## Features e waves

| ID | Feature | Provê | Consome | Wave |
| --- | --- | --- | --- | --- |
| F01 | Identidade | Conta, sessão e papéis de participante e organizador, com seed | Fundação | 1 |
| F02 | Catálogo | Evento, ciclo editorial, disponibilidade, propriedade e vitrine | Fundação | 1 |
| F03 | Compra e pagamento | Reserva atômica, ingresso, histórico, resultado assíncrono e preço congelado | F01, F02 | 2 |
| F04 | Parceiros | Listagem, compra e consulta pelo contrato HTTP fixo | F02, F03 | 3 |
| F05 | Operação do evento | Gestão do organizador, check-in, cancelamento e métricas | F01, F02, F03 | 3 |

```mermaid
graph LR
  F01 --> F03
  F02 --> F03
  F02 --> F04
  F03 --> F04
  F01 --> F05
  F02 --> F05
  F03 --> F05
```

## Aceite

- **F01-A** · Cadastro cria participante, login abre sessão e logout a encerra. Seed cria dois organizadores e um participante sem duplicar. R13.
- **F02-A** · Campos obrigatórios e datas futuras na criação e edição. R01.
- **F02-B** · Rascunho fica oculto e publicação aparece. Preço e lotação consistentes após edição. R02, R03, R05.
- **F03-A** · Compra nasce pendente, ocupa vaga e devolve código único. Status e código aparecem em Meus ingressos. R05, R06, R09.
- **F03-B** · Recusa libera vaga e confirmação conserva ocupação. Dois lotes de 30 solicitações recebem 5 aceites para lotação 5. R07, R08.
- **F04-A** · Três rotas com chave, campos, status e precedência do contrato. R02, R05–R09.
- **F05-A** · URL própria com edição, publicação e métricas. Check-in segue as cinco mensagens e a ordem. R04, R10, R12.
- **F05-B** · Cancelamento irreversível estorna confirmados, cancela pendentes e impede alteração por resposta tardia. R11.
- **F05-C** · Só o organizador proprietário vê e opera o evento, inclusive no endereço direto. R13.

## Integrações

| ID | Dependência | Aceite observável |
| --- | --- | --- |
| X13 | F01 → F03 | Sessão de participante compra e vê apenas os próprios ingressos. |
| X23 | F02 → F03 | Somente publicado vende, preço da compra fica congelado e a lotação conta pendentes e confirmados. |
| X24 | F02 → F04 | Publicação e cancelamento aparecem imediatamente na listagem parceira com as vagas corretas. |
| X34 | F03 → F04 | Compras de ambos canais disputam a mesma lotação e ingressos dos dois canais podem ser consultados conforme contrato. |
| X15 | F01 → F05 | Organizador B, participante e visitante ficam impedidos de consultar ou operar a URL de A. |
| X25 | F02 → F05 | A área de gestão publica e edita seu evento e bloqueia edição/republicação depois do cancelamento. |
| X35 | F03 → F05 | Métricas consideram os dois canais e seus preços históricos. Check-in e cancelamento respeitam as transições de compra. |

## Fora de escopo

Deploy, gateway real, notificações, cadastro de organizador, aplicativo mobile, escolha de assentos, compras de múltiplos ingressos e transferência ou cancelamento por participante. A leitura do estado usa recarregamento.
