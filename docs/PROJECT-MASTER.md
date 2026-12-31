# ARASH AI Ecosystem — Project Master

Last reviewed: 2026-12-31  
Owner: Arash  
Operating model: Hybrid independence · Evolving identity · Controlled execution

## Mission

Build one coherent, owner-controlled ARASH AI ecosystem. NOVA, Phoenix 72, the ARASH AI OS core, infrastructure, and the future Oil Shop are connected products and capabilities—not independent assistants with conflicting data or permissions.

## Non-negotiable operating rules

- Provider/model independence: the system must not bind identity, memory, or permissions to one model vendor.
- Evolution is reviewed and reversible: observe → evaluate → propose → test → approve where required → version; never silently rewrite identity or security policy.
- Controlled execution: read/analysis and low-risk drafts may proceed within granted scope. External writes, publication, messaging, purchases, account changes, production changes, deletion, secrets, and live database migrations require explicit approval.
- Keep staging/test isolated from production. No production deployment or live migration is implied by this plan.
- Personal memory is isolated from NOVA workshop/customer data. Do not copy identifiable customer data into personal memory.
- Free/low-cost first. No new paid service, credit, server, or infrastructure without approval.
- Arash retains ownership and final approval. Public content is never published without final approval.
- Arash Oil Shop remains paused until explicitly reactivated. Nemotron evaluation remains out of scope.

## Portfolio and current evidence

### 1. NOVA — first delivery priority

Repositories:
- `arash1762/nova` — public frontend
- `arash1762/nova-platform` — private Worker/API/D1 backend

Current GitHub evidence (2026-12-31):
- Backend PR #48 is open, Draft, and targets `integration/pilot-candidate`; current head reported as `683f16935758866daacd3d6184354871f3f917c3`.
- PR #48's latest reported CI includes successful local Wrangler/Worker/D1 integration checks. This is not a production deployment or a full live recovery drill.
- PR #49 (vehicle suggestions/trust/reminders) and #50 (QR service cards) are open Drafts. QR is lower priority and must not block the core workshop pilot.
- PR #51 is a Draft disaster-recovery runbook. It explicitly distinguishes an isolated SQLite restore from the still-pending full Worker + D1 recovery rehearsal.
- PR #47 is superseded; do not merge it.
- The owner-reference vehicle table is authoritative for values explicitly supplied by Arash. Generic 206 and 206 SD remain 3.75 L with filter / 3.25 L without filter. TU5 rule: 3.75 / 3.5. TU3 rule: 3.5 / 3.25. Do not silently substitute external estimates or mark uncertain values verified.
- Workshop password changes are admin-only. Service/customer data must remain scoped to the owning workshop.
- Production remains untouched until security review, real-device testing, recovery rehearsal, and explicit approval.

Definition of pilot-ready:
- Core customer, vehicle, service, invoice, and inventory workflows work end-to-end.
- Workshop tenant isolation and authorization are covered by negative tests.
- Correct owner-reference vehicle data is enforced by regression tests.
- iPhone/Safari and workshop desktop flows are manually verified.
- Backup restore is rehearsed in an isolated Worker + D1 environment.
- Consent/privacy and QR access behavior are validated; QR remains non-blocking for the first pilot.
- Pilot can be run in two workshops without production-risk shortcuts.

### 2. Phoenix 72 — assistant and business intelligence

Repository: `arash1762/phoenix72-command-center`

Confirmed source facts:
- The command center has owner-session protected dashboard APIs, tasks, notes, activity, an approval queue, and a permission registry.
- Approval creation and approval decisions currently record queue state; the source explicitly says an approved item is still executed separately. A real execution gateway is not yet wired to these records.
- The current worker uses one hard-coded Cloudflare AI model (`@cf/google/gemma-4-26b-a4b-it`) through `env.AI.run`; a provider/model router is not yet implemented.
- Telegram webhook authentication fails closed when the shared webhook secret is absent or invalid.
- NOVA integration is a narrow read-only public vehicle-catalog lookup. NOVA workshop/customer endpoints are disabled in this Phoenix worker.
- A draft memory-policy prototype exists in PR #4. It is not integrated into the live worker; existing memory records lack lifecycle metadata and require a reviewed, backwards-compatible migration before integration.

Required work:
1. Design and test a provider-neutral model adapter/router with explicit fallback policy and per-provider health/limits.
2. Connect permission checks and approval decisions to a real execution gateway; approval must be bound to an exact action, payload hash, scope, expiry, and one-time execution record.
3. Keep a deny-by-default capability registry and auditable action log.
4. Integrate safer memory retrieval only after schema/backward-compatibility tests; retain existing records and avoid unrelated-memory fallback.
5. Connect only approved project tools and preserve the strict NOVA read-only boundary.
6. Build Phoenix business workflows after NOVA pilot blockers: product/supplier knowledge, quote/order drafts, and market analysis; no purchase, message, or publication without approval.

### 3. ARASH AI OS — central identity and orchestration

Repository: `arash1762/arash-ai-os`

Confirmed source facts:
- The repository currently contains a minimal Telegram webhook starter and a Wrangler configuration, plus the owner-provided vehicle-capacity reference issue. It is not yet the full central orchestrator.
- The practical assistant/dashboard implementation currently lives primarily in Phoenix 72.

Required work:
1. Establish a provider-independent identity and orchestration layer without duplicating Phoenix unnecessarily.
2. Define portable memory domains: identity, episodic, semantic, procedural, and project memory.
3. Add a model adapter contract and a single policy enforcement point.
4. Add agent registry for NOVA, Phoenix, DevOps, Security, Research, Business, and Personal roles.
5. Add versioned evolution proposals with evaluation, rollback, and human approval for identity/security changes.
6. Keep the owner dashboard as the control plane; do not create a second competing console.

### 4. Infrastructure and operations

Known historical baseline (must be re-verified before operational decisions):
- Ubuntu VPS, 1 vCPU, approximately 1.9 GiB RAM and 39 GiB disk.
- Docker-hosted n8n on localhost:5678.
- Cloudflare Workers/Pages and D1 are used by NOVA and Phoenix.

Audit required:
- Verify VPS reachability, disk/RAM/CPU, container health, n8n workflows, and inbound exposure.
- Verify Cloudflare Workers, Pages, D1 bindings, routes, backups, retention, and restore paths using read-only access first.
- Verify Telegram webhook configuration and secrets presence without printing or exporting secret values.
- Document backup ownership, frequency, encryption, retention, and tested restoration.
- Do not create a new server, database, paid plan, or secret without approval.

### 5. ARASH Oil Shop

Status: PAUSED. No posts, outreach, orders, automation activation, paid tools, or spending until Arash explicitly reactivates this work. Preserve existing brand/product rules for later use.

## Execution sequence

### Phase A — stabilize the NOVA pilot (first)
1. Reconcile and review the current #48 release head and its dependent UI branch.
2. Verify all 94 owner-reference rows and the TU3/TU5 regression gates.
3. Complete tenant isolation, admin-only password authorization, service editing, invoice integrity, and customer/vehicle search checks.
4. Complete real iPhone/Safari and workshop desktop checks.
5. Rehearse full Worker + D1 restore in isolated staging.
6. Prepare a two-workshop pilot checklist and rollback plan.
7. Stop before merge to protected branches, production deploy, or live migration until Arash explicitly approves.

### Phase B — Phoenix execution and memory
1. Implement execution gateway design and tests in a feature branch.
2. Make approvals action-specific, time-limited, one-time, and auditable.
3. Implement provider-neutral model adapter/router in a feature branch.
4. Review PR #4 memory policy; integrate only after migration and regression tests pass.

### Phase C — central ARASH AI OS
1. Create shared contracts for identity, memory, agents, tools, and permissions.
2. Connect Phoenix as the current control plane; avoid duplicated dashboards.
3. Add NOVA/Phoenix/DevOps agents behind the same policy gateway.
4. Test provider outage, provider switch, memory portability, action denial, approval replay, and recovery.

### Phase D — infrastructure hardening
1. Finish read-only inventory.
2. Fix only confirmed staging/dev risks in approved branches.
3. Validate encrypted backups and restore.
4. Document monitoring, incident response, and operational ownership.

### Phase E — Oil Shop reactivation
Only after explicit reactivation: validate supplier/product data, inquiry-to-order workflow, delivery rules, and low-cost official-channel automation. No public prices or unverified product claims.

## Completion gates

The ecosystem is not “complete” merely because code exists or CI is green. Completion requires:
- A single identity and policy layer across agents.
- Portable, scoped memory with tested recovery.
- Provider switching without identity or memory loss.
- Action execution enforced by the same permission gateway that records approvals.
- NOVA pilot flows tested with real users and isolated workshop data.
- Phoenix workflows connected to real, authorized tools.
- Infrastructure inventory, monitoring, backup, and restore evidence.
- Clear operating documentation, owners, rollback paths, and no unapproved production changes.

## Current blockers / unknowns

- Full Cloudflare resource inventory and full Worker + D1 restore rehearsal are not yet evidenced here.
- VPS and n8n health need a fresh read-only verification.
- Phoenix approval queue is not an execution gateway.
- Phoenix currently has a single hard-coded model, not hybrid routing.
- The central ARASH AI OS repository is still a starter, not a finished orchestrator.
- Real-device NOVA validation remains a release gate.
