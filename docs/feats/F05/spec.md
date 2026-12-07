# F05 · Operação do evento

A gestão exige sessão de organizador. Toda leitura e movimento vincula o evento ao id dessa sessão. A URL própria mostra nome, controles de edição/publicação/cancelamento, check-in e métricas. F02 aplica as regras de edição e publicação.

O check-in consulta o ingresso no evento e aplica na ordem inválido, evento cancelado, não confirmado, já utilizado e entrada liberada. Registra `checked_in` sem mudar o status do ingresso.

A transação de cancelamento troca o estado de publicado para cancelado, muda pendentes para cancelados e confirmados para estornados. O resultado tardio só altera ingressos pendentes de evento publicado. No cancelado, a gestão mantém painel e informação do cancelamento.

A receita soma o preço guardado em cada ingresso confirmado dos dois canais. O painel deriva as demais métricas dos estados e flags, com zero vagas para evento cancelado.
