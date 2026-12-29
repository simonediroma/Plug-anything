# Cobertura (execução r1)

Azure MCP: não usado nesta execução.

As verificações do catálogo são uma amostra das recomendações de cada pilar, não o framework. Nenhuma nota numérica é atribuída.

Pilares planejados: Segurança, Confiabilidade, Otimização de custos, Excelência operacional, Eficiência de desempenho

Pilares com resultados do coletor: Segurança, Confiabilidade, Otimização de custos, Excelência operacional, Eficiência de desempenho

| Pilar | Verificações no catálogo | Avaliadas com dados selados | Respondidas só pelo MCP | Respondidas por questionário | Precisam de questionário | Não verificadas | Não executadas | IDs WAF com verificação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Segurança | 18 | 17 | 0 | 0 | 1 | 0 | 0 | 6 de 12 |
| Confiabilidade | 9 | 8 | 0 | 0 | 1 | 0 | 0 | 4 de 10 |
| Otimização de custos | 19 | 17 | 0 | 0 | 1 | sem API: 1 | 0 | 6 de 14 |
| Excelência operacional | 8 | 5 | 0 | 0 | 2 | sem API: 1 | 0 | 4 de 11 |
| Eficiência de desempenho | 6 | 5 | 0 | 0 | 1 | 0 | 0 | 3 de 12 |

Um pilar sem achados significa nenhum achado no que foi avaliado, nada além disso.

## Itens não verificados

Nada foi coletado para estas verificações. A falta de resultado não é uma aprovação.

- SE-Q-001 ("Controles de identidade no Microsoft Entra ID"): aguarda o questionário
  - Pergunta: "A autenticação multifator é exigida de todos os administradores, e o acesso privilegiado tem prazo (por exemplo, PIM)?"
- RE-Q-001 ("Objetivos de recuperação estão definidos"): aguarda o questionário
  - Pergunta: "Os objetivos de tempo e ponto de recuperação estão definidos para cada carga de trabalho e aprovados pelo responsável?"
- CO-RSV-001 ("Reservas e planos de economia"): coletor sem acesso a dados de cobrança. Validar reservas e planos no Cost Management
- CO-Q-001 ("Orçamentos e alertas de gastos"): aguarda o questionário
  - Pergunta: "Existem orçamentos com alertas definidos para cada assinatura ou carga de trabalho, e quem recebe os alertas?"
- OE-DIAG-001 ("Configurações de diagnóstico em cada recurso"): coleta por recurso indisponível. Validar configurações de diagnóstico no Azure Monitor
- OE-MIG-001 ("Cargas de trabalho externas e cobertura de descoberta no Azure Migrate"): aguarda o questionário
  - Pergunta: "Cargas de trabalho locais ou externas no escopo de migração estão inventariadas no Azure Migrate (ou em um CMDB) com grupos de movimentação e mapeamento de dependências definidos?"
- OE-Q-001 ("Processo de incidentes e plantão"): aguarda o questionário
  - Pergunta: "Existe um processo de incidentes documentado, com escala de plantão, e quando foi exercitado pela última vez?"
- PE-Q-001 ("Metas de desempenho e testes de carga"): aguarda o questionário
  - Pergunta: "As metas de desempenho estão definidas para cada carga de trabalho, e um teste de carga foi executado contra elas?"
