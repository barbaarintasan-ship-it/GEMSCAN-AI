# Migration-Replay Drift — Root Cause & Repair Proposal

> ## ✅ RESOLUTION LOG — 2026-12-20
>
> Two **distinct** drifts existed; disambiguating them here:
>
> 1. **Production migration-history ID mismatch (RESOLVED 2026-12-20).** A `supabase migration list --remote` against production (`znqkzgswvhbkhxldbbld`) showed local files `0106`–`0158` + `0161` as **local-only**, while the same content was tracked on production under **55 timestamp-named rows** (`20260817…`–`20260929…`) — i.e. the Aug–Sep work was applied to prod under timestamp IDs but the repo renumbered it to sequential IDs. Schema presence was confirmed read-only (`geo.gis_layer_status` from 0106 and `public.consume_standard_scan` from 0161 both exist on prod). Fixed by **`supabase migration repair --status applied 0106…0158 0161 --remote`** (54 versions marked applied, **no SQL re-run**). Post-repair `migration list --remote` shows `0001`–`0162` matched on both sides. **`supabase db push` is now safe.** The 55 timestamp rows remain as harmless historical duplicates (remote-only; `db push` never reverts them) — intentionally left as-is.
>
> 2. **Preview-branch `MIGRATIONS_FAILED` (STILL OPEN).** The `auth.users` trigger-privilege issue analysed below is a *separate* problem affecting only Supabase preview branches, not production or the app. Unchanged by the 2026-12-20 repair. Still pending the Option 0 / Option A decision in §4.
>
> ---

**Status: PROPOSAL (for the branch issue in §2+). The production history mismatch is now RESOLVED — see the resolution log above.**
Prepared 2026-09-29 on branch `perf/boot-freeze`.

---

## 1. Verified facts (evidence, not hypothesis)

| # | Fact | How verified |
|---|------|--------------|
| F1 | The Supabase branch `main` is in state **`MIGRATIONS_FAILED`** (created 2026-07-12). | `list_branches` MCP against production `znqkzgswvhbkhxldbbld`. |
| F2 | `.github/workflows/ci.yml` **does not run migrations at all** (mobile tsc/eslint/jest, Deno edge checks, Android build only). The "Migrations: failed" signal is the **Supabase GitHub branching integration**, a separate system. | Read `.github/workflows/ci.yml`. |
| F3 | `CREATE TRIGGER ... ON auth.users` appears in **0001** (×2: `on_auth_user_created`, `on_auth_user_created_subscription`) and **0014** (×1: `on_auth_user_email_updated`). It does **not** appear in 0003. | `grep` over `supabase/migrations/*.sql`. |
| F4 | `auth.users` is owned by `supabase_auth_admin`. | `pg_tables` on production. |
| F5 | On production, role `postgres` **has** `TRIGGER` privilege on `auth.users` (`true`), even though `postgres` is **not** a member of `supabase_auth_admin` (`false`). | `has_table_privilege` / `pg_has_role` on production. |
| F6 | **No migration file** grants `TRIGGER`/privileges on `auth.users` to `postgres`. The production grant exists out-of-band (initial project setup), captured in no migration. | `grep` over all migrations. |
| F7 | Production has all 160 migrations applied and healthy; `0159`/`0160` verified present, all safety invariants hold. Therefore **the SQL itself is valid** against a properly-privileged database. | Phase-2 production verification. |

## 2. Root cause

A fresh Supabase branch provisions a **new** database. On that new DB, role `postgres` (the role the branch migration runner uses — F5 shows `current_user = postgres`) is **not** the owner of `auth.users` (owner is `supabase_auth_admin`, F4) and has **not** been granted `TRIGGER` on it, because that grant lives only on production out-of-band and is in no migration (F6). A non-owner without the privilege cannot create a trigger on the table, so the **first** `CREATE TRIGGER ... ON auth.users` — in **migration `0001`** — raises `insufficient_privilege`, and the branch lands in `MIGRATIONS_FAILED` (F1).

Production never hit this because `postgres` there already holds the privilege (F5), so the same statements succeed and are recorded as applied (F7).

### Correction to the existing runbook
`docs/HISTORICAL_INTELLIGENCE_PRODUCTION_ROLLOUT.md` §4 states the replay "fails at `0003` because the runner can't create the `auth.users` triggers in `0001`." The **first failing statement is in `0001` itself**, not `0003` — the `auth.users` triggers are defined in `0001` (and `0014`), and a privilege failure surfaces at the first one. The "fails at 0003" detail is **unverified and contradicted by file evidence**; the original branch-replay logs predate the 24-hour log-retention window and cannot be re-pulled to confirm the exact line, but the privilege mechanism (F3–F6) is dispositive.

## 3. Why a local reproduction was not run
`supabase db reset` on a local stack runs migrations as a **superuser-equivalent** role, which *can* create triggers on `auth.users` — so it would replay the **passing** path (as production did, F7), not the branch runner's **restricted-role** failure. Production's healthy applied state (F7) already proves the SQL is valid and the failure is environmental, so a local repro adds no signal beyond confirming the happy path. A faithful repro would require an actual Supabase preview branch (a cloud action). Byte-level confirmation of the exact failing line is available on request by re-triggering a branch and capturing its logs live (within the 24h window).

## 4. Options (safest → riskiest)

### Option 0 — Disable the branching integration if branches aren't used *(zero risk, recommended first decision)*
`ci.yml` gates code quality without branches (F2); production deploys via direct-apply (runbook Path A). If preview branches provide no workflow value, turning off the Supabase GitHub branching integration removes the perpetual `MIGRATIONS_FAILED` state at **zero risk** and touches no repo file. Fully reversible (re-enable any time).
- **Changes:** Supabase dashboard → Integrations → branching (config only, no repo/DB change).
- **Rollback:** re-enable the integration.

### Option A — Grant the privilege to branches at provisioning *(low risk; needs owner approval — touches roles)*
Make branches inherit what production already has (F5). Either (a) add `postgres` to `supabase_auth_admin` at the **project** level so branches inherit membership, or (b) have branch provisioning run a first-step grant as the owner. Note: a plain `0000_prereq.sql` doing `GRANT TRIGGER ON auth.users TO postgres` **will not work** on a branch, because the runner *is* `postgres`, which is neither owner nor superuser and cannot grant a privilege on a table it doesn't own — this option must be done at the project/role layer, not as a self-executed migration.
- **Changes:** project role/permission config (via dashboard/support). **No historical migration edits.**
- **Rollback:** revoke the added membership/grant.
- **Flag:** this is a permission change → explicit owner approval required (operating rule).

### Option B — Branches-only squashed baseline with privilege-tolerant guards *(medium risk; throwaway-tested)*
The **safe** version of the runbook's §4 squash: produce `supabase db dump` → `0000_baseline.sql`, and in that baseline wrap the `auth.users` trigger creation in an exception-swallowing `DO` block (a missing signup trigger on a throwaway branch is acceptable — branches test schema, not auth signup). Branch/preview/CI provisioning uses `0000_baseline` + data-loads + `0159`/`0160`.
- **Key safety difference from the runbook's plan:** production migration history and production `supabase_migrations.schema_migrations` (160 rows, healthy — F7) are **left exactly as-is**. We do **not** run `supabase migration repair` against production. Only branch provisioning consumes the baseline.
- **Changes:** new `supabase/migrations/0000_baseline.sql`; archive (do not delete/edit) `0001`–`0158` per the branch-provisioning strategy chosen.
- **Rollback:** delete the baseline, restore the migrations dir from git (history preserved).
- **Tests before rollout:** throwaway branch must reach `ACTIVE_HEALTHY` with `geo.mineral_occurrence = 159`; `ci.yml` still green; production tracking still 160 rows, unchanged.

### Option C (REJECTED without separate explicit approval) — Full baseline squash + production `migration repair`
The runbook's §4 as written rewrites production `schema_migrations` via `migration repair`. That is HIGH RISK (touches production tracking) and is explicitly out of scope here (operating rule: no migration-history repair in production without separate approval).

## 5. Recommendation
1. **Decide Option 0 first** — is Supabase branching actually part of the workflow? If not, disable it; the problem disappears at zero risk.
2. If branching is wanted, pursue **Option A** (cleanest — makes branches match production's real privilege state) with owner approval for the role change.
3. Use **Option B** only if A is not available, and only throwaway-tested, never touching production tracking.
4. Do **not** execute Option C without separate explicit approval.

## 6. Impact if left unfixed
None on production, the app, or deployments — production is healthy (F7) and deploys go via direct-apply. The only cost is that Supabase **preview branches / from-scratch CI replay do not work**, so schema changes can't be validated on a disposable branch before production. Non-urgent.
