# Plano · F03

1. Conferir o contrato de sessão e papéis da F01 e a projeção de evento, lotação e preço da F02 após a wave 1.
2. Implementar a reserva transacional, o código único e a leitura de ingressos por ID. Validar uma rejeição antes da gravação e uma rodada concorrente antes de ligar o gateway.
3. Ligar o simulador com vencimentos persistidos e uma transição guardada de pendente para confirmado ou recusado. Conferir atraso padrão e resposta tardia após cancelamento.
4. Integrar compra e histórico da vitrine à sessão. Mapear os erros do domínio e manter a API de parceiros e a operação dependentes da mesma tabela de ingressos.
5. Rodar os testes automatizados e entregar o commit para um agente que não implementou a feature verificar a [lista de aceite](contrato.md).
