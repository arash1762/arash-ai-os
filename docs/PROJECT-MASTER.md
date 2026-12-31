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
- Arash Oil Shop is PAUSED. Do not perform research, drafting, content work, automation, supplier/customer outreach, ordering, purchasing, advertising, or spending for it unless Arash explicitly resumes it. Nemotron evaluation remains out of scope.

## Portfolio and current evidence

### 1. NOVA — first delivery priority

Repositories:
- `arash1762/nova` — public frontend
- `arash1762/nova-platform` — private Worker/API/D1 backend

Current GitHub evidence (2026-12-31):
- Backend PR #48 is open, Draft, and targets `integration/pilot-candidate`; current head reported as `683f16935758866daacd3d6184354871f3f917c3`.
- PR #48's head `683f16935758866daacd3d6184354871f3f917c3` currently has all four observed pull-request workflows successful: vehicle-plate validation, vehicle-catalog validation, NOVA Worker validation, and real Worker + local D1 integration. This is not a production deployment or a full live recovery drill.
- PR #49 (vehicle suggestions/trust/reminders) and #50 (QR service cards) are open Drafts. QR is lower priority and must not block the core workshop pilot.
- PR #51 is a Draft disaster-recovery runbook. It explicitly distinguishes an isolated SQLite restore from the still-pending full Worker + D1 recovery rehearsal.
- PR #47 is superseded; do not merge it.
- The owner-reference vehicle table is authoritative for values explicitly supplied by Arash. Generic 206 and 206 SD remain 3.75 L with filter / 3.25 L without filter. TU5 rule: 3.75 / 3.5. TU3 rule: 3.5 / 3.25. Do not silently substitute external estimates or mark uncertain values verified.
- Code review of release head `683f169` confirms workshop sessions are revalidated against active status and `session_version`; workshop API queries use the authenticated workshop ID for tenant scope. The cross-tenant suite covers IDOR, forged `workshop_id`, read leakage, and partial writes; CI passed 101/101 Worker tests. This is strong test evidence, not a substitute for live two-workshop staging validation.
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

Fresh read-only VPS evidence (2026-12-31):
- Ubuntu 22.04 family, 1 vCPU, 1.9 GiB RAM, 39 GiB disk; at the latest read-only snapshot, 1.1 GiB RAM was available, 29 GiB disk was free, and host load average was 0.00/0.00/0.00.
- Docker active; n8n 3.5.6 container `arash-n8n` running with `unless-stopped`, localhost-only port 127.0.0.1:5678 and persistent volume `n8n_n8n_data`. At the latest snapshot it used about 427 MiB of its 850 MiB container limit (50.2%) and 0.24% CPU.
- n8n `/healthz`, `/healthz/readiness`, and `/healthz/liveness` returned HTTP 200.
- Active workflow `ARASH AI — Phoenix Command Router` currently checks NOVA `/health` and formats a status response; it is not yet a full permission-enforced command execution gateway.
- Three workflow rows exist in the n8n SQLite database; one is active and two are inactive. Credential table count is zero. No recent execution rows were found in the inspected execution table.
- No root crontab entry was found. Backup script exists but no matching cron/systemd timer reference was found in searched locations.
- Backup archives exist locally; remote integrity and full restore validity are unverified. Preserve all archives until validation.
- Cloudflare Workers/Pages and D1 are used by NOVA and Phoenix.

Audit required:
- Verify VPS reachability, disk/RAM/CPU, container health, n8n workflows, and inbound exposure.
- Verify Cloudflare Workers, Pages, D1 bindings, routes, backups, retention, and restore paths using read-only access first.
- Cloudflare read-only inventory completed on 2026-12-31 after connector reauthorization. Two accounts were found: the older account from the supplied dashboard URL has 5 Workers and 7 D1 databases; the newly created `Arash AI` account is empty (0 Workers, 0 D1). Current staging-named Workers/D1 remain in the older account, not the separate staging account. Binding map, schema/migration state, aggregate counts, and disabled Worker logs/traces are recorded in `docs/CLOUDFLARE-READONLY-AUDIT-2026-12-31.md`. This is an inventory, not a full security or restore audit.
- NOVA staging tooling remains isolated in Draft PR [#53](https://github.com/arash1762/nova-platform/pull/53) against `integration/pilot-candidate` (not `main`). GitHub Actions [52975826684](https://github.com/arash1762/nova-platform/actions/runs/52975826684) passed: `npm ci --ignore-scripts` and staging safety tests 129/129.
- **Separate Cloudflare staging is now deployed** in account `Arash AI`: D1 `nova-pilot-staging-db`, API Worker `nova-pilot-staging`, UI Worker `nova-pilot-staging-ui`. All 11 migrations applied; 116 vehicle catalog rows verified and workshops/customers/services/invoices remain zero. API health returned HTTP 200 with database=true; UI rendered; admin login and empty workshop list verified; browser logged out. Deployment evidence is in `ops/staging/DEPLOYMENT-2026-12-31.md` in PR #53. Production account untouched.
- Verify Telegram webhook configuration and secrets presence without printing or exporting secret values.
- Document backup ownership, frequency, encryption, retention, and tested restoration.
- Do not create a new server, database, paid plan, or secret without approval.

### 5. ARASH Oil Shop

Status: PAUSED — no execution until Arash explicitly resumes the work.

The future goal remains a reliable inquiry → lead → verified supply → order → delivery → follow-up flow, prioritizing real orders and cash flow.

While paused: do not research suppliers, prepare content or calendars, automate workflows, contact customers/suppliers, place orders, purchase, advertise, or spend. Existing notes may be preserved, but no new Oil Shop work should be performed.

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

### Phase E — Oil Shop (PAUSED)
No work is scheduled in this phase until Arash explicitly resumes the Oil Shop.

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

## Cleanup performed (2026-12-31)

- VPS workspace `/opt/arash-ai` was organized with a root README, ecosystem operating model, and dated inventory report.
- Removed only disposable `backups/__pycache__` and a 5-byte `test-write.txt` marker.
- Kept encrypted and unencrypted backup archives, workflow exports, configs, active services and database untouched because their value/recovery state has not yet been verified.

## Current blockers / unknowns

- Full Cloudflare resource inventory and full Worker + D1 restore rehearsal are not yet evidenced here.
- VPS and n8n were rechecked read-only on 2026-12-31: host online, n8n container active, resource snapshot captured, and all three health endpoints returned HTTP 200. This is a point-in-time check, not continuous monitoring.
- Phoenix approval queue is not an execution gateway.
- Phoenix currently has a single hard-coded model, not hybrid routing.
- The central ARASH AI OS repository is still a starter, not a finished orchestrator.
- Real-device NOVA validation remains a release gate.
