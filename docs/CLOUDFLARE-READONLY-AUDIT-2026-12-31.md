# Cloudflare Read-Only Infrastructure Audit

Audit date: 2026-12-31  
Scope: Both accessible Cloudflare accounts, D1 schemas/migration markers, aggregate data-presence checks, and deployed Worker bindings.  
Method: Cloudflare API through the reauthorized connector; SELECT and metadata GET requests only. No writes, migrations, secret reads, deployments, or configuration changes were performed.

## Executive summary

- Connector access is now functional: account identity resolved, D1 database listing succeeded, and direct read-only SQL succeeded.
- The older account linked in the supplied dashboard URL contains 5 Workers and 7 D1 databases. A second account named `Arash AI` was also found; it was created on 2026-12-31 and currently contains 0 Workers and 0 D1 databases.
- In the older account, the deployed binding map is: production NOVA API → `nova-platform-db`; staging NOVA API → `nova-qr-staging-db`; NOVA PR test Worker → `nova-pr12-test`; production ARASH AI OS → `arash-ai-memory`; staging ARASH AI OS → `phoenix72-staging`.
- The newly created `Arash AI` account (the separate staging account referenced by the NOVA staging release notes) is currently empty. Thus, the currently deployed staging-named Workers and D1 databases are isolated by resource name, not by Cloudflare account boundary.
- Two D1 databases appear unbound and empty: `nova-pilot-staging-db` (only Cloudflare's internal table) and `nova-platform-staging` (schema exists but sampled business tables have zero rows).
- Worker logs, traces, and previews are disabled on all five enumerated Workers. This reduces operational diagnosis and release verification capability.
- The Phoenix staging database contains permission and tool registry records, but zero recorded tool runs and zero approval rows. Registry/permission metadata is not evidence that real tool execution is wired.
- This audit is an inventory and consistency check, not a full security assessment, live-traffic test, or restore rehearsal.

## Account separation

| Account | Created | Workers | D1 databases | Interpretation |
|---|---|---:|---:|---|
| Account from the supplied dashboard link | 2026-11-22 | 5 | 7 | Contains current production and staging-named resources. |
| `Arash AI` (separate staging account) | 2026-12-31 | 0 | 0 | Empty target account; no Worker or D1 has been provisioned there. |

At the time of the initial read-only inventory the `Arash AI` account was empty. After the user's explicit deployment approval on 2026-12-31, the account was provisioned with D1 `nova-pilot-staging-db`, API Worker `nova-pilot-staging`, and UI Worker `nova-pilot-staging-ui`. The current state is recorded in `ops/staging/DEPLOYMENT-2026-12-31.md` in NOVA PR #53. Do not treat the older account's `nova-qr-staging-db` as the new staging environment.

## Deployed Worker → D1 binding map

| Worker | Bound D1 | Deployment last modified / created | Notes |
|---|---|---|---|
| `nova-platform-api` | `nova-platform-db` | 2026-12-15 | Production NOVA API; scheduled handler present. |
| `nova-platform-api-staging` | `nova-qr-staging-db` | 2026-12-27 | Staging API; this is not bound to `nova-pilot-staging-db`. |
| `nova-pr12-test` | `nova-pr12-test` | 2026-12-20 | Isolated test Worker and D1. |
| `arash-ai-os` | `arash-ai-memory` | 2026-12-18 | Production ARASH AI OS Worker; AI bindings also present. |
| `arash-ai-os-staging` | `phoenix72-staging` | 2026-12-10 | Staging ARASH AI OS/Phoenix Worker; AI binding present. |

All five were exposed through their `workers.dev` hostnames. The account inventory did not show a separately named `phoenix72` Worker; Phoenix staging is served through `arash-ai-os-staging` in the observed deployment map.

## D1 inventory and schema state

| D1 database | User tables (excluding Cloudflare internal table) | Observed state |
|---|---:|---|
| `nova-platform-db` | 21 | NOVA production data present; migration markers 0001–0008. |
| `nova-qr-staging-db` | 22 | NOVA staging data present; migration markers 0001–0009, 0011, 0012. |
| `nova-pr12-test` | 21 | Test data present; migration table exists but contains no rows. |
| `nova-platform-staging` | 22 | Schema exists; sampled workshops, services, permissions, approvals, and vehicle catalog counts are zero; migration table has no rows. |
| `nova-pilot-staging-db` | 0 | Only Cloudflare's internal `_cf_KV` table exists; no application schema. |
| `phoenix72-staging` | 48 | Phoenix commerce, memory, approval, permission, and tool-registry tables present; commerce migrations 0001–0004. |
| `arash-ai-memory` | 25 | Memory and owner-control tables coexist with NOVA/workshop operational tables; no dedicated migration marker table was found. |

Table counts above exclude Cloudflare's internal `_cf_KV` table.

### Aggregate row-presence checks

Only aggregate counts were queried; no customer names, phone numbers, passwords, hashes, session tokens, message bodies, or individual business records were read.

- `nova-platform-db`: 3 workshops, 8 service records, 5 workshop customers, 4 invoices, 0 vehicle-catalog rows.
- `nova-qr-staging-db`: 1 workshop, 1 service record, 0 workshop customers, 0 invoices, 1 vehicle-catalog row.
- `nova-pr12-test`: 18 workshops, 29 service records, 7 workshop customers, 3 invoices, 0 vehicle-catalog rows. Confirm whether these are synthetic fixtures before using this database for further testing or sharing.
- `nova-platform-staging`: 0 workshops, 0 service records, 0 permissions, 0 approvals, 0 vehicle-catalog rows.
- `phoenix72-staging`: 24 permission records (11 allowed, 13 denied; 15 marked approval-required), 5 enabled tool registry entries, 0 tool runs, 0 approval rows.
- `arash-ai-memory`: 97 conversation rows, 7 memory rows, and 1 service record. Counts are aggregate only.

## Findings and risk assessment

### F-01 — Separate staging account is empty; staging-named resources remain in the older account (critical environment-isolation risk)

The new `Arash AI` account contains no Workers or D1 databases. All five observed Workers and seven D1 databases are in the older account from the supplied dashboard link. The existing staging-named NOVA and ARASH AI Workers therefore run in the same Cloudflare account as production, although they bind to separate D1 databases.

**Action:** Provision and verify the separate account's staging Worker/D1 resources only through the approved staging workflow. Do not deploy or migrate until the account target, repository config, API/UI URLs, and token scope are proven to point only to the new staging account. Keep the existing account unchanged.

### F-02 — Staging database naming/binding mismatch (high operational risk)

The database named `nova-pilot-staging-db` is empty and is not the D1 binding of the deployed staging API. The actual staging API Worker binds to `nova-qr-staging-db`. A separate `nova-platform-staging` database has application tables but no sampled data and is not bound to any of the five enumerated Workers.

**Action:** Treat `nova-qr-staging-db` as the currently deployed NOVA staging database until repository configuration and release ownership prove otherwise. Do not initialize, migrate, or delete the other two databases as cleanup without owner approval and a reference audit.

### F-03 — Migration history differs between production and staging (high release risk)

Production NOVA records migrations 0001–0008. The active staging database records 0001–0009 and 0011–0012; 0010 is absent from the database's migration ledger. The test database has a migration ledger table but no recorded rows. The unbound `nova-platform-staging` database also has an empty migration ledger.

**Action:** Compare the migration files and deployment history in `arash1762/nova-platform` before any further staging deployment. Determine whether 0010 was intentionally skipped/squashed/renamed or is a missing migration, and why the test/staging schemas were created without complete ledger history. No migration was run during this audit.

### F-04 — Personal-memory database contains workshop-operational schema/data (high privacy boundary risk)

`arash-ai-memory`, bound to the production ARASH AI OS Worker, includes NOVA/workshop tables and has one service-record row. This creates a data-domain coupling that conflicts with the intended separation of personal memory from identifiable workshop/customer data.

**Action:** Trace the code paths and access controls before deciding whether this is legacy schema duplication, a deliberate shared operational database, or an accidental data copy. Do not copy or migrate records until ownership, retention, tenant scope, and rollback are established.

### F-05 — Phoenix approval metadata is not a functioning executor (high control-plane risk)

`phoenix72-staging` contains 24 capability permission rows and five enabled tool registry rows, but zero tool-run rows and zero approval rows. The current schema supports recording approvals and tool runs; these counts do not prove that the runtime enforces approval, one-time execution, action/payload binding, or replay protection.

**Action:** Keep execution fail-closed. Complete the separate execution-gateway integration and tests before enabling any external tool execution. The gateway prototype remains separate from the deployed Worker until explicitly integrated and reviewed.

### F-06 — Worker observability and preview controls disabled (medium operational/security risk)

The five enumerated Workers report logs disabled, traces disabled, and previews disabled.

**Action:** Assess a minimal-cost observability policy and isolated preview strategy. Any setting change requires separate approval; this audit did not change Worker settings.

### F-07 — Test database contains multiple workshop/service rows (medium data-governance risk)

`nova-pr12-test` has 18 workshop rows and 29 service records, but no migration ledger entries. Aggregate counts cannot establish whether the records are synthetic or contain copied real-world data.

**Action:** Verify provenance and sanitize or replace with deterministic synthetic fixtures before broader test sharing. Do not inspect or export identifiable rows as part of routine CI.

## Recommended next actions (ordered)

1. Read the current `nova-platform` repository's Wrangler configuration and migration files; map each deployed Worker binding to its intended environment.
2. Resolve migration ledger gaps and schema drift in an isolated branch/test D1 only; do not touch production.
3. Review code-level tenant isolation and query scoping for every NOVA workshop/customer/service/invoice/inventory endpoint.
4. Trace why `arash-ai-memory` contains NOVA operational tables and service data; establish the intended data-domain boundary.
5. Wire Phoenix approvals, permission policy, and the execution gateway together in a non-production branch; require exact action/payload/scope/expiry binding, atomic one-time consumption, and audit records.
6. Propose logs/traces/previews settings only after cost and sensitive-data exposure are assessed.
7. Perform a full isolated Worker + D1 backup/restore rehearsal. This audit did not test backup recovery.

## Post-approval deployment update

The separate `Arash AI` account is no longer empty. Following the owner's explicit approval, on 2026-12-31 the following resources were created and verified in that account:
- D1 `nova-pilot-staging-db` (11 source-controlled migrations applied; 116 vehicle catalog rows).
- API Worker `nova-pilot-staging`, bound to the new D1 and the staging-only owner/CORS settings.
- UI Worker `nova-pilot-staging-ui`, serving the workshop/admin pages with API references rewritten to the staging API.

Runtime checks returned API health HTTP 200 with database=true, successful workshop UI render, successful admin login, empty workshop list, and no observed CORS/API error. Browser session was logged out after the check. No real workshop/customer/service/invoice data was created. See the deployment record in NOVA PR #53 for source SHAs and further details.

Production and the older Cloudflare account remain unchanged.

## NOVA staging deploy preflight artifact

The current `arash1762/nova-platform` branch `ops/pilot-staging` is one commit ahead of the previously specified base SHA `1cbd47e22931b207b6478502ef085700a31d6f75`; the only added file in that comparison is `ops/staging/tools/package-lock.json`. The lockfile was fetched and structurally checked:
- lockfile version 3;
- exact root dependency and locked Wrangler version `4.177.0`;
- 101 package entries;
- every package entry has an integrity value and an HTTPS `registry.npmjs.org` resolved URL.

This satisfies the deployment script's static lockfile checks. A separate branch `ops/staging-tooling-only-2026-12-31` isolates only the six staging-tooling files from the broader release branch. Draft PR [#53](https://github.com/arash1762/nova-platform/pull/53) targets `integration/pilot-candidate`; GitHub Actions run [52975826684](https://github.com/arash1762/nova-platform/actions/runs/52975826684) passed: `npm ci --ignore-scripts` succeeded and the staging safety suite passed 129/129 (0 failed, 0 skipped). The first run exposed an invalid Node 22 directory-form test command; the workflow and README were corrected before the green run. This does **not** prove Wrangler dry-run, token authorization, or deployment succeeds. Those steps were not executed. The separate `Arash AI` account remains empty; do not treat green tooling CI as a completed staging deployment.

## Explicit non-actions

- No D1 writes, DDL, migrations, deletes, or data exports.
- No Worker deployment, settings changes, secret reads, or route/binding edits.
- No production changes.
- No customer-level data was queried or included in this report.
