# Experiência do consumidor 2.1 — Entrega 1

- Tema JSONB existente: novos campos opcionais; valores antigos e chaves desconhecidas são preservados.
- Banner desativado não renderiza capa e mantém imagens e vínculos salvos. Tamanhos explícitos e ação de categoria opcional.
- Catálogo sem fotos usa texto e ação de adicionar, sem reservar coluna; erro de imagem também recolhe a área.
- Navegação mobile e divulgação comercial usam os fluxos existentes; ocultar divulgação não altera elegibilidade, saldo, cupons, prêmios ou roleta.
- Painel de configurações usa prévia local de aparência, sem publicar automaticamente. Produtos reais ativos quando disponíveis; exemplo identificado caso catálogo vazio.
- Sem alterações de schema, APIs comerciais, worker iFood, integrações, release workflow ou dependências.
- Testes: normalização de tema, contraste, regressão mobile no fixture local já existente; CI automático deve validar os três gates.
- Próxima entrega: redesign integral do seletor, sacola, carteira de benefícios e Minha Conta, com recompra validada.
