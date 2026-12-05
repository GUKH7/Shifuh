# Shifuh Financeiro 1.0 — fundação demonstrativa

Base imutável: 8c54a90f7b220f4c86f572bf85a087a57b1f9b81 (PR #211, CI #47511881581 aprovado). Branch isolada feat/finance-v1-20261205; deploymentEnabled false no primeiro commit. Nenhuma alteração em produção, pedidos, checkout, integrações, migrations, PRs anteriores ou configuração de pagamentos.

## Escopo
- Rota administrativa fina /admin/finance e menu/busca rotulados Financeiro (demo), domínio src/features/finance.
- Livro demonstrativo em memória React, sem persistência, sem requisição ao banco, sem dados de clientes ou venda automática. Ao sair/recarregar os dados são perdidos; restauração explícita com confirmação. Período fictício dezembro de 2026.
- Contas de caixa, banco e plataforma; categorias separadas por receita/despesa; movimentos recebidos/pagos simulados com valor inteiro em centavos e identificador único. Saldos iniciais em 01/12/2026 não são receita. Saldo negativo permitido para evidenciar diferença de caixa.
- Validação de valores, datas, identidade, categoria e vínculo de conta; limite demonstrativo de 100 contas, 100 categorias, 10 mil movimentos e R$ 1 milhão por lançamento. Fluxo diário, categorias, saldos por conta, resultado de caixa e listagem paginada. Resultado não é lucro.
- Sem lançamentos reais, transferências, vencimentos, edição/estorno, liquidação, conciliação, exportação ou saldo bancário confirmado nesta etapa.
- Testes de domínio com fixtures sintéticas, sem dependências externas; TypeScript strict e seis testes unitários executados localmente (Node 22). Build, lint e E2E completos dependem do CI de validação.

## Próximas etapas
Persistência somente após aprovação separada: tabelas financeiras isoladas por restaurante, RLS baseada em restaurant_members/owner, RPCs transacionais idempotentes, centavos inteiros, auditoria e reversão; não modificar pedidos para obter saldo. Contas a pagar/receber e liquidações parciais, taxas e fechamento ficam em versões posteriores. Não equiparar pedido concluído a dinheiro recebido.
