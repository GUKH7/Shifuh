# Inteligência de Gestão 1.0 — primeira entrega

- Indicadores administrativos de leitura: vendas concluídas por data de criação, pedidos em andamento, cancelamentos entre encerrados, ticket médio, relatório por canal.
- Pedidos de teste excluídos. Origem não identificada permanece em Outros; retirada não é canal de aquisição.
- Valores não equivalem a recebimentos, lucro ou conciliação financeira. A consulta existente tem limite de registros; aviso a partir de 1000. A central comercial usa páginas de 500 registros, até 15000 pedidos em 60 dias, e suprime recomendações se a consulta falhar, atingir o limite ou apresentar duplicidade. Paginação/agrupamento servidor, timezone uniforme e conciliação ficam para evolução seguinte.
- Recomendações orientativas: queda de vendas/ticket e taxa de cancelamentos, comparando duas janelas móveis de 30 dias, com limiares mínimos. Nenhuma campanha automática. Testes sintéticos sem dados reais.
- Sem alterações na operação de pedidos, vitrine, integrações, banco, workflows, ou PRs de iFood. Deploy automático bloqueado nesta branch.
