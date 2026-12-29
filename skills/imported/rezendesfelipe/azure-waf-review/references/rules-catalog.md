# Azure Well-Architected Rules Catalog

Complete reference of all **60 checks** in `azure-waf-review`, grouped by pillar/category, showing how each rule is applied and what result is expected.

## Expected result states

- `fail`: one or more findings/recommendations matched and were sealed as JSONL evidence lines.
- `pass`: at least 1 target was evaluated (`evaluated > 0`), 0 violations were found, and `scopeComplete` is true.
- `not-applicable`: 0 matching targets exist in the evaluated scope (`evaluated == 0`).
- `needs-questionnaire`: practice-only check (`chain: ["questionnaire"]`) awaiting an answer from the user/team.
- `answered`: questionnaire check answered by the user/team, capped at `reported` (Medium).
- `not-verified`: check could not run or complete (`no-permission`, `scope-incomplete`, `timeout`, `truncated`, `budget-exhausted`, `no-api`). Never treated as `pass`.

## Security (SE) (18 rules)

### `SE-STG-001` — Storage accounts allow public blob access

- **WAF Controls:** SE:06
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The account-level setting that allows anonymous reads of blobs is on or absent.
- **Does not prove (limits):** That any container is actually public, or that data is sensitive. An account where the setting is absent (null) is flagged because older accounts allowed anonymous reads when it was absent; whether a given account behaves that way is not read.

### `SE-STG-002` — Storage accounts accept old TLS or plain HTTP

- **WAF Controls:** SE:07, SE:06
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The minimum TLS version is below 1.2 or secure transfer is off.
- **Does not prove (limits):** That clients actually use the old protocol, or that data at rest is unencrypted.

### `SE-NET-001` — Network security group allows management ports from the Internet

- **WAF Controls:** SE:06
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** A rule of a network security group allows inbound traffic from *, Internet or 0.0.0.0/0 to port 22, 3389 or *.
- **Does not prove (limits):** Effective reachability after route tables, Azure Firewall or network virtual appliances; rule priority and a deny rule that comes first are not evaluated; rules written with several prefixes or several port ranges (the plural properties) are not inspected. Rows are rules while the evaluated count is network security groups, so the two numbers have different units.

### `SE-NET-002` — SQL servers allow public network access

- **WAF Controls:** SE:06
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The public network access setting of the SQL server is Enabled.
- **Does not prove (limits):** Which firewall rules exist, or whether the server is reachable from the Internet in practice.

### `SE-KV-001` — Key Vaults without purge protection

- **WAF Controls:** SE:09
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** Purge protection of the vault is not enabled.
- **Does not prove (limits):** Anything about the secrets, keys or access policies; their values are never read.

### `SE-IAM-001` — Owner role held by a user at subscription scope

- **WAF Controls:** SE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `authorizationresources` | Requires: Reader
- **Expected result (proves):** A role assignment of Owner at subscription scope has a principal of type User.
- **Does not prove (limits):** Who the principal is (that needs Microsoft Graph), whether the assignment is eligible or active in PIM, or assignments at other scopes.

### `SE-IAM-002` — Contributor or User Access Administrator role held by a user at subscription or resource group scope

- **WAF Controls:** SE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `authorizationresources` | Requires: Reader
- **Expected result (proves):** A role assignment of Contributor or User Access Administrator at subscription or resource group scope has a principal of type User.
- **Does not prove (limits):** Who the principal is (that needs Microsoft Graph), whether the assignment is eligible or active in PIM, or assignments via groups.

### `SE-IAM-003` — Privileged role held by a service principal at subscription scope

- **WAF Controls:** SE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `authorizationresources` | Requires: Reader
- **Expected result (proves):** A role assignment of Owner, Contributor, or User Access Administrator at subscription scope has a principal of type ServicePrincipal.
- **Does not prove (limits):** Whether the service principal is a deployment pipeline that legitimately needs subscription scope, or how its credentials are managed.

### `SE-IAM-004` — Custom RBAC role definitions granting wildcard actions

- **WAF Controls:** SE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `authorizationresources` | Requires: Reader
- **Expected result (proves):** A custom RBAC role definition contains a wildcard (*) entry in its permissions block.
- **Does not prove (limits):** Whether notActions restricts the effective permissions, what assignableScopes are set, or whether any principal is assigned the role.

### `SE-IAM-005` — Azure RBAC permissions assigned to Group principals

- **WAF Controls:** SE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `authorizationresources` | Requires: Reader
- **Expected result (proves):** An Azure RBAC role assignment is held by a Group principal.
- **Does not prove (limits):** Who the group members are (that needs Microsoft Graph), whether the assignment is eligible or active in PIM, or whether the role is excessive for its workload.

### `SE-IAM-006` — Inactive user accounts holding Azure RBAC assignments (Microsoft Graph)

- **WAF Controls:** SE:05
- **How it is applied:** Microsoft Graph read-only (`graph-read`, optional; degrades to `not-verified:no-permission` without Entra read) — checks users from `authorizationresources` with inactivity >= 90d and `memberOf/$count` | Requires: Reader, Entra User.Read.All, Entra AuditLog.Read.All
- **Expected result (proves):** Microsoft Graph reports no recorded sign-in within 90 days for a user principal holding an Azure RBAC assignment, together with their group membership count.
- **Does not prove (limits):** Whether the account is disabled, whether non-interactive sign-ins occurred, or when the identity lacks Entra AuditLog.Read.All / User.Read.All (reported as not-verified: no-permission).

### `SE-DEF-001` — Defender for Cloud plans are off

- **WAF Controls:** SE:10, SE:01
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `securityresources` | Requires: Security Reader | Fallback: Questionnaire (`Q-SE-DEF-001`)
- **Expected result (proves):** The pricing tier of a Defender for Cloud plan is Free.
- **Does not prove (limits):** Whether another product covers the same resources, or whether alerts are acted on.

### `SE-DEF-002` — Defender assessments unhealthy

- **WAF Controls:** SE:01, SE:10
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `securityresources` | Requires: Security Reader
- **Expected result (proves):** Defender for Cloud reports the assessment as Unhealthy for the resource.
- **Does not prove (limits):** That the finding is exploitable, or that the assessment list is complete (assessments for plans that are off do not exist).

### `SE-GOV-001` — Subscription with no policy assignment

- **WAF Controls:** SE:01, SE:04
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resourcecontainers` | Requires: Reader
- **Expected result (proves):** No Azure Policy assignment is recorded for the subscription.
- **Does not prove (limits):** Policy that reaches the subscription some other way: an assignment at a management group (or inherited from one) has no subscriptionId and is not counted, so a subscription covered only by a management-group assignment is reported here as a FALSE POSITIVE. It also does not show the quality of the policies. If the right side of the join were cut by a limit that is not documented, subscriptions would be reported without a match for the wrong reason (not verified; manual test M-3).

### `SE-DEF-003` — Subscriptions with Defender Secure Score below 70%

- **WAF Controls:** SE:10
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `securityresources` | Requires: Security Reader
- **Expected result (proves):** Microsoft Defender for Cloud reports a Secure Score percentage below 0.7 (70%) for the subscription.
- **Does not prove (limits):** Which specific recommendations lowered the score, or whether compensating controls exist outside Defender for Cloud.

### `SE-POL-001` — Azure Policy non-compliant resources

- **WAF Controls:** SE:01, SE:08
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `policyresources` | Requires: Reader
- **Expected result (proves):** Azure Policy records a NonCompliant policy state for the resource and assignment.
- **Does not prove (limits):** Whether the policy is configured in Audit or Deny mode, or whether an exemption is pending.

### `SE-MI-001` — Compute, Data Factory, and Container Registry resources without Managed Identity

- **WAF Controls:** SE:05, SE:09
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The resource has no system-assigned or user-assigned Managed Identity configured.
- **Does not prove (limits):** Whether the workload needs to access other Azure services, or whether it uses workload identity or another credential store.

### `SE-Q-001` — Identity controls in Microsoft Entra ID

- **WAF Controls:** SE:05
- **How it is applied:** Questionnaire (`Q-SE-Q-001`): Is multi-factor authentication enforced for all administrators, and is privileged access time-limited (for example PIM)?
- **Expected result (proves):** The answer of the person who knows the practice.
- **Does not prove (limits):** The actual configuration; Microsoft Entra ID is not read in v1.

## Reliability (RE) (9 rules)

### `RE-VM-001` — Virtual machines without zone or availability set

- **WAF Controls:** RE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The VM has no availability zone and is not in an availability set.
- **Does not prove (limits):** Whether the workload tolerates the loss of a zone, or whether more than one instance exists.

### `RE-BKP-001` — Virtual machines without a backup item

- **WAF Controls:** RE:09
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** No Azure Backup protected item names the VM as its source.
- **Does not prove (limits):** That a restore works, or that another backup product protects it. A protected item of another workload whose sourceResourceId is the VM counts as a backup of the VM (a false negative). If the right side of the join were cut by a limit that is not documented, VMs would be reported as unprotected for the wrong reason (not verified; manual test M-3).

### `RE-HLT-001` — Resources reported as not available by Resource Health

- **WAF Controls:** RE:10
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `healthresources` | Requires: Reader
- **Expected result (proves):** Resource Health reports an availability state other than Available.
- **Does not prove (limits):** The cause, the duration, or the application's own health.

### `RE-ADV-001` — Advisor high availability recommendations

- **WAF Controls:** RE:05, RE:10
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `advisorresources` | Requires: Reader
- **Expected result (proves):** Azure Advisor lists a recommendation in the HighAvailability category for the resource.
- **Does not prove (limits):** That the recommendation applies to the workload's target SLA or recovery tier.

### `RE-STG-001` — Storage accounts using locally redundant storage (Standard_LRS)

- **WAF Controls:** RE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The storage account SKU is Standard_LRS.
- **Does not prove (limits):** That zone or geo-redundancy is required: LRS may be intentional for non-critical, ephemeral, or dev/test data.

### `RE-NET-001` — Virtual networks with disconnected peerings

- **WAF Controls:** RE:05
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** At least one peering on the virtual network is in the Disconnected state.
- **Does not prove (limits):** Whether the remote virtual network was intentionally decommissioned or whether traffic is routed over another path.

### `RE-SH-001` — Active Azure Service Health events

- **WAF Controls:** RE:10
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `ServiceHealthResources` | Requires: Reader
- **Expected result (proves):** Azure Service Health reports an Active event (incident, maintenance, or advisory) affecting the subscription.
- **Does not prove (limits):** Whether any specific workload in the subscription is degraded by the event.

### `RE-ASR-001` — Unhealthy Azure Site Recovery replicated items

- **WAF Controls:** RE:09
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `recoveryservicesresources` | Requires: Reader
- **Expected result (proves):** Azure Site Recovery reports replicationHealth different from Normal for the replicated item.
- **Does not prove (limits):** Whether a failover test has been performed or whether the RPO/RTO targets of the workload are met.

### `RE-Q-001` — Recovery targets are defined

- **WAF Controls:** RE:04
- **How it is applied:** Questionnaire (`Q-RE-Q-001`): Are recovery time and recovery point targets defined for each workload, and approved by its owner?
- **Expected result (proves):** The answer of the person who knows the practice.
- **Does not prove (limits):** Whether the targets are met; no API shows it.

## Cost Optimization (CO) (19 rules)

### `CO-ORP-001` — Unattached managed disks

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The managed disk has no owner VM and its state is Unattached.
- **Does not prove (limits):** How much it costs, or whether someone keeps it on purpose (for example a snapshot source).

### `CO-ORP-002` — Public IP addresses not associated

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The public IP address has no IP configuration.
- **Does not prove (limits):** How much it costs, or whether a DNS record points at it.

### `CO-ORP-003` — Unattached network interfaces

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The network interface has no attached virtualMachine property.
- **Does not prove (limits):** Whether it is attached to a Private Endpoint or kept intentionally for a standby VM.

### `CO-ORP-004` — Unassociated network security groups

- **WAF Controls:** CO:14
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The network security group has no associated subnets and no associated network interfaces.
- **Does not prove (limits):** Whether it is reserved as a template or pending deployment.

### `CO-ORP-005` — Empty App Service plans

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The App Service plan reports numberOfSites equal to zero.
- **Does not prove (limits):** How much it costs (Free tier plans also have zero sites), or whether it is kept as a warm deployment target.

### `CO-ORP-006` — Load Balancers with empty backend address pools

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The Load Balancer has no backend address pools.
- **Does not prove (limits):** Whether it is a Basic SKU (no hourly charge) or staged for an upcoming deployment.

### `CO-VM-001` — Deallocated virtual machines still retaining disks and IPs

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The virtual machine instance view reports PowerState/deallocated.
- **Does not prove (limits):** Whether the VM is intentionally kept deallocated for DR/standby, scheduled off-hours, or batch processing.

### `CO-SNP-001` — Standalone managed snapshots for cleanup review

- **WAF Controls:** CO:10
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** A standalone managed snapshot exists in the evaluated scope.
- **Does not prove (limits):** Whether the snapshot is intentionally retained for backup, compliance, or pre-change recovery.

### `CO-DUP-001` — Possibly duplicate resources sharing name and type

- **WAF Controls:** CO:14
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** More than one resource in the evaluated scope shares the exact same lower-cased name and resource type.
- **Does not prove (limits):** That the resources are actually redundant: intentional multi-region HA, blue-green, or multi-environment deployments require human confirmation. If the right side of the join were cut by a limit that is not documented, duplicates could be missed (not verified; manual test M-3).

### `CO-STG-001` — Legacy Storage Account v1 (kind Storage)

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The storage account has kind equal to Storage (general-purpose v1).
- **Does not prove (limits):** Whether upgrading to StorageV2 would lower or raise transaction costs for the specific access pattern.

### `CO-MON-001` — Underutilized IaaS and PaaS resources over 90 days (Azure Monitor)

- **WAF Controls:** CO:07, CO:12
- **How it is applied:** Azure Monitor Metrics 90d (`monitor-metrics`, UTC start/end, `P1D`) — mode `underutilized` (avg <= 5% and max <= 10%) on `microsoft.compute/virtualmachines` (`Percentage CPU`), `microsoft.compute/virtualmachinescalesets` (`Percentage CPU`), `microsoft.web/serverfarms` (`CpuPercentage`), `microsoft.sql/servers/databases` (`cpu_percent`) | Requires: Reader
- **Expected result (proves):** Azure Monitor 90-day daily metrics (UTC, P1D) report average CPU <= 5% and maximum CPU <= 10%.
- **Does not prove (limits):** Memory, disk IOPS, or licensing constraints that may require the current SKU, or bursty sub-day spikes averaged out by P1D.

### `CO-ADV-001` — Advisor cost recommendations

- **WAF Controls:** CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `advisorresources` | Requires: Reader
- **Expected result (proves):** Azure Advisor lists a recommendation in the Cost category for the resource.
- **Does not prove (limits):** Savings in money (no Cost Management data in v1), or that the recommendation is right for the workload.

### `CO-TAG-001` — Resources without a cost center tag

- **WAF Controls:** CO:02, CO:03
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The resource has no non-empty tag named costcenter.
- **Does not prove (limits):** That cost is allocated correctly, or that the tag value is right. The tag key is matched exactly as costcenter (Resource Graph compares tag names case-sensitively), so a tag named CostCenter is reported as missing; the evaluated count is every resource of the table, including types that cannot carry tags, so the failing count is an upper bound. The owner tag value is pseudonymized by a hash, never shown.

### `CO-AHB-001` — Windows virtual machines without Azure Hybrid Benefit

- **WAF Controls:** CO:05, CO:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The Windows virtual machine has an empty licenseType, indicating Azure Hybrid Benefit is not enabled.
- **Does not prove (limits):** Whether the organization holds eligible Windows Server licenses with Software Assurance or CSP subscription benefits.

### `CO-PRK-001` — Virtual machines without an auto-shutdown schedule

- **WAF Controls:** CO:08, CO:12
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** No microsoft.devtestlab/schedules ComputeVmShutdownTask resource targets the virtual machine.
- **Does not prove (limits):** That auto-shutdown is appropriate: 24x7 production VMs are intentionally always-on, and external automation (Azure Automation, Logic Apps, FinOps runbooks) is not detected here. If the right side of the join were cut by a limit that is not documented, VMs would be reported as unscheduled for the wrong reason (not verified; manual test M-3).

### `CO-BUD-001` — Subscriptions without Cost Management budgets

- **WAF Controls:** CO:04
- **How it is applied:** ARM REST GET (`rest-get`, per subscription) `https://management.azure.com/subscriptions/{subscriptionId}/providers/Microsoft.Consumption/budgets` (`violationWhen: empty-value`) | Requires: Reader
- **Expected result (proves):** The Microsoft.Consumption/budgets list of the subscription is empty.
- **Does not prove (limits):** Whether budgets are defined at a management group or billing account scope, or whether alerts are routed to an active channel.

### `CO-FIN-001` — Subscriptions without Cost Management exports

- **WAF Controls:** CO:03
- **How it is applied:** ARM REST GET (`rest-get`, per subscription) `https://management.azure.com/subscriptions/{subscriptionId}/providers/Microsoft.CostManagement/exports` (`violationWhen: empty-value`) | Requires: Reader
- **Expected result (proves):** The Microsoft.CostManagement/exports list of the subscription is empty.
- **Does not prove (limits):** Whether exports are configured at the billing account, enrollment, or management group scope.

### `CO-RSV-001` — Reservations and savings plans

- **WAF Controls:** CO:05
- **How it is applied:** No API (`no-api`, always `not-verified`): Reservations are a billing API (Microsoft.Capacity, Cost Management) that v1 does not call.
- **Expected result (proves):** Nothing: v1 has no source for it.
- **Does not prove (limits):** Everything; reservations and savings plans are not in Resource Graph and Cost Management is out of scope in v1.

### `CO-Q-001` — Budgets and spending alerts

- **WAF Controls:** CO:03, CO:04
- **How it is applied:** Questionnaire (`Q-CO-Q-001`): Are budgets with alerts defined for each subscription or workload, and who receives the alerts?
- **Expected result (proves):** The answer of the person who knows the practice.
- **Does not prove (limits):** The amounts or the alert routing; Cost Management is not read in v1.

## Operational Excellence (OE) (8 rules)

### `OE-LOCK-001` — Subscriptions with no resource lock

- **WAF Controls:** none (Hygiene check: no checklist item names resource locks.)
- **How it is applied:** ARM REST GET (`rest-get`, per subscription) `https://management.azure.com/subscriptions/{subscriptionId}/providers/Microsoft.Authorization/locks` (`violationWhen: empty-value`) | Requires: Reader
- **Expected result (proves):** The locks list of the subscription is empty.
- **Does not prove (limits):** Intent: a lock is a choice, not a requirement; resource-group and resource locks are listed together, so a subscription with any lock passes.

### `OE-ADV-001` — Advisor operational excellence recommendations

- **WAF Controls:** OE:01, OE:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `advisorresources` | Requires: Reader
- **Expected result (proves):** Azure Advisor lists a recommendation in the OperationalExcellence category for the resource.
- **Does not prove (limits):** That the recommendation fits the team's operational model or tooling.

### `OE-DIAG-001` — Diagnostic settings on each resource

- **WAF Controls:** OE:07
- **How it is applied:** No API (`no-api`, always `not-verified`): microsoft.insights/diagnosticSettings is not in the Resource Graph supported tables (read 2026-11-25).
- **Expected result (proves):** Nothing: v1 has no tenant-scale source for it.
- **Does not prove (limits):** Everything: diagnostic settings are not a Resource Graph table, and one REST call per resource does not fit the query budget.

### `OE-MON-001` — Log Analytics workspaces with retention below 30 days

- **WAF Controls:** OE:07
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The Log Analytics workspace retentionInDays setting is below 30 days.
- **Does not prove (limits):** Whether logs are archived to a Storage Account or Data Explorer for long-term retention, or whether per-table retention differs.

### `OE-ALT-001` — Subscriptions without Azure Monitor metric alert rules

- **WAF Controls:** OE:07, OE:08
- **How it is applied:** ARM REST GET (`rest-get`, per subscription) `https://management.azure.com/subscriptions/{subscriptionId}/providers/Microsoft.Insights/metricAlerts` (`violationWhen: empty-value`) | Requires: Reader
- **Expected result (proves):** The Microsoft.Insights/metricAlerts list of the subscription is empty.
- **Does not prove (limits):** Whether log search alerts, activity log alerts, or external monitoring tools (such as Prometheus/Grafana or Datadog) are used instead.

### `OE-TAG-001` — Resources missing owner or environment governance tags

- **WAF Controls:** OE:01, OE:02
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The resource is missing a non-empty owner or environment tag.
- **Does not prove (limits):** Whether equivalent tags exist under different casing or key names (Resource Graph compares tag names case-sensitively), or whether the resource type supports tags. Tag values are pseudonymized by a hash, never shown.

### `OE-MIG-001` — External workloads and Azure Migrate discovery coverage

- **WAF Controls:** OE:05, OE:01
- **How it is applied:** Questionnaire (`Q-OE-MIG-001`): Are on-premises or external workloads in scope for migration inventoried in Azure Migrate (or a CMDB) with defined move groups and dependency mapping?
- **Expected result (proves):** The answer of the person who knows the migration and discovery practice.
- **Does not prove (limits):** The completeness of Azure Migrate appliance discovery or CMDB accuracy; external workloads are not visible in Azure Resource Manager.

### `OE-Q-001` — Incident process and on-call

- **WAF Controls:** OE:08
- **How it is applied:** Questionnaire (`Q-OE-Q-001`): Is there a documented incident process with an on-call rota, and when was it last exercised?
- **Expected result (proves):** The answer of the person who knows the practice.
- **Does not prove (limits):** Whether the process works; no API shows it.

## Performance Efficiency (PE) (6 rules)

### `PE-ASP-001` — App Service plans without an autoscale setting

- **WAF Controls:** PE:05, PE:03
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** No autoscale setting targets the App Service plan.
- **Does not prove (limits):** Whether the plan needs to scale, or whether scaling is done another way (manual, schedule in another resource). Only the Free, Shared and Basic tiers are left out of both counts: other plans that cannot autoscale (for example Consumption, 'Dynamic') are not excluded and show up as plans without an autoscale setting. If the right side of the join were cut by a limit that is not documented, plans would be reported for the wrong reason (not verified; manual test M-3).

### `PE-ADV-001` — Advisor performance recommendations

- **WAF Controls:** PE:03
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `advisorresources` | Requires: Reader
- **Expected result (proves):** Azure Advisor lists a recommendation in the Performance category for the resource.
- **Does not prove (limits):** That the workload is slow, or that the recommendation fits it.

### `PE-MON-001` — Saturated IaaS and PaaS resources over 90 days (Azure Monitor)

- **WAF Controls:** PE:04, PE:02
- **How it is applied:** Azure Monitor Metrics 90d (`monitor-metrics`, UTC start/end, `P1D`) — mode `saturated` (avg >= 70% or max >= 85%) on `microsoft.compute/virtualmachines` (`Percentage CPU`), `microsoft.compute/virtualmachinescalesets` (`Percentage CPU`), `microsoft.web/serverfarms` (`CpuPercentage`), `microsoft.sql/servers/databases` (`cpu_percent`) | Requires: Reader
- **Expected result (proves):** Azure Monitor 90-day daily metrics (UTC, P1D) report average CPU >= 70% or maximum CPU >= 85%.
- **Does not prove (limits):** Whether the workload experienced user-visible latency, or whether short sub-day bursts were smoothed by P1D aggregation.

### `PE-AKS-001` — AKS clusters with single-node default pool or autoscaling disabled

- **WAF Controls:** PE:05, PE:03
- **How it is applied:** Azure Resource Graph (`arg`, tenant scope) on `resources` | Requires: Reader
- **Expected result (proves):** The first agent pool of the AKS cluster has fewer than 2 nodes or does not have cluster autoscaler enabled.
- **Does not prove (limits):** Whether additional user node pools have autoscaling enabled, or whether KEDA/HPA or Karpenter (NAP) is used instead.

### `PE-MON-002` — Saturated PaaS memory or DTU over 90 days (Azure Monitor)

- **WAF Controls:** PE:04, PE:12
- **How it is applied:** Azure Monitor Metrics 90d (`monitor-metrics`, UTC start/end, `P1D`) — mode `saturated` (avg >= 75% or max >= 90%) on `microsoft.web/serverfarms` (`MemoryPercentage`), `microsoft.sql/servers/databases` (`dtu_consumption_percent`) | Requires: Reader
- **Expected result (proves):** Azure Monitor 90-day daily metrics (UTC, P1D) report average memory/DTU >= 75% or maximum >= 90%.
- **Does not prove (limits):** Whether short sub-day spikes were smoothed by P1D aggregation, or whether vCore SQL databases use CPU/storage metrics instead of DTU.

### `PE-Q-001` — Performance targets and load tests

- **WAF Controls:** PE:01, PE:06
- **How it is applied:** Questionnaire (`Q-PE-Q-001`): Are performance targets defined for each workload, and has a load test been run against them?
- **Expected result (proves):** The answer of the person who knows the practice.
- **Does not prove (limits):** Whether the targets are met; no API shows it.
