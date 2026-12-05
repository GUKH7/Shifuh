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

## Ciclo 1 — planejamento financeiro mensal

Demonstração em memória de dezembro de 2026 a fevereiro de 2027. Aba Planejamento como entrada padrão, Caixa e cadastros preservados. Regras fixas, variáveis e eventuais; recorrência mensal por identificador determinístico regra+mês, vencimento limitado ao último dia do mês, sem cron. Valor de orçamento permanece imutável ao definir o valor mensal. Contas variáveis aguardam confirmação, fixas/eventuais e recebíveis possuem valor inicialmente definido. Pagamento/recebimento integral gera exatamente um movimento no livro existente, após validação, sem modificar a competência; não lançar a mesma conta manualmente no caixa. Sem liquidação parcial, reversão, edição de recorrências ou persistência nesta entrega. Datas de caixa ampliadas para os três meses fictícios.

Projeção linear por dias de funcionamento declarados, vendas informadas manualmente (incluem recebíveis de vendas; não somar repasses ao faturamento). Despesas projetadas = valores definidos + estimativas ainda não confirmadas. Caixa avulso não alimenta orçamento automaticamente; cadastrar todas as despesas na competência para completar o planejamento. Margem gerencial projetada, não lucro contábil. Ponto de equilíbrio e meta supõem despesas variáveis proporcionais às vendas, fixas/eventuais constantes; sem base de receita ou contribuição positiva não calcular. Não há integração com vendas reais ou previsão histórica nesta etapa. Testes puros com dados fictícios, sem dependências externas; cinco novos casos e TypeScript strict aprovados localmente para planning.ts. CI completo pendente.

## Ciclo 2 — homologação exclusivamente local

Liquidações parciais vinculadas a contas, estorno compensatório de cada movimento (não apagar nem trocar natureza), saldo pendente e repasse líquido. Pedido fictício informado manualmente gera recebível líquido e despesa de taxa retida marcada como liquidada sem caixa adicional; faturamento bruto total deve ser informado uma vez. Fechamento gerencial exige confirmação explícita e despesas definidas, dias completos e receita >= pedidos vinculados; congela resultado por competência, permite liquidações posteriores. Não representa contabilidade nem fechamento bancário; sem reversão de venda, alteração de pedido real ou automação de repasse. Valores em memória por padrão.

Persistência experimental: snapshots JSON versionados append-only com chave por restaurante/revisão e RLS owner; não é esquema financeiro normalizado nem validação financeira server-side completa. SQL fora de supabase/migrations, aplicado exclusivamente pelo script com flag FINANCE_LOCAL_E2E=1 e loopback fixo, após seed descartável no CI. Frontend exige NEXT_PUBLIC_FINANCE_LOCAL_DEMO=1, hostname local, API local e sessão owner; salvar/carregar explícitos, conflito de revisão falha fechado. Não executar contra ambiente hospedado. Revisões preservam simulações, não registros financeiros reais. Antes de produção, autorização separada, normalização, validação transacional de domínio e auditoria de RLS necessárias.

Testes unitários do novo motor executados localmente com Node 22 e TypeScript strict; teste SQL de proprietário, não membro, anon, escrita cruzada, revisão obsoleta e bloqueio de alteração/exclusão preparado para CI local. Nesta sessão não há Docker, CLI Supabase ou psql; execução SQL ainda não confirmada.

A homologação local também exercita a API autenticada com a fixture E2E (gravação, recarga, conflito, acesso cruzado e anonimato), sem usar chave privilegiada no script financeiro. Um teste adicional de integração do motor com o livro/planejamento original será executado pelo CI. O teste SQL roda em transação revertida; a revisão da API permanece apenas na instância descartável do CI.
