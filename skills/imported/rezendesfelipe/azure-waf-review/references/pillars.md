# Pillars

The five pillars, the ids of their checklists with our own short labels (the Microsoft text is not copied; the pages were read on the dates in `catalog/waf-ids.json`), what the catalog covers and a rubric for impact and likelihood. The rubric is this skill's convention, an input to your judgment, not a result of research. Severity itself is computed by `assess.mjs classify`.

Re-reading on 2026-11-29: the Performance Efficiency checklist was fetched again by the implementer and each label below agrees with its recommendation. The labels of the other four were re-read on 2026-11-25.

## Security (SE)

Checklist: https://learn.microsoft.com/azure/well-architected/security/checklist (page date 2026-06-26).

| Id | Our label | Checks that map to it (primary) |
|---|---|---|
| SE:01 | Security baseline | SE-DEF-002, SE-GOV-001 |
| SE:02 | Secure development lifecycle | none |
| SE:03 | Data classification and labels | none |
| SE:04 | Segmentation and perimeters | none |
| SE:05 | Identity and access management | SE-IAM-001, SE-Q-001 |
| SE:06 | Network isolation and filtering | SE-STG-001, SE-NET-001, SE-NET-002 |
| SE:07 | Encryption | SE-STG-002 |
| SE:08 | Hardening of components | none |
| SE:09 | Protecting application secrets | SE-KV-001 |
| SE:10 | Security monitoring | SE-DEF-001 |
| SE:11 | Security testing | none |
| SE:12 | Incident response | none |

Rubric: Impact grows with what an attacker reaches (data stores, identities, the network edge); likelihood grows with exposure to the Internet and with how easy the misconfiguration is to find. A public setting on a store is not proof that data is public: say what the check does not prove.

## Reliability (RE)

Checklist: https://learn.microsoft.com/azure/well-architected/reliability/checklist (page date 2026-05-29).

| Id | Our label | Checks that map to it (primary) |
|---|---|---|
| RE:01 | Simplicity and efficiency of design | none |
| RE:02 | Identifying and rating flows | none |
| RE:03 | Failure mode analysis | none |
| RE:04 | Reliability and recovery targets | RE-Q-001 |
| RE:05 | Redundancy | RE-VM-001 |
| RE:06 | Scaling strategy | none |
| RE:07 | Self-preservation and self-healing | none |
| RE:08 | Resiliency testing | none |
| RE:09 | Disaster recovery plans | none |
| RE:10 | System health measurement | RE-HLT-001 |

Rubric: Impact grows with the number of workloads that lose service or data at once and with the absence of recovery; likelihood is about zone, backup and health signals that already exist. Recovery targets and tests are practices: ask, do not infer.

## Cost Optimization (CO)

Checklist: https://learn.microsoft.com/azure/well-architected/cost-optimization/checklist (page date 2025-10-30).

| Id | Our label | Checks that map to it (primary) |
|---|---|---|
| CO:01 | Culture of financial responsibility | none |
| CO:02 | Cost model | none |
| CO:03 | Collecting and reviewing cost data | CO-Q-001 |
| CO:04 | Spending guardrails | none |
| CO:05 | Best rates from providers | CO-RSV-001 |
| CO:06 | Aligning usage to billing increments | none |
| CO:07 | Component costs | CO-ORP-001, CO-ORP-002 |
| CO:08 | Environment costs | none |
| CO:09 | Flow costs | none |
| CO:10 | Data costs | none |
| CO:11 | Code costs | none |
| CO:12 | Scaling costs | none |
| CO:13 | Personnel time | none |
| CO:14 | Consolidating resources and responsibility | none |

Rubric: Impact is about waste that repeats every month; no amount in money is given in v1 (Cost Management is not read). Orphaned resources are signals to review, not proof that nobody uses them.

## Operational Excellence (OE)

Checklist: https://learn.microsoft.com/azure/well-architected/operational-excellence/checklist (page date 2026-06-11).

| Id | Our label | Checks that map to it (primary) |
|---|---|---|
| OE:01 | Standard practices and team culture | none |
| OE:02 | Standardized operations tasks | none |
| OE:03 | Formalized development process | none |
| OE:04 | Development and quality assurance practices | none |
| OE:05 | Infrastructure as code | none |
| OE:06 | Workload supply chain and pipelines | none |
| OE:07 | Monitoring stack | none |
| OE:08 | Incident management process | OE-Q-001 |
| OE:09 | Testing practices for quality | none |
| OE:10 | Reliable, secure automation | none |
| OE:11 | Safe deployment practices | none |

Rubric: Impact is about the team being blind or unable to act (no diagnostics, no locks, no process); most items are practices, so the questionnaire carries the pillar. Policy assignments are a proxy, labeled as one.

## Performance Efficiency (PE)

Checklist: https://learn.microsoft.com/azure/well-architected/performance-efficiency/checklist (page date 2026-05-06).

| Id | Our label | Checks that map to it (primary) |
|---|---|---|
| PE:01 | Performance targets | PE-Q-001 |
| PE:02 | Capacity planning | none |
| PE:03 | Service and SKU selection | none |
| PE:04 | Collecting performance data | none |
| PE:05 | Scaling and partitioning | PE-ASP-001 |
| PE:06 | Performance testing | none |
| PE:07 | Code and infrastructure optimization | none |
| PE:08 | Data performance | none |
| PE:09 | Critical flows | none |
| PE:10 | Operational tasks and performance | none |
| PE:11 | Live-issue response | none |
| PE:12 | Continuous performance optimization | none |

Rubric: Impact is about the workload not reaching targets or not scaling; the data available is Advisor and plan settings, not measurements. Targets and load tests are practices: ask, do not infer.

## Practice-only recommendations

Recommendations that no API can verify (recovery targets, restore tests, incident process, performance targets and load tests, security of the development lifecycle) appear as questionnaire items or as not verified with the reason `no-api`, never as a finding or a pass.
