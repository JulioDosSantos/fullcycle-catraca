# F05 · Contrato

Pré-requisitos: Docker em execução, contas da seed e portal local padrão. Criar um evento com cada organizador, ingressos pela vitrine e pela API, incluindo um cartão rápido e um lento.

| Item | Critério do PRD | Procedimento e esperado |
| --- | --- | --- |
| F05-C1 | F05-A, X25 | Na URL exclusiva, criar rascunho, editar, publicar e abrir formulário de check-in. Após cancelar, edição e publicação ficam indisponíveis. |
| F05-C2 | F05-A, X35 | Verificar as mensagens exatas para código ausente/estranho, pendente ou recusado, confirmado novo, repetido e evento cancelado. Check-in conserva a confirmação e conta uma só vez. |
| F05-C3 | F05-B, X25, X35 | Cancelar com um ingresso confirmado e um pendente. Receber estornado e cancelado em até 10 s, sem venda, edição ou republicação. Passados 45 s do pagamento lento, o cancelado mantém estado. |
| F05-C4 | F05-A, X35 | Comprar com preço antigo e novo pelos dois canais. Painel reflete confirmados, pendentes, check-ins, vagas, receita em centavos e estornados. Cancelamento zera vendas e vagas e conserva o total estornado. |
| F05-C5 | F05-C, X15 | B, participante e visitante não veem dados de A pela lista ou URL direta e não operam o evento. A ainda tem acesso. |
