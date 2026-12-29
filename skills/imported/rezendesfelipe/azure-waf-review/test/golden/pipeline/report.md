# Revisão Well-Architected

> **Este relatório não foi revisado por uma pessoa. Foi gerado sem a aprovação de um revisor.**

Cliente Exemplo

Autor Exemplo · 2026-11-25 · v1.0

## Resumo executivo

Revisão técnica com 50 achados.

| Pilar | Verificações | Avaliadas (dados selados) | Questionário | Aguardando | Não verificadas (motivos) | IDs WAF com verificação |
| --- | --- | --- | --- | --- | --- | --- |
| Segurança | 18 | 17 | 0 | 1 | 0 | 6 de 12 |
| Confiabilidade | 9 | 8 | 0 | 1 | 0 | 4 de 10 |
| Otimização de custos | 19 | 17 | 0 | 1 | sem API: 1 | 6 de 14 |
| Excelência operacional | 8 | 5 | 0 | 2 | sem API: 1 | 4 de 11 |
| Eficiência de desempenho | 6 | 5 | 0 | 1 | 0 | 3 de 12 |

# Avaliação em resumo

Esta avaliação de Cliente Exemplo registra 50 achado(s): 0 Crítico(s), 0 Alto(s), 0 Médio(s), 50 Baixo(s) e 0 Informativo(s). 0 afirmação(ões) não pôde(puderam) ser verificada(s) e aparece(m) separadamente. 0 achado(s) são ganhos rápidos.

# Principais achados

Estão listados aqui os 10 achados mais bem classificados de 50. Todos os achados, com a evidência citada, estão no Anexo A.

| ID | Achado | Severidade | Confiança | Esforço |
|---|---|---|---|---|
| F-001 | Contas de armazenamento permitem acesso público a blobs | Baixa | Verificado | M |
| F-002 | Contas de armazenamento aceitam TLS antigo ou HTTP sem criptografia | Baixa | Verificado | M |
| F-003 | Grupo de segurança de rede permite portas de gerenciamento a partir da Internet | Baixa | Verificado | M |
| F-004 | Cofres de chaves sem proteção contra eliminação definitiva | Baixa | Verificado | M |
| F-005 | Papel Owner atribuído a um usuário no escopo da assinatura | Baixa | Verificado | M |
| F-006 | Papel Contributor ou User Access Administrator atribuído a um usuário na assinatura ou grupo de recursos | Baixa | Verificado | M |
| F-007 | Papel privilegiado atribuído a um ServicePrincipal no escopo da assinatura | Baixa | Verificado | M |
| F-008 | Definições de papel RBAC personalizado com ações curinga (\*) | Baixa | Verificado | M |
| F-009 | Permissões RBAC do Azure atribuídas a grupos (Group) | Baixa | Verificado | M |
| F-010 | Contas de usuário inativas com atribuições RBAC do Azure (Microsoft Graph) | Baixa | Verificado | M |

# Matriz de severidade e esforço

IDs dos achados por severidade (linhas) e esforço estimado (colunas). O esforço é uma estimativa de ordem de grandeza do trabalho da equipe do cliente, em pessoa-dias.

| Severidade / Esforço | S (1-2) | M (3-10) | L (11-30) | XL (\>30) |
|---|---|---|---|---|
| Crítica | - | - | - | - |
| Alta | - | - | - | - |
| Média | - | - | - | - |
| Baixa | - | F-001, F-002, F-003, F-004, F-005, F-006, F-007, F-008, F-009, F-010, F-011, F-012, F-013, F-014, F-015, F-016, F-017, F-018, F-019, F-020, F-021, F-022, F-023, F-024, F-025, F-026, F-027, F-028, F-029, F-030, F-031, F-032, F-033, F-034, F-035, F-036, F-037, F-038, F-039, F-040, F-041, F-042, F-043, F-044, F-045, F-046, F-047, F-048, F-049, F-050 | - | - |

## Ganhos rápidos

Nenhum achado é, ao mesmo tempo, Alto ou Crítico e de esforço pequeno ou médio.

# Roteiro: 30, 60 e 90 dias

## Onda 1: dias 0-30

Nenhuma ação nesta onda.

## Onda 2: dias 31-60

Nenhuma ação nesta onda.

## Onda 3: dias 61-90

Nenhuma ação nesta onda.

# Decisões necessárias do cliente

- Responder ao item Q-SE-Q-001 (SE-Q-001): A autenticação multifator é exigida de todos os administradores, e o acesso privilegiado tem prazo (por exemplo, PIM)?
- Responder ao item Q-RE-Q-001 (RE-Q-001): Os objetivos de tempo e ponto de recuperação estão definidos para cada carga de trabalho e aprovados pelo responsável?
- Responder ao item Q-CO-Q-001 (CO-Q-001): Existem orçamentos com alertas definidos para cada assinatura ou carga de trabalho, e quem recebe os alertas?
- Responder ao item Q-OE-MIG-001 (OE-MIG-001): Cargas de trabalho locais ou externas no escopo de migração estão inventariadas no Azure Migrate (ou em um CMDB) com grupos de movimentação e mapeamento de dependências definidos?
- Responder ao item Q-OE-Q-001 (OE-Q-001): Existe um processo de incidentes documentado, com escala de plantão, e quando foi exercitado pela última vez?
- Responder ao item Q-PE-Q-001 (PE-Q-001): As metas de desempenho estão definidas para cada carga de trabalho, e um teste de carga foi executado contra elas?

# O que não pôde ser verificado

Todo achado tem evidência; nada ficou sem verificação.

# Escopo e limites

**Dentro do escopo**

- \*.jsonl
- Revisão Well-Architected dos cinco pilares (Confiabilidade, Segurança, Otimização de custos, Excelência operacional e Eficiência de desempenho) sobre o que o coletor de somente leitura consegue ler: configuração por Azure Resource Graph e leituras REST fixas.
- Respostas de questionário dadas pela pessoa que conhece a prática, registradas como declaração com o papel de quem respondeu.

**Fora do escopo**

- Nenhuma alteração no tenant: a revisão é somente leitura, não faz remediação, atribuição de papéis nem login.
- Microsoft Entra ID (usuários, grupos, Conditional Access, PIM, MFA): não verificado na v1.
- Dados de aplicação e conteúdo de plano de dados (valores de segredos, blobs, linhas de banco, logs com conteúdo de usuário): nunca lidos.
- Custos em dinheiro (Cost Management), reservas e planos de economia: não verificado na v1.
- O que o catálogo não cobre fica como não verificado, com o motivo; o relatório não dá nota numérica e não diz que algo está conforme.
- Não verificado: SE-Q-001 (Controles de identidade no Microsoft Entra ID): aguarda o questionário
- Não verificado: RE-Q-001 (Objetivos de recuperação estão definidos): aguarda o questionário
- Não verificado: CO-RSV-001 (Reservas e planos de economia): coletor sem acesso a dados de cobrança. Validar reservas e planos no Cost Management
- Não verificado: CO-Q-001 (Orçamentos e alertas de gastos): aguarda o questionário
- Não verificado: OE-DIAG-001 (Configurações de diagnóstico em cada recurso): coleta por recurso indisponível. Validar configurações de diagnóstico no Azure Monitor
- Não verificado: OE-MIG-001 (Cargas de trabalho externas e cobertura de descoberta no Azure Migrate): aguarda o questionário
- Não verificado: OE-Q-001 (Processo de incidentes e plantão): aguarda o questionário
- Não verificado: PE-Q-001 (Metas de desempenho e testes de carga): aguarda o questionário

**Perguntas que esta avaliação responde**

- Quais configurações do tenant se desviam das recomendações do Well-Architected que o catálogo consegue verificar?
- O que ficou sem verificação, e por quê?

**Premissas**

- As verificações do catálogo são uma amostra das recomendações de cada pilar, não o framework inteiro.
- Os dados vêm de um coletor de somente leitura, com uma identidade dedicada (Reader e Security Reader), e passam pelo provedor do modelo mesmo com o coletor; a verificação da política da empresa sobre isso é de quem consente.
- Um achado selado prova que uma linha existia em um arquivo produzido pelo coletor naquele momento; um Crítico só sai no relatório depois de o usuário confirmar a consulta com reverify.

Um script conferiu que cada trecho citado existe onde o relatório diz que existe. Ele não conferiu se o trecho sustenta a afirmação; esse julgamento é do leitor, e por isso os achados Críticos e Altos mostram as citações.

## Fontes

- Azure Well-Architected Framework (checklists de 2025-10-30 a 2026-06-26 (uma data por pilar, em catalog/waf-ids.json)) — https://learn.microsoft.com/azure/well-architected/

## Anexos

- [Registro de achados](annex-findings.md)
- [Índice de evidências e registro de verificação](annex-evidence.md)
- [Mapeamento de frameworks](annex-frameworks.md)
- [Método e limites](annex-method.md)
