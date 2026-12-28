# WastePlanner — working conventions

Waste management SaaS: Supabase backend, canvas-based bin-room layout and
Austroads swept-path tooling.

## Known deferrals / pre-launch gates

Deliberate omissions, not oversights. Each one blocks a specific milestone —
check this list before widening who can use the app.

| # | Gate | Blocks | Why it matters |
| --- | --- | --- | --- |
| 1 | **Org-level title block branding.** `WS_BRAND` in `index.html` is a hard-coded constant for Pro Waste Consultants. | Any **external organisation** exporting a sheet. | Every firm's drawings would go out branded Pro Waste Consultants. Needs a row per org, editable in-app. The gate is restated at the constant itself. |
| 2 | **Private repository.** | **Launch.** | **Decided 2026-08-24: staying public for now.** The org is on the **free** GitHub plan, where Pages cannot serve from a private repo — flipping visibility would take the live site down at the `CNAME`. A scan found nothing that requires secrecy: the Supabase JWT is the **anon** key (`"role":"anon"`) with RLS as the real boundary, and there is no `service_role` key, private key or API secret. So this is hygiene with a real cost attached. It closes by moving hosting or paying for a plan — not by flipping the switch. Do not re-investigate; the blocker is the plan, not the repo. |
| 3 | **No PITR — daily backups only.** | **Real customer data.** | **Confirmed 2026-08-24: point-in-time recovery is NOT enabled.** The project has daily backups, which sets a recovery point objective of **up to 24 hours** — a customer who spends a day on a layout can lose that day, and nothing in the app warns them. A restore has also still never been **rehearsed**, so the retention window and the restore path are both untested. And daily backups cover **Postgres only**: uploaded plan PDFs live in Supabase **Storage** (`PLANS_BUCKET`), which they do not include. A restore that brings back every `projects` row and no plan PDFs is a half-restore — every project would open pointing at a drawing that is gone. Decide the acceptable RPO before real customer data, then enable PITR or accept 24h in writing, back up Storage separately, and rehearse once end to end. |
| 6 | **Org-level custom equipment records.** The `equipment` table is one shared library. | Any **external organisation** placing equipment. | One firm's custom plant would appear in every other firm's picker and bin calculator. Needs org scoping on the table plus RLS, same shape as gate 1. |
| 10 | **Coming-soon launch gate.** `WP_COMING_SOON = true` in `index.html` closes the app to everyone but the PWC team (`profiles.is_staff`, the admin address, or a *confirmed* `@prowaste.au` address — `wpLaunchGateAllows`, pure) **and design-team members** (2026-10-19: an account on any `project_members` row, with a confirmed email — `wpLaunchGateTeamCheck` accepts pending invites first, then `showApp` re-runs the pure rule with `teamMember`). The auth screen shows "Coming soon"; a discreet *Team sign-in* link reveals sign-in only; sign-up and the `?check=wmp` anonymous entry are off; `showApp` signs any other account straight back out. The markup ships gated (`wp-cs` on `#auth-screen`), so it fails closed. The card's **Register interest** form writes to `public.waitlist` (`wpWaitlistClean` pure, `wpWaitlistSubmit`; `sql/2026-10-16-waitlist.sql`): anyone inserts, only `is_staff` reads, one row per email (a repeat reads as "already on the list"), a hidden spam-trap field writes nothing. A Database Webhook on `waitlist` INSERT → `crm-events` relays it as `waitlist_join`. **Client-side only, by decision (2026-10-16):** Supabase Auth still accepts sign-ups and anonymous sign-ins via the API — such an account still cannot get into the app through this page, and RLS guards the data. | **Launch.** | Launch day: set `WP_COMING_SOON = false`. If the hard lock is wanted before then, turn off *Allow new users to sign up* and *Allow anonymous sign-ins* in Supabase Auth. Tested by `tests/launch-gate.test.js`. |
| 11 | **Access tiers: run the migration + wire the leftovers.** `sql/2026-10-18-access-tiers.sql` (then `sql/2026-10-19-design-team-org-projects.sql`) must run before engagement, team invites and the manual subscriber grant work (until then the staff controls report it). `WP_FEE_PROPOSAL_URL` is `null`, so "Get a fee proposal" opens the in-app Engage modal rather than the prowaste.au form. Invite emails need the `project-invite` edge function **deployed** (Verify JWT on), and the Supabase *Invite user* email template edited to name the project (`{{ .Data.project_title }}`, `{{ .Data.inviter_name }}` — sample in the function's header). They go through Supabase Auth's own mailer, so the project's SMTP settings govern delivery. Invitees get past the coming-soon screen (gate 10's design-team rule). Open decisions left at their defaults: price unchanged; engaged access lasts until staff clear it; on-screen previews are not exports. | **Launch** of the tiers to outside users. | Without the SQL every staff action errors; without the email the invitee never hears about the project. |
| 12 | **Terms / Privacy v2.0: lawyer review outstanding.** The interim text (Version 2.0, 20 October 2026) is in `legal/terms.md` / `legal/privacy.md` and published. **Acceptance turned on 2026-10-20 by Lachy's decision, ahead of the lawyer's review** (a lawyer's change means a new version, a new notice and everyone accepts again): `publishedAt` is `2026-10-20` (invitations and seats asked at once). The notice email went to **5 accounts on 2026-10-20, effective 2026-11-20**, and `reacceptFrom` is `2026-11-20` — existing accounts are asked from that day. Still to do: set the Terms URL in Stripe › Settings › Business › Public details. The deployed `ai-extract` and `org-seats` functions are not in the repo, so "no prompt / response / document logging" is unverified for them (`ai-user` is in the repo and logs nothing). | **A changed version**, until it has its own notice 30 days ahead. | An existing user asked to re-accept before the notice period ends is the breach the 30 days exist to avoid. |
| 13 | **WMP setup assistant: deploy + Bedrock.** Phases 1–2 are built (text only). To go live: run `sql/2026-12-11-wmp-voice-setup.sql`, then `supabase functions deploy voice-agent` (Verify JWT on). It reuses the `ANTHROPIC_API_KEY` secret; `WMP_VOICE_MODEL_ID` optionally overrides the model. **It runs on Anthropic's own API for now (Lachy, 2026-12-11: "set up Claude first")**, so turns are processed outside Australia, like every other AI call in the app. Deployed and the purge scheduled 2026-12-15. Voice runs on the **browser's** speech for now (2026-12-15, Lachy: Claude stays the brain, AWS later) — Chrome/Edge send the audio to Google/Microsoft, so it is not Australian either. Still to do: Bedrock (`llm.mjs` only), Transcribe/Polly in Sydney (replace `wvsEarsBrowser` / `wvsMouthBrowser` only), an AWS Budgets alert. | **Data residency claims** for the assistant; **voice**. | The brief's "data stays in Australia" only holds once `WMP_VOICE_PROVIDER=bedrock` is built and set — `llm.mjs` refuses `bedrock` rather than silently using the Anthropic API. |
| 9 | **ai-user anonymous allowance.** The `?check=wmp` entry hands the checker an `is_anonymous` session token; the ai-user edge function (not in this repo) must grant such tokens exactly ONE lifetime `compliance` run and refuse every other tool tag. Also: "Allow anonymous sign-ins" must be ON in Supabase Auth (off = graceful signup-first fallback, but the offer stops being "no account needed"). | **Pointing the planner landing page at real traffic.** | Until verified, an anonymous check either fails server-side or draws from an unintended allowance bucket. Client + DB fences are done (`sql/2026-09-12-anon-compliance-entry.sql`); this is the last leg. |

**Closed:** Cross-device plan freshness (gate 4). Every stored plan carries a
**revision stamp** — SHA-256 of the bytes (`wpPlanRev`) — on the project record
(`app_data.pdf_rev`, and `app_data.stage_plans[stage].pdf_rev` for stage
plans), and `loadProjectPdf` refetches when the cache's stamp differs
(`wpPlanCacheStale`, pure). It is in `app_data`, not a column, on purpose: the
upsert would fail on every device until a column migration ran, and nothing
queries by revision. The name check stays only for records that predate the
stamp. See "Plans: replace, stage slots, revision".

**Closed:** Swept-path title block panel (gate 5). `wsSheetVehPanel` renders the
bottom-centre card when the swept layer is on and paths exist: the D2 side
elevation (schematic, operating envelope on) beside DB-sourced vehicle data,
with the vehicle's `source` stated on the drawing — a contractor's truck must
never read as a design standard. Layer off → the export is unchanged.

**Closed:** Stripe test mode (gate 8). `stripeInstance` is built from a hard-coded
`pk_test_…` publishable key, and that is **deliberate until launch** — not an
oversight and not a leak (publishable keys are public by design). It is recorded
here rather than dropped because the failure mode is silent: in test mode checkout
*succeeds* and no money arrives. **Swapping to the live publishable key, and
confirming the server side is on live secrets, is a launch-day step.**

**Closed:** `equipment.streams` (gate 7). The column is migrated, the admin table
edits it, and placement assigns from it. `inferStreams()` in the calculator is now
a fallback for rows that predate the column — not the live path. Do not reintroduce
inference anywhere: stream association decides bin counts on issued drawings.

**Bin types are a curated list by design — the equipment library is that list.**
A bin schedule is only defensible if every container maps to a real collectable
product, so there is no free-text custom-bin path in any tool and none is
planned. What changed (2026-09-13): the list is no longer a constant compiled
into the calculator; it is the library's `item_kind = 'Bin'` records, curated in
the admin table (see "Bin calculator" below). Adding a size means adding a
library record. Custom *equipment* is gate 6.

Unknown branding fields (`abn`, `address`, `phone`, `email`) are intentionally
**blank**, and the title block omits blank lines rather than printing them. An ABN
and street address are legal identifiers on an issued drawing — they get entered
by someone who knows them, never guessed.

## Architecture

**Single file.** `index.html` is the entire application — markup, styles, and all
JavaScript in inline `<script>` blocks. There is no build step, no bundler, and no
module system. Deploys are a static file push (GitHub Pages, `CNAME` at the root).

Consequences to keep in mind:

- A syntax error anywhere in a `<script>` block kills **every** declaration in that
  block at parse time, with no error surfaced outside the console. `npm test`
  parses every block for exactly this reason.
- Declaration order matters. Top-level `const`/`let` are in TDZ until evaluated;
  function declarations hoist within their own block only. Blocks do not see each
  other's `const`/`let` unless assigned to `window`.
- Do not split `index.html` into modules or add a bundler without an explicit
  decision to change the deployment model.

## Where state lives (standing rule)

**localStorage is only for trivial per-device UI state** — a remembered tab, a
collapsed panel, an unsent draft, viewport/zoom position. (The chosen org
workspace used to be listed here; since 2026-10-27 it is the **account's**
choice — auth user metadata `wp_org_ctx`, `wpOrgCtxPick` pure — so a phone
and a laptop open on the same project list. The Projects header carries a
switcher (`#proj-workspace`) beside the account chip's hover one, because a
phone has no hover. Tested in `tests/workspace-sync.test.js`.) **Anything that is user-created content, shared configuration, a team
standard, or billing/audit-relevant lives in Supabase**, scoped to the
organisation (`org_id`) or to the user where genuinely personal
(`org_id null` + `user_id`, the split the `projects` table uses). When in
doubt, it goes server-side. *"Add a shared table as a follow-up"* is not an
acceptable reason to ship content in localStorage first — it manufactures a
migration instead of avoiding one, and it is how WMP text presets briefly
ended up per-device (fixed 2026-09-16: `wmp_text_presets`).

**What follows a project to another device (2026-10-27).** `saveProjectToDB`
sends, in `app_data`: the summary, docs, plans, stages, the Design canvas
(`ws`), and now the WMP draft (`wmp`), the bin schedule with its room figures,
presentation and residential method (`schedule` / `scheduleTs` /
`calc_rooms` / `presentation` / `residential_method`) and the title block
settings (`sheet`). Each carries its own stamp and loading keeps the newer
copy (`wpCloudNewer`, pure; `ws` and `sheet` by `ts`). The WMP cover photo and
site figure go to the plans bucket at `<owner>/<project>/wmp/cover|sitefig`
(`wmpgImgCloudPut` / `Get` / `Del`; IndexedDB stays the local copy). The
calculator's schedule is saved at once; the canvas and WMP draft are also
sent when the page is hidden or closed (`wsFlushOnLeave`). On load,
`wpLocalReconcile` (pure) drops cached projects seen in the cloud before and
now missing (deleted elsewhere, access ended) and uploads ones this account
created that never reached it — never a project with no recorded owner, and
only inside the workspace the load covered. `renderProjects` never lists
another account's cached project (`pw_projects` is per browser, not per
account). Still device-only: compliance checker results.

Confirmed 2026-09-16: **projects are server-authoritative.** `loadProjectsFromDB`
merges cloud rows over the `pw_projects` cache (a cache, not a store), and
the free-project cap reads `profiles.projects_created`, a monotonic counter
kept by trigger (`sql/2026-09-07-free-tier-enforcement.sql`) — clearing the
browser cannot reset it.

## Access tiers: Free · Pro Waste project · Subscriber (2026-10-18)

Resolved in this order — subscriber → engaged project → free — by ONE rule:
`wp_entitlements(project)` in `sql/2026-10-18-access-tiers.sql` on the
server, mirrored by `wpEntitlementsResolve` (pure) in `index.html`;
`tests/access-tiers.test.js` pins the two.

- **Free** (tier `none`): one project, every tool in-app, **no exports**, the
  existing free AI limits. **Subscriber**: a paid tier (`standard`,
  `founding`, `council_paid`) or staff — unlimited projects and exports, paid
  AI limits. **Pro Waste project**: `projects.pwc_engaged` — exports on that
  project for its owner and invited design team, the subscriber AI limits
  on that project (2026-10-20), and it does not use the owner's free slot (`profiles.projects_engaged`, monotonic like
  `projects_created`; slots used = created − engaged).
- **WMPs stay PWC-prepared at every level.** Non-staff see *Get your WMP
  prepared by Pro Waste*; the generator is staff-only as before.
- **Every export asks `wpExportGate(kind, projectId)` before it writes a
  file** — refused → the upgrade modal and `export_blocked`. Design-workspace
  exports go through `wsExportAllowed` (fails closed). The sandboxed tool
  iframes (swept path, health check, compliance checker) carry `wpExpGate`:
  they refuse until the platform pushes `wp-export-ent`, and a refusal asks
  the platform (`wp-export-blocked` → `wp-export-go` or the modal), so a
  missed push never silently allows. A new export path must call the gate.
- **What the server can enforce**: the project cap, the read-only rule and
  engagement itself are triggers/RPCs. Exports are rendered in the browser
  from data the user can already read, so there is no endpoint to refuse;
  the export refusal is the client asking the rule. Hard enforcement would
  need server-side rendering — known, accepted.
- **Engagement is staff-only**: `wp_set_engagement` (staff-checked RPC) and a
  trigger that keeps client writes off the columns. Staff toggle it in
  project detail (`projSetEngaged`). Ending it leaves the project
  **read-only** for non-subscribers (`trg_wp_ended_read_only`; the client
  does not send the save) — never deleted.
- **Design team**: `project_members`, invited by email by the owner of an
  engaged project, accepted on sign-in to a **confirmed** email
  (`wp_accept_project_invites`). Members see that project only. On an
  **organisation** project any member of that org manages the team, not
  just its creator (`wp_project_team_manager`,
  `sql/2026-10-19-design-team-org-projects.sql`). `p.shared` means "loaded
  because of a team membership or staff access" (`sharedIds`), and a shared
  org project lists in the personal context. The
  invitation email is the `project-invite` edge function, called by the app
  with the new row's id: Supabase Auth's *Invite user* email for a new
  address (project + inviter in the user metadata), a sign-in link for an
  existing account. Only the row's inviter (or staff) can trigger it, once
  per row (`notified_at`); a failed send is stated and the invite stands.
  Never email an address taken from client input or an `events` row. A project not
  owned by the signed-in user is `p.shared`: saved with `update`, never
  `upsert`, and its plans/documents live in the **owner's** storage folder
  (`wpProjectStorageUid`; storage policies in the same SQL). Staff see every
  engaged project in their list, which is how the WMP generator reads a
  client's own project data.
- **Manual subscriber grant** (Stripe stays in test mode): Admin › users ›
  *Grant subscriber* → `wp_staff_set_subscriber` (tier `standard`,
  `tier_source 'manual'`); never touches a Stripe-billed account.
- The three one-line descriptions are `WP_TIER_LINES`, repeated verbatim on
  the pricing page (a test compares them).

## AI: one service, limits by level (2026-10-20)

Every account level runs AI on PWC's own key through the `ai-user` edge
function; **there is no bring-your-own-key path** (removed from the plan
upload, the new-project modal, the workspace and the compliance iframe; a
key left in `localStorage.pw_api_key` is cleared on load). Signed out → the
sign-up prompt. Levels: free = a one-time trial of each tool; subscriber,
staff and a **Pro Waste project** (owner and design team) = the paid limits
(10 per tool per day). `wpEntitlementsResolve`'s `aiTier` says which, and
`sql/2026-10-20-engaged-ai.sql` makes the server agree (`wp_entitlements`
redefined with only that line changed, plus `wp_ai_tier(project)`, run as
the caller). The app sends the open project as `?project=` on the ai-user
URL (`wpAiUserUrl`; the checker iframe gets the same URL).
`supabase/functions/ai-user` (source recorded 2026-10-20) asks `wp_ai_tier`
with the user's token when the account's own plan is the free trial, and
switches to the paid limits only on an explicit `'paid'`; an error or a
missing RPC leaves the account on its own plan. Usage on an engaged project
counts in the same per-user `consume_ai_call` rows, so it also uses up that
user's own free trial of the tool. Terms 6.1A states the rule. Tested in
`tests/access-tiers.test.js` §7.

## Account deletion and billing self-service (2026-10-19)

- **Each person deletes their own account** — Account Settings › *Delete my
  account…* (`wpDeleteAccountOpen` / `wpDeleteAccount`) → the
  `delete-account` edge function. An org admin never deletes someone else;
  they remove the member from the org, and that person keeps their login.
- The function refuses first, then acts: typed email must match; the **only
  admin of an org with other members** is refused (the `leaveOrg` rule); a
  personal Stripe subscription is **cancelled before any data changes**.
- Projects sort three ways: **org projects stay with the org** (ownership to
  another member, an admin first); **Pro Waste-engaged projects are kept for
  PWC's records** (ownership to `engaged_by`); every other personal project
  is deleted with **only its own files** — never the whole storage folder,
  because org and engaged plans live in the uploader's folder too. Ownership
  is handed over before `auth.admin.deleteUser`, so no foreign key can take a
  kept project with the login. Invite cleanup matches emails exactly (`eq`,
  never `ilike` — `_` is a wildcard).
- Grants: `sql/2026-10-19-delete-account.sql` (this project's tables do not
  grant `service_role` by default). Privacy policy (both copies) states what
  is kept.
- **Cancel / change plan** is Stripe's Customer Portal (`customer-portal`
  function, source recorded in the repo). Cancelling keeps the account (the
  webhook drops it to the free plan). Plan switching appears only when enabled
  in Stripe › Settings › Billing › Customer portal. Seat members' billing is
  their org admin's.

## Generation rates: one source of truth (2026-10-19)

WastePlanner's `res_rates` / `com_rates` / `councils` tables are the ONLY
place rates and council lists are edited. `waste_rates.json` on R2 is built
from them and read by the free calculator on go.wasteplanner.au (and the
prowaste.au embed), the in-app calculator and the WMP generator.

- **⬆ Publish rates to calculator** (Admin › Council & state database,
  `rdbPublish`) calls the `publish-rates` edge function: staff only, reads
  run as the caller (no service key), build + validate in
  `supabase/functions/publish-rates/rates.mjs` (pure, shared with the backup
  script and the tests), then live file → `waste_rates.prev.json`, new file →
  `waste_rates.json` (`application/json`, `no-cache`). Any validation error
  → 422 listing every error, nothing written (`rdbPublishReport`).
- **The JSON shape is fixed** — `{ version, PROFILES, COUNCIL_PROFILES,
  COUNCILS, USES }`. Ask Lachy before changing it. `USES` and a council
  profile's `comList` were added by Lachy's decision (2026-10-19) — see
  "Per-council commercial lists" below; a reader that ignores them still
  works, and a file without `USES` still validates. A council profile's
  **`resMethod`** (2026-10-20, Lachy) is `{ type: "table", source, min,
  max }` from that council's **live** `waste_meta` residential method
  (`resMethodSummary`, pure; drafts and state-level tables are not
  published, the latter reported in `skipped`; a failed `waste_meta` read
  is reported and does not block the publish). The landing page's
  `resTableOf` / `resTableNote` then shows a note for that council's
  dwellings — the table, its bands, talk to council past the top band,
  ask Pro Waste — instead of rate-based residential bins; commercial is
  unchanged. The backup script reports a page without `resTableOf`.
- **Draft councils never reach the free calculator.** `councils.published`
  (`sql/2026-10-19-publish-rates.sql`: existing rows backfilled `true`, new
  ones default `false`), toggled by *Listed on the free calculator* on the
  Scope bar. Rates under a draft or unknown council are left out of
  `waste_rates.json` and listed in the reply's `skipped`.
- **WastePlanner's own copy includes drafts (2026-11-29, Lachy).** The same
  publish writes `waste_rates.app.json`: the same build with every council
  listed (same shape, same validation, same version; no removal guard — no
  ad link points at it), after the public file. The in-app calculator
  (`RATES_APP_URL`, optional so the landing page's copy of
  `loadRemoteRatesIfConfigured` keeps reading only `RATES_URL`) and every
  parent reader (`wpRatesFetch`: council list, WMP generator) read it first
  and fall back to the public file. The report names the draft councils
  that went to the app only (`rdbPublishAppLine`). It is on the same public
  bucket, so a draft's rates are readable by anyone with the URL.
- **Dropping a council from the live file needs a person.** The function
  diffs against the live file and refuses (409) until the exact values are
  confirmed (`confirm_removed`). Council `value`s are the `?council=` in ad
  links: never rename one that is live.
- `streams` is derived (GW, REC, plus ORG/GLS once any state figure is
  above zero); a council whose figures add one lists the union, because
  `deepMerge` replaces arrays. `COMM_META` (label, measure, days; `COMM_KEYS`
  is its keys) and `COM_UNITS` mirror the calculator's `COMM` and `weeklyL`,
  and the admin's `RDB_COM_UNITS` mirrors `COM_UNITS` — pinned by tests. `L/Week/100m2` is
  allowed (the built-ins use it). A `com_uses` code that differs from the
  calculator's key gets a `USE_ALIASES` pair, never a rename.
- **The landing page's source is `landing/index.html.txt`** (2026-11-30).
  `.txt` on purpose: this repo IS the wasteplanner.au site, so an `.html`
  copy would be served live at `/landing/` with the Google Ads tag on it.
  The deployed copy is Cloudflare's (Workers static assets
  `wasteplanner-landing`, uploaded by hand as `index.html`) — edit the repo
  copy, then upload it renamed. `tests/landing-page.test.js` holds it to
  the calculator's rules: `ownComList` byte for byte, the state-fallback
  picker (`comFallback`, `comOptions`), the public file only (never
  `waste_rates.app.json`), every script parses.
- **Offline backup**: `node scripts/landing-rates-backup.mjs --page <landing
  index.html> [--rates file | --url …]` writes `landing-build/index.html`
  for a manual Cloudflare upload. It merges the way the page does at run
  time (published state/key replaces, councils are added, never removed),
  adds every `USES` entry the page's `COMM` lacks (`addUses`, built-ins
  untouched), refuses an export that fails validation or carries a use
  neither `COMM` nor `USES` describes, reports a page without the runtime
  readers (`applyRemoteUses` / `ownComList`), and checks every `<script>`
  still parses.
- **No auto-publish on save or extraction**: extraction writes rates
  straight into the tables, so a publish is the review step.

### Per-council commercial lists and typed-in uses (2026-10-19)

Each state has its own commercial list (its `com_rates` rows with no
council). A council can have its **own** list, which replaces the state's.
The residential table is unchanged. Tested in `tests/publish-rates.test.js`
and `tests/council-pipeline.test.js`.

- **`councils.com_own`** (`sql/2026-10-19-council-commercial-lists.sql`,
  default `false`, every existing council `false`). When it is on and the
  council has rows, the publish marks its profile `comList: "own"`. A use
  the council rates then takes the council's figures **only** (never mixed
  stream by stream with the state's); a use it does **not** rate falls back
  to the state's figure and says so (2026-11-29, Lachy — it used to have no
  rate): the calculator's `ownComList` + `comFallbackSet` (a results note
  per use), the WMP's `wmpgComRatesFor` (`src: 'state'`, stated under the
  2.2 table).
- **The calculator's use picker** (`comRowHtml`): *Rated for <council>*,
  then *<ST> state defaults — no <council> rate*, and nothing else — a use
  with no rate in the chosen state or council (another state's use) is not
  offered, except a row's own saved use (kept under *No published rate
  here*, never swapped). A scope with no rates at all lists every use. When it is off,
  the council's rows are overrides on the state list, as before. Randwick
  and Whittlesea were entered that way, so the default must stay off. A
  council with no commercial rows uses the state list in both cases.
- **Admin › Commercial rates** shows only the selected scope's rows, with a
  note saying which list applies. *Council's own commercial list* sets the
  flag (`rdbSetComOwn`). *⧉ Start from the <state> list* copies the state
  rows to edit (`rdbComCopyState`; saving marks the list as the council's
  own). ✕ removes one rate and *✕ use* removes a whole use. The unit is a
  select over `RDB_COM_UNITS`.
- **Typed-in uses**: *+ type a new use…* takes a name, the measure it is
  counted in and its usual days a week (`rdbComTypedUse` → `com_uses`, plus
  the new `metric` / `default_days` columns). The publish describes every
  use a rate names under `USES` (`{label, metric, defaultDays}`): a
  `com_uses` value first, then `COMM_META`, then the rate's unit
  (`metricForUnit`). A use in neither `COMM` nor `com_uses` is still
  skipped and named.
- **Readers follow the file, not their own copy.** The calculator's
  `applyRemoteUses` adds `USES` entries to `COMM` every time the file loads
  (built-ins are never replaced). A saved project's use the page does not
  know yet is kept under a placeholder (`comUseKeep`), never swapped for
  another use. The picker lists the uses the scope rates first. The WMP's
  `wpComUsesMerge` does the same for `WMPG_COM_USES`. **The
  go.wasteplanner.au page needs `applyRemoteUses`, `comUseKeep`,
  `ownComList` and the one-line hooks (`loadRemoteRatesIfConfigured`,
  `getActiveProfile`, `restoreRooms`) copied in once.** After that, new uses
  and council lists reach it on every publish with no code change. The
  backup script reports a page that lacks them.
- **Extraction syncs the council's commercial list to its guideline**
  (Lachy: "AI applies directly"). `crqExtract` calls
  `crqWriteRates(…, { sync: true, cleanRead })`, and `crqComSyncApply`
  applies `crqComSyncPlan` (pure):
  - a premises the guideline names and the list lacks becomes a new use
    (`crqNewUse`: its own name, the measure its unit implies; a variant on
    another basis says its basis, e.g. "Hotel / motel (per m²)");
  - a changed figure is **updated**;
  - the list is marked the council's own;
  - a rate the guideline no longer gives is **removed**, but only after a
    **complete read**: no sweep error, no row the manifest saw and the
    transcription missed, no length cap hit. A use the run read but could
    not place (a combined figure, a contested cell) keeps its rows;
  - a complete read that finds no commercial rate at all clears the
    council's list, so the state list applies;
  - **guard (2026-11-02):** removing and clearing happen only when this
    document is the council's **only** document on record
    (`crqComSyncMayDelete`, pure). Rates carry no record of which document
    they came from, so with any other document or version on record (a
    separate commercial guideline, an appendix, an earlier upload) the read
    adds and updates only. It names what it kept and says to remove a
    dropped rate by hand. A count that fails is treated as "other
    documents".

  Residential stays add-only. *⇩ Pull rates from guideline* stays add-only
  for both. Guardrail 1 (combined figures are never split) is unchanged.
- **To go live**: run the SQL; set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
  `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` as function secrets; `supabase
  functions deploy publish-rates` (Verify JWT on). It replaces the deployed
  function of the same name, whose source was never in the repo.

## Terms, Privacy and the design-aid notice (2026-10-20)

Tested in `tests/legal.test.js`.

- **One source of truth: `legal/`.**
  - The text is `legal/terms.md` and `legal/privacy.md`, and nowhere else in
    the repo. `index.html` holds no legal text: the old `LEGAL_DOCS` modal is
    gone, and `showLegal()` opens the pages.
  - The versions and effective dates are `legal/versions.json`, together with
    `publishedAt` and `reacceptFrom`.
  - A document may state its own date and version under its heading (v2.0
    does: "Last updated: … · Version 2.0"). The page then styles that line
    as the meta line instead of adding its own, and a test pins it to
    `versions.json`, so the two cannot drift.
- **The pages render the Markdown.** `terms.html` and `privacy.html` are
  shells: `legal/page.js` reads `versions.json`, fetches the `.md` and renders
  it with `legal/md.js`, then writes "Version X · Effective <date>" under the
  heading.
  - `md.js` is our own small renderer, not a CDN library, so the Terms page
    can't go blank when a CDN does. It escapes every character, so the Markdown
    can never inject markup, and it is tested.
  - `/terms` and `/privacy` work too. GitHub Pages serves `terms.html` for
    `/terms`, or redirects to the `terms/` folder, whose `index.html` forwards
    to `terms.html`. Either way the reader lands on the one page.
  - `.nojekyll` is required: GitHub Pages' Jekyll would convert `legal/*.md`
    into HTML and stop serving the raw files the pages fetch.
- **The app reads the versions, never hard-codes them.** `wpLegalLoad()`
  fetches `legal/versions.json` once into `window.WP_LEGAL`.
  - Both sign-up paths, and `handleSignupToPay` before any payment, refuse
    when it cannot load, rather than record an unknown version.
  - The `legal-notice` function reads the **published** file from the live
    site.
- **Contact address shown to users is `info@prowaste.au`.** `ADMIN_EMAIL`
  is an identity check, not shown to users, and stays as it is.
- **Sign-up**: the unticked `#signup-terms` box links both pages in a new
  tab. Both sign-up paths refuse without it. The agreed versions ride the
  auth metadata (`wpLegalSignupMeta`), and `wpLegalRecord('signup')` records
  them.
- **The record is server-side only.** `wp_accept_terms` (SECURITY DEFINER)
  sets `profiles.terms_version`, `privacy_version` and `terms_accepted_at`
  with the server's `now()`, and appends to `legal_acceptances`. A trigger
  discards any direct client write to the three columns, the same guard
  `projects_created` has (`sql/2026-10-20-legal-acceptance.sql`).
- **Re-acceptance** is `wpLegalNeeds` (pure). It runs from `showApp`, so it
  covers every way into the app:
  - an account on the current versions → nothing;
  - an account whose box was ticked but not yet recorded → recorded, no modal;
  - on or after `reacceptFrom` (a Melbourne day) → the blocking modal
    `wpLegalModal`: no click-away, accept is disabled until ticked, the only
    other way out is signing out;
  - an account created on or after `publishedAt` that never ticked a box
    (an invitation) → asked at once.

  If the RPC is missing on the server, the user is not locked out; the
  failure is logged to the console for that session only.
- **Who is asked, by way in** (2026-10-20): a free sign-up and a pay-first
  sign-up tick the box; an invitation or an org seat is asked at once
  (`publishedAt`); an **existing account that subscribes** accepts first
  (`wpLegalBeforeSubscribe` in `handlePayment`, a cancellable `'subscribe'`
  modal, before the card is touched); every other existing account is asked
  from `reacceptFrom`. The anonymous checker is never asked — it signs up
  through the box before anything is kept. `wpLegalModal` resolves `true`
  when accepted, `false` when left.
- **The notice email is `supabase/functions/legal-notice`.** It goes through
  Resend, is staff only, and is a **dry run by default**.
  - Sending needs `confirm: "SEND <count> <date>"` from the dry run.
  - The effective date must be at least 30 days out (`checkEffectiveDate`).
  - `legal_notice_log` allows one send per version.
  - It logs nothing about recipients.
  - The wording lives in `notice.mjs` (pure), and is a draft until Lachy
    approves it.
  - The versions it announces are the live site's `legal/versions.json`.
  - **Admin › Users › Terms & Privacy update notice** is its front end
    (`lgnPreview` dry run with the exact email in a sandboxed frame,
    `lgnSend` with the typed phrase; the function holds every rule).
- **"Design aid only — verify before submission"** is `wpDesignAid()`.
  Inside the compliance and swept iframes it is `WP_DESIGN_AID`, pinned to
  the same words. It appears:
  - beside the checker results;
  - beside every AI-extraction result and message (`.wp-aid`);
  - in the footer of the sheet PDF (`wsSheetBottomText`), every DXF
    (`wsDXFNoticeEntity`, layer `WP-NOTES`, ASCII), the PNG snapshots, the
    issued package (every page), WMP print, the generic and template WMP
    .docx (`wpDocxStampAid`: every footer part, else a closing paragraph),
    the advice memo, and the checker's report and RFI.

  Deliberately not on: the council's own Central Coast form (a statutory
  AcroForm is never stamped) and the Cost / Health Check PDF (off the nav,
  not a design deliverable).

## Email links (invitation · sign-in link · password reset)

The Supabase client runs with `detectSessionInUrl: false`, so the app reads
emailed links itself: `wpAuthLinkConsume` (at boot, before the session is
read) parses the hash with `wpAuthLinkParse` (pure), strips it from the
address bar, then `setSession`; an `#error=` link (used or expired) is stated
on the sign-in screen. A first visit from an invitation has no profile row,
so `wpEnsureProfile` writes one (`tier: 'none'`, as signup does). After a
`recovery` or `invite` link, `wpSetPasswordPrompt` asks for a password (and,
for an invitation, a name) once the app is showing. Before 2026-10-19 none of
this existed: reset links landed and signed nobody in.

## Supabase

- **The client binding is `sb`.** Always `sb.from(...)`, `sb.auth`, `sb.rpc(...)`.
  Never `supabase.` or `client.` — `supabase` is the CDN global and is used once,
  at `const sb = createClient(...)`, and nowhere else. `sb` is a lexical `const`,
  **not** `window.sb`; guard cross-block access with
  `if (typeof sb === 'undefined' || !sb) return;`.
  Enforced by a test in `tests/syntax.test.js`.
- **New tables need table-level `GRANT`s, not just RLS.** RLS policies filter rows;
  they do not confer table privileges. A table with perfect policies and no
  `GRANT SELECT, INSERT, UPDATE, DELETE ON <table> TO anon, authenticated;` returns
  permission-denied. Ship both, every time.
- The vehicle library reads the `contractors` table (`include_in_swept = true`) and
  merges over the `WS_VEH` built-in presets. Built-ins are the offline fallback —
  keep them working so the swept tool never hard-fails on a DB outage.

## Anonymous compliance entry (planner landing page)

"Everything inside WastePlanner requires a free account" has exactly **one
scoped exception**: the planner landing page's `?check=wmp` entry opens the
compliance checker in an anonymous session for **one** free WMP check. The
result shows in full — the result itself is never gated — and *any* further
action (second check, export, submit, engage, navigating anywhere else)
raises the signup gate. Do not widen this to any other tool or entry point;
the rule and its exception are restated at the `ANONYMOUS MODE: ONE SCOPED
EXCEPTION` section in `index.html`.

How it hangs together (tested by `tests/anon-entry.test.js`):

- **The guest is a real Supabase `is_anonymous` user** (`signInAnonymously`),
  so the ai-user edge function can enforce a one-run allowance on a
  verifiable token, and RLS treats it as `authenticated`. The session boot
  routes `is_anonymous` sessions into the checker and **never** into the app
  proper. DB fences: `sql/2026-09-12-anon-compliance-entry.sql` (anonymous
  JWTs cannot write projects or profiles; events stay open for the funnel).
  Anonymous sign-ins must be ON in Supabase Auth settings — if the call
  fails, the entry falls back to signup-first instead of breaking.
- **`showScreen` is the wall**: in anon mode every screen except
  `compliance` routes to `wpAnonGate()`. The hidden nav rail
  (`body.wp-anon`) is cosmetics on top, not the enforcement.
- **One check per device** is `wp_anon_check_used` in localStorage plus the
  persisted anon session; the server allowance is the real meter. Clearing
  storage leaks a fresh check — accepted, this is lead gen, not metering.
- **Claim-on-signup is ONE shared mechanism** (`wpClaimPark` / `wpClaimApply`
  in `index.html`), parameterised by kind: the bin-calc handoff parks
  `calc`, the checker parks `compliance` (result JSON in the claim store,
  WMP bytes under the temp IDB key `doc:anon:check`). A future entry point
  adds a kind and an applier — never a parallel bespoke store. Applying the
  compliance claim creates the project with `complianceRuns: 1` (the
  anonymous run **is** the project's first check, so every free path tops
  out at the same two checks) and re-renders the exact stored result via the
  checker's `restoreScan()` — nothing re-runs, nothing double-counts
  (`state.restoring` suppresses the `wp-scan-done` report).
- **Attribution**: the landing page carries its own `utm_*` params; the
  existing first-touch capture and `signup_source` stamping cover it. The
  funnel events are `anon_check_entry`, `anon_check_run`, `anon_gate_shown`,
  `anon_banner_signup`, `compliance_claim_applied`.

## Canvas geometry

- **All geometry is in canvas pixels; `mpp` converts.** `wsSweptMpp()` returns
  metres per canvas pixel, derived from the scale selector, the paper-size
  selector, and the canvas width. It returns `null` when the workspace scale is not
  set — every caller must handle that, and the established fallback is
  `wsSweptMpp() || 0.05` with the result flagged as estimated in the UI.
- Convert metres to pixels at the point of use (`v.wb / mpp`), never store pixel
  values that outlive a scale change.
- Vehicle kinematics follow Austroads AP-G34-23 §3.5. `minR` is the **kerb-to-kerb**
  radius (outer front *wheel*) and `rww` is **wall-to-wall** (outer front *body
  corner*); `rww` takes precedence when present. `wsRearAxleRadius()` back-solves
  the rear-axle radius from whichever is given — do not treat `minR` as a rear-axle
  radius, which is the bug that understeered every vehicle before the current model.
- `wsCalibrationNumbers()` is the closed-form reference. Kerb ⌀ is an *identity*
  (`2 × minR`), so any drift there is a model regression, not rounding.

## SVG layers

Overlay content lives in fixed layer groups, in this stacking order:

```
ws-layer-dxf · ws-layer-binroom · ws-layer-waste · ws-layer-markups · ws-layer-swept · ws-layer-dims
```

Render each concern into its own group — never mix content across layers, and never
create ad-hoc groups outside this set. Layer visibility toggles key off these ids.

## Labels

Annotation text scales with the drawing, not the viewport. Multiply font sizes and
label offsets by **`wsLblF()`**, which returns `0.026 / mpp` clamped to `[0.5, 3]`
(1.0 at roughly 1:100). Hard-coded `font-size` on annotation text is a bug: it makes
labels illegible at 1:500 and cartoonish on detail plans.

## Tests

`npm test` runs the Node test suite in `tests/`.

| File | Covers |
| --- | --- |
| `tests/extract.js` | Extraction harness + DOM stub (not a test file) |
| `tests/rs-planner.test.js` | `wsRsPlan` Reeds-Shepp property test, 10,000 random poses |
| `tests/ackermann.test.js` | Ackermann calibration against published turning circles |
| `tests/refine-pos.test.js` | `wsRefinePos` curvature, length, gear-flag invariants |
| `tests/layout-rooms.test.js` | Room containment tagging and schedule reconciliation |
| `tests/room-edit.test.js` | Room vertex/drag operations, chip placement and visibility |
| `tests/sheet-export.test.js` | Sheet scale selection, card layout, legend content |
| `tests/layout-polish.test.js` | Shift-snap maths, room dimensions, door geometry, selection |
| `tests/reconcile-equipment.test.js` | Compaction maths, invariants, snapshot, WMP obligations |
| `tests/provision-zones.test.js` | Provision streams, zone types, and their four UI surfaces |
| `tests/vehicle-profile.test.js` | D2 side-elevation module: axle positions, defaults, SVG output; D3 panel gating |
| `tests/anon-entry.test.js` | Anonymous compliance entry, shared claim store, signup gate |
| `tests/bin-library.test.js` | Calculator bin selection: library sizes, collection method, council schedule; kerb cadence |
| `tests/residential-method.test.js` | Residential method types: stepped-table lookup, review gate, state fallback |
| `tests/wmp-generator.test.js` | WMP generator: title, guideline auto-load, assembled narrative, polish guard, override provenance, text-library conditions and presets |
| `tests/wmp-commercial.test.js` | WMP generator commercial rooms: `weeklyL` / `SPLIT_DEFS` / `applySplits` / `COMM` mirrors pinned to the calculator, the 30-apartment + café + office acceptance figures, hydration, residential invariance, template re-homing, Job No. |
| `tests/plan-slots.test.js` | Plan slots: legacy occupancy keys, per-stage slots (staff), revision freshness, stage park/draft, replace note, wiring conventions |
| `tests/cd-stages.test.js` | Site preparation & construction stages: the Terrigal fixture, estimator rules, overrides, prefill, appendix renderers, the Central Coast form map and fill (pdf-lib test skips when not installed) |
| `tests/commercial-mix.test.js` | Commercial mix: AI extraction mapping (`wpComFromExtract`), project-page editor, summary ↔ calculator reconcile |
| `tests/project-title.test.js` | Optional project name / required address: display title fallback, create validation, summary edits synced to the cloud |
| `tests/access-tiers.test.js` | Access tiers: entitlement rule, free slots + engaged credit, every export gated (parent + iframes), engagement + design team, the SQL mirror, copy and events |
| `tests/delete-account.test.js` | Account deletion: own account only, refusals and subscription cancel before any change, org/engaged projects kept, only the deleted projects' files removed |
| `tests/chute-receivers.test.js` | Chute receivers: solid bin rendering, paint order under the chute, independent rotation (`wsRecvRot`) on every consumer |
| `tests/launch-gate.test.js` | Coming-soon launch gate: who gets in, the wiring on every way into the app, the register-interest waitlist |
| `tests/publish-rates.test.js` | Publish rates: the brief's JSON shape from the tables, draft councils excluded, every validation refusal, removal guard, R2 SigV4 against AWS vectors, COMM/unit mirrors, the landing backup script; per-council commercial lists (`comList`), typed-in uses (`USES`) in the calculator and WMP |
| `tests/legal.test.js` | Terms / Privacy: one config, sign-up consent, server-side record, re-acceptance rule + modal, the notice email's guards, the design-aid notice on results and every export |
| `tests/workspace-sync.test.js` | The Personal / organisation workspace follows the account; what follows a project to another device (WMP draft, schedule, title block, cover / site figure), newer-copy-wins, local-only upload and deleted-elsewhere drop, flush on leave |
| `tests/state-guidelines.test.js` | State-level guideline documents: the `state:<ST>` key, the council-first fallback, state rates into state rows only, every council reader refusing a state document, the fallback stated in the checker / WMP / layout |
| `tests/guideline-docs.test.js` | Several documents per council or state: per-document versions, primary row + serving rule (checker mirror pinned), state fallback per development type, checklists never read for rates, rates tagged and only a document's own removed, the WMP's documents and §1.5 lines, the migration |
| `tests/landing-page.test.js` | The go.wasteplanner.au page (`landing/index.html.txt`): parses, public rates file only, `ownComList` pinned to the calculator, state-fallback picker and note, backup-script readers |
| `tests/wmp-voice-setup.test.js` | WMP setup assistant: schema + completeness engine (branching, read-back, TBC, finish), enum/name/serving-pick pins to the app, the agent turn with a scripted model, the model adapter, the browser's prefill / apply / draft mappers, the server-side staff gate |
| `tests/syntax.test.js` | Parses every `<script>` block; convention checks |

**Extract test subjects from `index.html`; never duplicate them.** `tests/extract.js`
lifts each declaration out of the file by anchor pattern, brace-matches to its end,
and evaluates the result in a `node:vm` context with a stubbed `document`. Copying a
function into a test file creates a fork that passes forever while the shipped code
rots.

To cover a new function, add an anchor to `BLOCKS` in `tests/extract.js`. Anchors
are matched against whole lines and must resolve to exactly one line — extraction
throws on zero or multiple matches, so a rename fails loudly rather than silently
testing stale code. This means top-level declarations should stay at column 0 with
their opening brace on the declaration line.

## Bin calculator: what it keeps, and how it reads (2026-11-02)

- **Every results-table choice is saved with its room.** `serialiseRooms`
  adds `ov` (`roomOvPack`: bin size, collections a week, a typed count and
  its reason, the container and the plant, keyed `sec|stream`) to each
  `bin_rooms` entry, and `restoreRooms` puts them back (`roomOvApply`; a save
  without them leaves memory alone). They used to live in memory only and
  reset on every re-entry. The collection method was already saved
  (`method`).
- **The council survives re-entry.** The project stores the registry's name
  ("Northern Beaches Council"); the published list may say "Northern
  Beaches". `councilMatch` now also compares by `councilKey`. While a council
  is still pending (`PENDING_COUNCIL`), the results report it as itself,
  never as a blank that would overwrite the project's. Only a person's own
  pick (`event.isTrusted`) clears it.
- **Readability pass** (an override block at the end of the calculator's
  `ws-dark` style): nothing under 11px, stronger contrast, and a colour for
  every stream pill (`CARD` and `SOFT` had none). The rates / residential
  method / collection source lines are short, inside `.wsr-srcbox`, and
  their explanations ride an ⓘ tooltip (`wsr-info`). The key words stay on
  screen ("state fallback used", "no published rates for X"). Tested in
  `tests/workspace-sync.test.js`.
- **The stream table fits the panel** (no sideways scroll): `table-layout:
  fixed` with percentage `colgroup` widths, inputs filling their cells, and a
  `#ws-right` container query that tightens type and switches the headers to
  short forms (`.hl` / `.hs`) under 560px. The stream's name is a
  full-height tinted block down the left of its row and its sub-rows (the
  sub-rows carry `data-stream`), not a small round pill. The manual-count
  chip is "manual · calc N ✎ ↺"; the reason is in its tooltip and the WMP.

## Bin calculator: library-driven sizes, collection method, council schedule

Three layered constraints decide what a bin-size dropdown offers, in this order
(`binSizesFor` in the calculator srcdoc; `tests/bin-library.test.js` runs it):

1. **The library is the list.** The parent pushes every active `Bin` record
   with a capacity as `bins` on `ws-calc-fill`; `ALLOWED_SIZES` is the
   **offline fallback only** (the `WS_VEH` contract — never edit it to add a
   size). `equipment.is_common` is the short default group ("Bins"); the rest
   sits under "More sizes", still selectable. Sizes dedupe per litre: common if
   any record says so, method-restricted only if every record is. A record's
   `streams` narrows which streams it serves; empty = unrestricted. Footprint
   comes from the record's dimensions first, the built-in table second, and a
   size known to neither flags the room area incomplete.
2. **The collection method constrains.** Per room section (`room.method.r/c`,
   persisted in `bin_rooms`), defaulting from the mix — townhouse-only →
   kerbside individual, anything else → bulk. `COLLECT_METHODS` is data:
   kerbside methods top out at **360L** and offer **no compaction plant or
   containers**; a record tagged `collection_methods` (e.g. a front-lift bin
   tagged `bulk`) is never offered elsewhere. Only kerbside methods are
   `kerb: true` — the Collection Point presents those bins and nothing else.
   **Kerbside individual counts dwellings, not litres**: every dwelling (every
   tenancy, for a commercial section) wheels out its own bin per stream, so
   `perDwellingUnits` sets the count and the capacity check then says whether
   that one bin holds its share. Shared kerbside and bulk size from volume.
3. **The council's kerbside service specialises.** It is **structured data
   typed in by someone who knows it** — Admin › Council & state database ›
   *Kerbside collection service*, stored as one JSON `waste_meta` row
   (`field_key = 'kerbside_schedule'`, parsed by `wpKerbScheduleParse`, pure):
   per stream `{ sizeL, altL[], cycle }` with cycle `W` weekly · `A`/`B`
   fortnightly on that week · `F` fortnightly (week not stated) · `M` monthly ·
   `OFF` not collected at the kerb, plus `bulk { maxL, maxPerWeek }` caps. A
   state row (no council value) is the default for councils without their own.
   **Never infer it from guideline clauses** — a non-residential generation
   rate approved under the wrong type once became a 50L residential bin. The
   approved clauses are listed on the council card as the *reference* for
   whoever types the service in. Under a kerbside method the council service
   **is** the list — the default bin plus the sizes the council also offers,
   nothing else; editing means choosing among what the council supplies. Its
   cycle sets the frequency (`0.5` fortnightly, `0.25` monthly). Under a
   bulk collection point and a private shared bin collection (method id
   `self_haul` — its original name; the id is persisted in `bin_rooms`, so
   only the label changed) **every library bin and container that serves
   the stream** is offered — the stream rule is physical and holds under
   every method (a glass crusher is never a food-waste option) — trimmed
   only by the council's bulk caps. Departing from the
   service is allowed and **stated**; no service on record is a visible note
   naming where to add one and how many services are loaded. Saving the grid
   pushes straight to the calculator; ↻ in the calculator re-reads library +
   services. `sql/2026-09-14-kerbside-service-read.sql` lets every signed-in
   user read that one `waste_meta` row (officer contacts stay closed).

The WMP generator's bin rows apply the same three rules through pure platform
**mirrors** of `binSizesFor` and its defaults (`wpBinSizesFor` and friends),
pinned to the calculator by `tests/bin-library.test.js` §5 — see the WMP
generator section. Change the rule in the calculator and the pin fails until
the mirror follows.

### Residential method: rate · stepped table · state fallback (2026-09-15)

Most councils publish a residential generation **rate** and `res_rates` serves
them — that is the default and nothing below changes it. Some publish a stepped
**lookup table** instead (dwelling-count bands fixing bin counts and sizes per
stream; Northern Beaches Appendix A is the case that prompted this). That is a
different **shape** of answer, not a different number: there is no
litres-per-dwelling figure to read out of such a table, so forcing it onto the
rate model would mean inventing one — the same class of error as halving a
combined rate.

So the method is a per-council **type** with its own payload, stored as one JSON
`waste_meta` row (`field_key = 'residential_method'`, parsed by
`wpResMethodParse`, pure): `{ type, status, source, <payload under the type's
own key> }`. Rules, all tested in `tests/residential-method.test.js`:

- **The type is a registry, not a switch.** `WP_RES_METHOD_TYPES` maps each type
  to its payload key (`rate` has none; `table` carries `table`). A fourth shape
  — a hybrid, a per-bedroom table — is **added to the registry**, and every
  other council's stored row is untouched. That is the whole point of the
  discriminator. An **unknown type parses to `null`** rather than being coerced
  onto the nearest known one: a council served by a method this build does not
  understand falls back and says so, and never silently reads as a rate.
- **`status` is the human review gate.** Extraction only ever writes `'draft'`;
  `wpResMethodPick` serves only `'live'`, so a method nobody has signed off is
  invisible to the calculator however complete it looks. Only the exact word
  `live` opens the gate. Marking it live is a deliberate act in Admin › Council
  & state database › *Residential method*, with the document in front of you.
- **A project outside the published bands is reported, never rounded in.**
  `wpResTableLookup` returns a miss naming `below`/`above` and the bound it hit;
  the calculator puts that on the room and the volume path takes over. A council
  that tabled 3–20 dwellings did not table 40, and answering as though it had is
  how a figure lands under a council's name that the council never wrote.
- **The table is gated where it is physically wrong**, and both gates are
  physical rather than cosmetic: **residential** sections only (commercial keeps
  its use-based rates), and **shared council** collection only — kerbside
  shared, or a bulk collection point (a council collecting on site: Northern
  Beaches Ch 4.7, over 80 dwellings, same Appendix A bins; 2026-10-20). Under
  kerbside *individual* every dwelling wheels out its own bin — a fact about
  the development, not a figure a council can table — so `perDwellingUnits`
  keeps that case. A private shared bin collection (`self_haul`) is a
  contractor's service sized from volume, so the table stands aside.
- **Departing from the table's size carries the council's CAPACITY over**, not
  the bare count (`resTableCount`): 4 × 660L re-sized to 240L is 11 bins, not 4.
  Keeping the count would quietly under-provide against the council's own
  figure. A manual `_binOv` count is still the last word, as on every other path.
- **Extraction is TRANSCRIBED, not summarised** (`WP_RES_TRANSCRIBE` +
  `wpResTableLines`, pure), the same lesson `crqRateSweep` learned: one line per
  stream per band, pipe-delimited, and **our** code decides the structure. A
  line missing a count, a size or a recognisable stream is **reported by name**
  in the panel, never half-stored and never inferred. It writes a draft and
  cannot mark itself live.
- **Council words and counts-only tables (2026-10-20).** `wpResStreamId`
  reads a council's own column words: *Paper* → `CARD` (in
  `WP_RES_STREAMS`, the calculator's paper & cardboard stream), *Bottles* /
  *Containers* → `REC`, *Vegetation* → `ORG`; two columns reading as one
  stream refuse the second and name both. A table that prints counts only
  (Northern Beaches) takes its size from a `DEFAULT | stream | L | freq |
  where` line the transcription copies from the document's own text, or from
  what a person types under **Fill every band** (`wpResTableFill`, pure:
  one stream's size/frequency across every band, adding the count-only lines
  from the in-memory transcript `RDB.resX`). A count with no size from either
  is counted per stream in `needSize`, never stored; a frequency nobody
  stated stays weekly and is named in `cycleAssumed`. *Extract from a PDF on
  this computer* reads a picked file once (not stored; its name becomes the
  source) through the same `rdbResRead`. The calculator adds a live table's
  streams as rows (`runCalc`) and keeps them visible (`visibleStreams`).
  The WMP carries a residential `CARD` bin (`WMPG_RES_ORDER`; volumes and
  rates stay on `WMPG_ORDER`). The go.wasteplanner.au calculator does not
  run the bands: a live table council gets a note there instead
  (`resMethod`, see "Generation rates").
- **The fallback is stated wherever the number appears.** `scope` is `council`,
  `state` or `none`; a state row standing in for a council reads *"state
  fallback used — no council-specific method found"* on the calculator's rates
  line, in the results payload (`residential`), and — because the WMP is written
  later with the calculator closed — on the project (`p.residential_method`) and
  in the WMP's own rates pill (`wmpgResMethodNote`).
- `resTableLookup` in the calculator **mirrors** `wpResTableLookup` in the
  platform; the srcdoc is sandboxed and cannot call the parent's copy, so a test
  pins the two together, exactly as `councilKey` and `glBridgeNorm` are pinned.
- `sql/2026-09-15-residential-method.sql` lets every signed-in user read that one
  `waste_meta` row (officer contacts stay closed). The review gate is in the
  **data** (`status`), not in the policy.
- **The admin panel and the core live in different `<script>` blocks.** Function
  declarations cross blocks; top-level `const`/`let` are not relied on to. Every
  cross-block reader goes through `wpResMethodSpec` / `wpResStreams` /
  `wpResMethodTypeIds`, never `WP_RES_METHOD_TYPES` or `WP_RES_STREAMS`
  directly — a test enforces it, because the alternative throws only in the
  browser, only when an admin opens that panel.

Not built (its own brief, per the architecture brief's own sequencing):
equipment **categories** with distinct calculation branches — see the Equipment
section.

## WMP generator (revised 2026-09-15)

Full-screen, two panes (inputs / preview), larger higher-contrast controls.
Rules, all tested in `tests/wmp-generator.test.js`:

- **Every figure is traceable to where it came from.** A bin row carries
  `design` — the Design-tab (calculator schedule) value it was hydrated with —
  and `src` (`calc` · calculator `manual` override · generator `auto` estimate
  when no schedule exists). An edit in the generator is an **override**: it
  stays local to the WMP, is marked *"edited in WMP — differs from Design tab"*
  wherever it shows (`wmpgBinDiff`, pure), and **never writes back on its
  own**. `wmpgApplyToDesign` is the one explicit way across: per row, asks
  first, writes the project's `p.schedule` / `p.calc_rooms` as a named manual
  override (`manualWhy: 'Set in the WMP generator'`) and re-feeds an open
  layout. The bin calculator does not keep it — a re-run recalculates — and
  the UI says so. The **vehicle** has no apply-to-design: the swept path was
  *drawn* for a vehicle, so an edit is flagged against the drawing and offers
  a reset, never a rename. The parent keeps `p.presentation` from
  `ws-calc-results` so the re-feed carries the cadence source.
- **The compliance document is the guidelines library's current version**
  (`wmpgPickGuideline`, pure: newest **non-superseded** row for the council,
  matched through `glBridgeNorm`). Fills on open and on council change
  (`wmpgCouncilChanged`, which also re-loads the requirements pack). A
  hand-typed entry is `complianceSrc.kind = 'manual'` and is never overwritten;
  no document on file is an explicit *"no guideline on file for X"* state.
  The council card's free-text *Guidelines* / *Other state guidelines* fields
  were retired 2026-11-02 (Lachy): the library is the one place guideline
  documents live, and nothing hidden names a WMP's document. A library that
  cannot be read is its own state (`unread`), never "no guideline".
- **The document title is editable** (`d.title`, default
  `"<project> — Waste Management Plan"` via `wmpgTitleDefault`); it prints on
  the cover and lands in the .docx as `BM_DocTitle`.
- **The collection narrative is template-assembled, never generated**
  (`wmpgNarrative`, pure): one template per method — kerbside individual /
  kerbside shared / on-site bulk / private shared (`self_haul`) — with slots
  filled from the room's bins (count, size, **cycle letters** — the same
  `W`/`A`/`B`/`F`/`M` the Collection Point reads, rendered by `wmpgCycleWords`
  so A-against-B reads *"fortnightly on alternating weeks"*), provider,
  vehicle, collection point, street, tug and ramp gradient. A missing fact is a
  visible `[collection vehicle not yet selected]`-style placeholder, never a
  guess and never a dropped sentence; the pre-flight QA names each one. The
  author's edit (`room.collection.narrative`) wins; ↺ rebuilds. Preview and
  .docx both read `wmpgNarrativeText`, so they cannot differ.
- **AI polishes wording only, and is checked before it lands.**
  `wmpgPolishGuard` (pure) refuses a polish that drops or invents any number,
  loses a `[placeholder]`, or halves the text — the refusal names the figure.
  Same rule as rates and residential methods: deterministic for anything a
  council will check, AI only for presentation.
- **Text library: review exceptions, don't choose everything.** `wmpgShape(d)`
  is one pure reading of the project (development type, methods, provider,
  streams, equipment); `tbCondMet` reads snippet conditions against it —
  comma-joined tokens all hold, `!` negates, aliases resolve, and an **unknown
  token never hides a snippet** (a library typo must not drop a paragraph from
  an issued document). Groups with nothing applicable are hidden and counted.
  The library editor sets `cond` per snippet (`TB_CONDS`). **Presets**: the
  built-ins are project *shapes* (`shapeHint` fills only what the project has
  not said — project data always wins); saved presets are exact on/off + edit
  maps in **`wmp_text_presets`, server-side and org-scoped**
  (`sql/2026-09-16-wmp-text-presets.sql`; `org_id null` = personal, the
  projects split). Anyone in the org may create; changing or deleting a
  preset someone else created needs the org `admin` role — RLS enforces it,
  `tbPresetCanEdit` (pure) mirrors it for the UI. Loaded per open
  (`tbLoadPresets`) because the org context can change between opens. The
  brief per-device era is handled by a **one-time import offer**
  (`tbOfferLocalImport`, `tbPresetImportPlan` pure — clashes renamed, never
  merged over); the legacy key is then cleared or parked, never read again.
  Council-wide defaults stay server-side (`tbSaveCouncilDefaults`).
- **The preview is the workspace.** `tbNodes` tags nodes with their group;
  `wmpgBuildHtml` (screen only — `forPrint` sees plain nodes) wraps runs in
  `.tbsec` with a hover control: **⇄ swap text** opens a popover rendered by
  the same `tbGroupHtml` the panel uses, **✎ narrative** opens rebuild /
  polish / edit, **✎ edit** jumps to the field (`data-path` on every input).
  One selection, two places to reach it.
- **The preview follows the field being edited** — the same mapping, read the
  other way. Every doc node carries `src` (the input paths that feed it, `*`
  for any index) and `pri` where it is the PRIMARY place a path shows;
  text-library nodes carry `tb:<group>` plus every `{token}` their bodies
  use. `wmpgSet` / `wmpgBinSet` / `tbToggle` / `tbEdit` name the edited path
  (`wmpgFollow`); the next render picks the most specific matching node
  (`wmpgFollowPick`, pure — ties to a `pri` node, then document order),
  scrolls to it and highlights it, lightly marking the others: a bin count
  lands on the storage table and glows in the collection table and narrative,
  never jumping between them. **On edit, never on focus** — tabbing must not
  fight a reader who scrolled deliberately — and the header toggle pauses it
  (`wmpg_follow` in localStorage: per-device UI state, the allowed kind).
  Setting `srcdoc` reloads the iframe, so the follow runs in `onload`, and a
  render with no fresh edit **restores the scroll position** instead of
  throwing the reader to the top. Reverse: clicking a section calls
  `wmpgFocus` on its first input path. Print sees no `data-src`.
- **Vehicle, bulky waste and chutes read the app's own models — never free
  text.** The collection vehicle is a dropdown over `wsVehAll()` (the swept
  path tool's list: DB rows + `WS_VEH` built-ins, loaded via
  `wsVehEnsureLoaded` before the form renders); `room.collection.vehicleId`
  is the truth and the printed name is only ever set from a record, so facts
  like min R come from the record, not carried text. Default is the swept
  path's nomination; another pick is a flagged override, and *nominate on the
  project* writes `p.vehicle` and says the path must be redrawn. **Bulky
  waste / textiles** default from the calculator's Additional storage
  (`calc_rooms[].units` `ALLOW_HARD` / `ALLOW_TEXTILE`) as the Design value
  (`wmpgExtraDiff`, pure); the room-1 house default yields to a calculator
  figure, on or off; apply-to-design writes the calculator's own
  `summary.bin_rooms[].allow[id] = {on, m2}` shape. **Chutes** carry the
  calculator's whole configuration (`room.chute`: type, openings, receivers,
  FFH…) with `room.chuteDesign` as baseline; the editor offers exactly the
  calculator's set — `wsChuteTypes()` from `WS_CHUTE_SPECS`, and receivers per
  stream from `wsRecvOptsFor`, a **mirror** of the calculator's
  `RECV_BY_STREAM`/`recvOptsFor` (library `chute_receiver` records above
  *None*, compactor garbage-only) pinned by a test. `chutesOn` is derived,
  `chuteText` is generated from the configuration (`wmpgChuteText`) unless
  edited, and a compactor receiver makes `wmpgShape.compaction` and
  `chute_compactor` true so the compaction text switches on. Apply-to-design
  writes `summary.bin_rooms[].chute` keeping the calculator's FFH/slab/angle
  fields and re-pushes the summary to the calculator.
- **The cover is the PWC master, filled — never rebuilt in code.** At export
  the master's cover keeps its bands, art, colours and fonts; the code only
  (1) fills or removes the bracketed placeholders (`wmpgTplCoverPlaceholders`,
  pure — paragraph text is joined first, so a placeholder split across runs
  is still found; a paragraph left with only separators is emptied, keeping
  its mark so the band's spacing holds; **no `[…]` survives on the cover**,
  visible or hidden), (2) rewrites the literal heading with the editable
  title when the master has no `BM_DocTitle` bookmark, and (3) optionally
  drops a project image into the lower band. Page 2 is untouched. The date
  is DD/MM/YYYY throughout, matching the revision table.
- **Cover image + credit are WMP-local presentation** (`d.cover`: metadata,
  `source`, `received`, scrim) — no Design-tab source, no override convention.
  Bytes live in IndexedDB (`wmp:cover:<projectId>`), never in the project
  record. JPEG/PNG, 4 MB cap. **Two ways in, one path**: the file picker and
  Ctrl/Cmd+V anywhere in the open generator (`wmpgCoverPaste` claims a
  clipboard that carries a JPEG/PNG file and nothing else — text pastes into
  fields are untouched) both call `wmpgCoverAccept`, so validation, storage,
  the immediate preview and ✕ Remove are identical. The embedded picture is
  rendered band-shaped and cover-fit (`wmpgCoverFit`, pure — cropped and
  centred, never stretched) with a light bottom-weighted scrim baked in, on by
  default, so the white logo stays crisp. No image → the template is
  untouched: no frame, no placeholder picture.
- **The credit is composed, never typed as one string.** *Image source* +
  *Date received* (a date picker) print up the right edge as
  `Source: <source>, <DD/MM/YYYY>` via `wmpgCoverCreditText` (pure): built
  only from what is filled — no bare "Source:", no dangling comma, nothing
  at all without an image — and read by BOTH the preview and
  `wmpgTplCoverImage`, so they cannot differ. The brief free-text era is
  split once on draft upgrade (`wmpgCoverCreditParse`) and the old field
  dropped.
- **The photo is placed the way the Flinders St example places it** — read
  off the real master (`xxxPW_Address_WMP_Master.dotx`): the cover is one
  table of shaded cells (`003D3D` dark teal, `005F5F` title band, `4BED12`
  rule); the lower band is the cell whose paragraph carries the anchored
  ProWaste logo, in a row of **exact height 5954 twips**. `wmpgTplCoverBand`
  (pure) finds that paragraph (the logo is the second picture the cover
  references) and the photo goes into it as an **inline** picture, page-wide
  and row-high; the template's own anchored logo draws above inline content,
  so nothing about layers or page offsets is guessed. The credit replicates
  the example's `Text Box 2`: anchored to the same paragraph, `rot="16200000"`
  (reads bottom-to-top), 9pt white Segoe UI, `wrap="none"` so a substituted
  font can never fold it, its lower end ~15 mm above the band's bottom edge.
  `wmpgTplParagraphs` treats Word's self-closing `<w:p …/>` as whole
  paragraphs — the master's cover has nine — or every paragraph after the
  first would read as nested. An unrecognised template gets **no picture and
  a plain export note**, never a blind placement. **The title band's
  exact-height row can show the address line above the heading OR the
  `[Development Name] | [Street Address, Suburb]` line beneath the rule, not
  both** — the example shows the former with the latter clipped out of sight
  (the green rule is that empty paragraph's own border, so it cannot be
  dropped to make room). When the address line is printed, that line is
  emptied, never filled-and-hidden. Verified by filling the real master and
  rendering it with LibreOffice beside the example's own render.
- **The address line inherits the master's own run.** `BM_SiteAddress` sits
  inside the heading paragraph, so `wmpgTplCoverAddressRpr` (pure) reads that
  paragraph's run (Segoe UI, bold, white, sz 68) and rescales `sz`/`szCs` to
  80% (→ 54, 27pt against the 34pt heading). The hand-set rpr in
  `wmpgTplPayload` is only the fallback for a template with no run to read.
- **The preview cover is drawn from the master's numbers, not styled to look
  like it** (`WMPG_COVER_ROWS` in twips, `WMPG_COVER_LOGO` in EMU,
  `wmpgCoverGeom` + `wmpgCoverCss`, all pure). Bands are container-unit
  fractions of the page width, so the cover scales as one piece; colours are
  the master's four (`003D3D` bands, `005F5F` title band, `4BED12` rules,
  `B3D9D9` small print — no invented tints); the logo box is the drawing's
  own offsets (58% of the page width, centred, top at two-thirds of the
  band); the footer is the page's remainder because Word paints it to the
  edge. Two rows are **measured on the example's Word render** rather than
  copied — the auto-height PREPARED FOR / DATE row (≈750) and the title row,
  which Word lays out at ≈2820 from a 2600 exact row — and the comment says
  so. The cover's footer is `.cfoot`, not `.foot`: the document footer's
  global rule (38 px top margin, border) leaked in once. An over-long title
  clips at the bottom of the band (`safe center`), as Word's exact row does.
  Verified side by side with the example's own PDF at the same zoom; the only
  visible difference is Segoe UI vs the fallback face on machines without it.

- **The bin rows follow the bin calculator (2026-09-16).** Size, cadence and
  count in the generator come from the calculator's own three rules — the
  library is the list, the collection method constrains it, the council's
  kerbside service specialises it — not from a fixed size list. The
  calculator is a sandboxed srcdoc, so the platform carries **mirrors**
  (`wpBinLib`, `wpBinSizesFor`, `wpBinDefaultMethod`, `wpBinDefSize`,
  `wpBinDefCw`, `wpBinCycleFor`, `wpCouncilScheduleFor`, all pure, beside
  `wpKerbScheduleParse`) and `tests/bin-library.test.js` §5 runs each pair
  on the same fixtures — the arrangement `resTableLookup` /
  `wpResTableLookup` already has. `wmpgBinOffer(room, b)` is the one
  reading per row: the dropdown is grouped as the calculator groups it
  (council schedule or common sizes first, *More sizes* after, `(council)`
  on a council-supplied size), the council's cadence is named on its
  frequency option and is the default, kerbside *individual* counts
  dwellings and offers the number. **Editing stays free**: a size the rules
  do not offer is KEPT under its own heading and named on the row, never
  silently replaced; changing the method re-snaps size, cadence and count
  through `wmpgBinResnap` exactly as the calculator would, and the status
  line says what changed. Every room states where its sizes came from
  (`wmpgRoomOfferNote`), including "no kerbside service recorded for X" with
  where to add one. The library and services load before the form renders
  (`wpBinLibraryEnsure`); the push to the calculator and the generator read
  ONE mapping (`wpBinLibraryRows`), so they can never see different
  libraries. Not mirrored: the council stepped table — the calculator's
  schedule rows already carry its sizes, and a WMP re-size is a stated
  departure.

- **§1.1 scope drives the intro (2026-09-17).** `wmpgScopeFlags(d)` reads
  which §1.1 bullets are ticked ABOVE the "outside the scope" line — from the
  on-state alone, never through `tbCondMet`, which reads these flags and
  would recurse — and `wmpgPhaseWords` turns that into the `{phase}` token
  ("construction, demolition and operation" once C&D is in scope). Green
  Star in scope adds the `{green_star}` sentence and the conditioned seed
  snippet `INTRO_2` (`cond: greenstar`; `sql/2026-09-17-wmp-intro-scope.sql`
  puts it in the live library). `cnd` / `greenstar` are snippet conditions
  like any other (`TB_CONDS`). No library → the built-in scope (operational
  + C&D), and both built-in intros say the phases.
- **§1.5 always lists the council's own document.** `wmpgCouncilGuidelineLine`
  (the library version the checker uses, else a plain council reference) is
  appended after the text library's bullets unless one already names it
  (`wmpgGuidelineListed`, pure), in the preview and the .docx alike.
  `wmpgGuidelinesSync` keeps it in the author's §1.5 list as the council
  changes — the line this generator put there last time (`guidelinesCouncil`)
  is swapped for the current one, the author's own lines are never touched —
  and runs on draft upgrade so old drafts get it.
- **§1.2 site context can be generated** (`wmpgGenerateSiteContext`): the
  library's snippets are skeletons ("The surrounding land uses include xxx"),
  so ✨ writes the paragraph from the WMP's facts (`wmpgSiteContextFacts`) —
  address, council, development, previous use, collection street/point — and
  the locality's character is the one thing the model supplies from what it
  knows of the area. Same discipline as the polish: `wmpgContextGuard` (pure)
  refuses text that drops the address, brings in a number the facts do not
  contain, or uses bullets; a fact the model lacks is a `[bracketed
  placeholder]`. The result is marked *AI-generated — check the surrounding
  land uses* (`siteContextSrc`), the mark follows an edit (`edited`), and the
  .docx now applies the preview's rule — an author's or generated text beats
  the library skeleton (it used to print the skeleton regardless).
- **Text-library groups keep their open state** across the re-render a tick
  causes (`TB.open`, `tbGroupToggled`), and **a selection follows to its
  section**: `data-src` is space-separated, so the group tag travels as
  `tbSrcTag(g)` = `tb:1.1_Scope` — the old `tb:1.1 Scope` split into pieces
  and matched nothing.

- **Figure 1 (site location) is generated from PUBLIC state services — no
  key, no Google** (`WP_SITEFIG_PROVIDERS`, one record per state, NSW =
  Spatial Services; endpoints are data, not code). `wmpgSiteFigGenerate`:
  geocode (OpenStreetMap Nominatim, credited on the figure) → lot polygon
  from the state cadastre (point-in-lot, Web Mercator) → aerial or base map
  export for a frame padded per zoom and widened to the image aspect
  (`wpSiteFigFrame`, pure) → composed HERE on a canvas (`wmpgSiteFigCompose`:
  boundary, north arrow, scale bar in GROUND metres — `wpSiteFigScaleBar`
  applies cos(lat) — and attribution), so no third party's terms sit on the
  picture. Bytes in IndexedDB (`wmp:sitefig:<projectId>`) like the cover;
  `d.siteFigure` carries provider, lots, zoom, map type, access date. A
  development that spans lots gets the adjoining lots from an envelope
  query and a one-click add (`extraLots`) — the one human step. A state not
  wired up, an address the geocoder misses, or no lot under the point is
  STATED and nothing wrong is drawn (no lot → the figure without a boundary,
  flagged). Uploading a site plan is the other way in. The export places
  the picture at the master's own cyan "[Insert location map / aerial
  image here]" paragraph at the body text width and rewrites the "Source:
  …" line beneath the caption (`wmpgTplSiteFigure`, pure; no placeholder →
  not placed, export note). The live endpoints could not be reached from
  the build sandbox: the pipeline is verified against stubbed responses in
  the exact request/answer shapes; the first real run confirms the field
  names (`lotFields`) and CORS.
- **Geocoding, after the first real run (2026-09-17: "address not found").**
  OSM's house-number coverage in Australia is patchy and Nominatim is
  literal, so the address is **parsed** (`wpSiteFigAddressParts`, pure —
  unit and lot prefixes dropped, state and postcode split off) and asked
  **three ways** (`wpSiteFigGeocodeQueries`: structured street/city/state/
  postcode first, then as typed, then without the postcode), and the result
  is **graded** (`wpSiteFigPickGeocode`: `address` = carries the number we
  asked for · `nearby` = another number · `street` · `area`). Only an
  `address`-level point is put to the cadastre — a street-level point is
  never outlined as the site; instead the lots within 60 m are offered to
  **tick** (the same `extraLots` mechanism), and the figure is drawn without
  a boundary until one is. A miss names every attempt in the status line.
  **Lot / DP is the deterministic way in** (`wpSiteFigParseLotRef` +
  `wpSiteFigLotRefQueryUrl`: `lotnumber` / `planlabel` with and without the
  space, `sectionnumber` when given) — it is on every DA, skips the geocoder
  entirely, and OSM is then not credited on the figure. Not tried: the NSW
  Geocoded Addressing Theme (GNAF) as a second geocoder — its layer and
  field names are unverified from here; add it as provider data once seen.

Not built: per-user overrides on top of the org preset baseline (add only on
demand), and access-path facts beyond the manual travel-path token and ramp
gradient.

### Generator revisions after the Barrenjoey WMP (2026-11-02, Lachy)

Tested in `tests/wmp-generator.test.js`, `tests/wmp-commercial.test.js` and
`tests/guideline-docs.test.js`.

- **A bin row's count has a source** (`wmpgBinQtyMode`):
  - `design`: the bin calculator's figure, the default for a hydrated row;
  - `here`: calculated from this WMP's volumes (`wmpgBinCalcQty`);
  - `typed`: the author's number.

  `wmpgBinsRecalc` brings every row to its source after each edit, including
  dwellings and rates through `wmpgLiveNotes`, patching the inputs in place.
  Changing a calculator row's size or frequency moves it to `here`; typing a
  count makes it `typed`. A draft from before sources existed is read once:
  a row on its calculator figure → `design`, one edited → `typed`, and an
  estimate that no longer matches its calculation → `typed`, so a typed
  number is never lost. Each row shows capacity against volume
  (`wmpgBinVolCap`), with a shortfall flagged.
- **Apply to bin calculator** writes the calculator's own saved choices:
  `wmpgOvWrite` (pure) sets `bin_rooms[].ov` (sz / cw / n / why) and the
  method, per row or per room (`wmpgApplyAllToDesign`). It also updates the
  schedule. An open Design tab is re-fed (`wsPushSummaryToCalc`), so the
  calculator restores and keeps them. This replaces the old write to the
  schedule only, which the next calculator run discarded (and which only
  ever matched residential rows).
- **One source for the collection process.** Each room's **Collection text**
  (`wmpgNarrative`, built from its data, ✎ editable, ↺ rebuild) is §5. The
  text-library panel lists only the groups the document prints
  (`WMPG_TB_PRINTED`, `tbGroupPrinted`); other library groups are counted
  and named in a tooltip, never shown as if live.
- **§1.2 surrounding land uses** is ONE AI sentence (`wmpgGenerateLandUse`,
  `WMPG_LANDUSE_SYSTEM`, `wmpgLandUseGuard`: one sentence, no invented
  numbers, unknown area → placeholder), stored as `d.siteLandUse`.
  `wmpgLandUseInto` (pure) places it over the library's surroundings / "xxx"
  sentence, the same way in the preview and the .docx. A full hand-written
  §1.2 (`siteContext`) still wins. Previous site use, land uses and Figure 1
  sit in **Site & development**; the old "Narrative overrides" section is
  "Document text & values".
- **Figure 1 accepts a pasted image**: 📋 Paste image
  (`navigator.clipboard.read`), or click the figure box and Ctrl/Cmd+V.
  `WMPG.pasteTarget` routes a paste to the last image box clicked, and
  `wmpgSiteFigAccept` is the one path shared with the upload.
- **§1.5 lists the state's library documents** (`d.stateDocs`, read even when
  the compliance document is typed by hand), each once. The built-in state
  reference in `wmpgDefaultGuidelines` prints only when the state has none.
- **§3.1 / §3.2 sorting editor** (`wmpgSortSectionHtml`; rows from
  `wmpgSortRows` → `wmpgSortRow` → `wmpgSortDefaults`, the same for preview
  and .docx). Per stream:
  - **colour**: residential from the council card, else the state's
    (`wmpgApplyMetaColours`, `d.colourSrc`; reset on a council change), else
    the standard. Commercial is AS 4123.7 (`WMPG_COM_COLOURS`) unless every
    bin of that stream is council-collected, when the council's colours
    apply;
  - **receptacle**: `WMPG_RECEPT_OPTS`;
  - **disposal**: `WMPG_DISPOSAL_OPTS`, defaulting to the chute-aware wording;
  - **notes**: editable.

  Edits sit in `d.sort[kind][stream]`; an edit back to the default is dropped.

### Commercial rooms, components and Job No. (2026-09-22)

The generator used to keep only `kind: 'res'` rooms and `sec: 'r'` schedule
rows, so commercial rooms never reached the WMP. Now both kinds hydrate. The
bin calculator is **unchanged**. Rules, tested in
`tests/wmp-commercial.test.js`:

- **`room.kind` is the calculator's section; `room.component` is a label.**
  A fresh hydrate names components `Residential` / `Commercial`.
  `'Development'` is the calculator's placeholder and is never used as a
  component (`wmpgCompName`). Staff rename components in the room card
  (Retail, Café…). Captions read `<Component> — <Room>: <table>`.
  `wmpgShape.commercial` keys on kind, so a renamed component still switches
  the commercial text on.
- **Use rows are the calculator's facts.** Use, quantity and days are
  read-only in the WMP; change them in the calculator and re-pull. Only
  `label` (the master's UseLabel) and `level` are WMP presentation, and
  re-pull carries them by use code. Residential rooms carry `dwLabels` (the
  master's DwellingLabel) per room. A blank label prints the type.
- **Volumes go through MIRRORS, pinned to the calculator:** `wmpgComWeeklyL`
  = `weeklyL`, `WMPG_SPLIT_DEFS` / `wmpgApplySplits` = `SPLIT_DEFS` /
  `applySplits` (default percentages, because `COMM` carries no per-use
  splits), and `WMPG_COM_USES` = `COMM` labels and metrics. Rates come from
  the same published file (`wmpgComRatesFor`: council override field by
  field over state). Every rate carries `src: council | state`, and the
  fallback is stated under the 2.2 table, naming the streams when only some
  are fallback. `room.calcVols` (from `calc_rooms`) is the cross-check:
  `wmpgComVolDiff` flags drift in the form and QA and never rewrites
  anything.
- **The 2.2 table is the master's `WriteCommGen_Dynamic`.** It has Level,
  Waste source, then Area + Days/wk when every use is floor area, otherwise
  Qty + Unit + Days/wk. Each stream gets a rate + L/week pair, and there is
  a Total row. Per-use volumes are pre-separation, so each one can be checked
  as rate × qty (× days). A room that separates a stream shows the
  separation as its own rows, and the total is the post-separation one.
  **Separated streams (CARD, SOFT) are carried for commercial rooms.**
  Residential volumes and rates read `WMPG_ORDER`; residential **bins** read
  `WMPG_RES_ORDER`, which adds `CARD` (2026-10-20) — a council table's paper
  bin, or a residential paper split. It prints only where a room has CARD
  bins, so other residential exports are unchanged.
- **Residential sections read residential rooms; commercial sections read
  commercial rooms.** A residential-only project fills byte-identically
  (verified by replaying saved drafts through the old and new code). The
  single-component development summary keeps its old shape. Once there is
  more than one component, it takes the master's per-component columns +
  Total. The commercial bookmarks keep the "Not applicable" fill when there
  is no commercial room.
- **Text:** `WG_COMM_1`, or `_2` when every commercial figure is the state
  fallback. `WG_COMM_3` is on only when a stream is actually separated,
  with `{separated_stream}` from the real splits (`wmpgComTextDefaults`,
  passed as `tbGroup`'s `defaults`; the author's own on/off wins).
  Commercial wording says tenants, never residents. The Advice Memo fills
  commercial-conditioned bullets (`MEMO_COLLECTION_BP3`) from the
  commercial room (`tbIsCommercialSnippet`, `tbGroup` accepting a ctx
  function).
- **Bookmarks the master has and an older .dotx may lack** —
  `BM_Sec_WasteGen_Comm` (the 2.2 tables) and `BM_Tbl2_DevSummaryComm` —
  are re-homed after their neighbour and named in the export note
  (`wmpgTplRehome`). They are never dropped silently.
- **Job No. is `p.projId`, in `app_data.projId`.** A presence check keeps a
  cleared number cleared. It is editable by staff on the project card and in
  detail, read-only for others, and searchable. It fills a WMP Project ID
  still on the `xxxPW` placeholder (on resume and re-pull); a typed Project
  ID stays. It also prefills the swept path tool's `proj-jobno`
  (`wsSweptPrefillJobNo`), never over a number typed there.

## WMP setup assistant (2026-12-11, Phases 1–2: text)

PWC staff can be talked through a WMP's inputs one question at a time, then
hand off to the generator with them filled in (the voice brief; voice itself
is Phase 3). Tested in `tests/wmp-voice-setup.test.js`.

- **The checklist is code, not prompt.** `supabase/functions/voice-agent/setup.mjs`
  (pure; the function and the tests import the same file) holds the versioned
  schema `WSU_FIELDS` (plain data, sent to the browser) and `getSetupState`:
  next field, missing, the confirm batch, errors, `applies`, progress,
  `isComplete`. Claude asks; it never decides completeness. `finish_setup`
  and the `handoff` action refuse until `isComplete`.
- **Every field maps onto an existing input** (`maps` on each field): the
  project summary (address, state, council, daRef, unit mix, `com`),
  `bin_rooms` (`method.r/c`, `chute`, `allow`), the record (`projId`,
  `levels`, `client`) and the generator draft (room location, collection
  provider / point / street / ramp, `tokens.travel_path`, a contractor row).
  Enum values are the calculator's own (`COLLECT_METHODS`, `CHUTE_SPECS`,
  `ALLOWANCES`); the council rule is `glBridgeNorm`; the requirements lookup
  mirrors `wpGuidePickServing` — all pinned by the test.
- **Statuses**: prefilled → confirmed; answered (a number, a list or an
  inferred answer is answered-awaiting-read-back until confirmed); tbc
  (settles a required field, writes nothing on hand-off); skipped (optional
  only — a required field is refused and told to use TBC). A typed edit in
  the pane needs no read-back and is noted in the transcript as `[form]`.
- **Not asked, on purpose**: bin counts, sizes and frequencies (the bin
  calculator decides them from the mix, method and council service) and
  FOGO / glass (council rates). Plan extraction (`aiExtractCore`, through
  ai-user) does not read levels.
- **The browser** (`wvs*` in `index.html`): `wvsPrefillFromProject` sends only
  recorded facts (an off-by-default chute is not a fact);
  `wvsApplyPlan` / `wvsWmpPatch` (pure) write through `writeProjectSummary`,
  the record and the draft after `openWmpGenerator()`. An existing calculator
  room keeps everything not asked (allocation, overrides, receivers). A
  project with a saved draft is told to Re-pull. The overlay is its own
  full-screen two-pane view in the generator's style, not a mode inside the
  generator form: the generator's rooms only exist once answers are applied.
- **A partly written WMP (2026-12-15).** The prefill reads the draft too (a
  Project ID or DA ref typed there, the first room's location / point /
  street, travel path, providers, collection contractor), so those arrive
  as "needs confirming", never re-asked. The generator's filler point
  (`WVS_DRAFT_POINT_DEFAULT`, pinned to `wmpgDefaultData`) is not an answer.
  On hand-off `wvsWmpPatch(d, values, prefill)` writes only answers that
  differ from what the setup started with, so a draft keeps its own
  per-room values (room 2's street) and narrative; new mix and bins still
  need the generator's Re-pull.
- **Phone (≤760px)**: the conversation is the screen; the inputs pane is a
  sheet behind a bar above the answer box (`wvsBarText`, pure: progress,
  items to confirm, the next field), opened by `wvsSheet`, closed with Done
  or Escape. Inputs are 16px so the phone does not zoom. The project page's
  buttons wrap under the title on a phone so the button can be reached.
- **Gate**: `voice-agent` checks `profiles.is_staff` (or the confirmed admin
  address) — never the `@prowaste.au` domain, which `wmpgIsStaff` accepts
  but an unconfirmed sign-up could claim. It runs every query as the caller,
  so RLS applies; `wp_voice_allow()` checks the flag
  (`app_flags.wmp_voice_setup`) and the daily caps (200 turns, 60 audio
  minutes, a Melbourne day) before every model call; `wp_voice_record()`
  adds the usage after. The button uses the same rule (`wvsIsStaff`).
- **Voice (2026-12-15, browser speech for now).** 🎤 beside Send turns
  speech into the same typed turn (`en-AU`), and the server's `speech` text
  is read back aloud; after a spoken turn the mic reopens (hands-free) until
  silence, a tap, typing, Escape, closing, or completion. 🔊/🔇 is a
  per-device preference (`wvs_mute`). Two swappable adapters hold every
  browser speech call (`wvsEarsBrowser`, `wvsMouthBrowser`; a test holds
  them there), so AWS replaces those two and nothing else. Pure helpers:
  `wvsVoicePick` (en-AU › en-GB › English; natural voice first) and
  `wvsSpeechChunks` (browsers cut long utterances off). An utterance whose
  end is never reported moves on after a reading-time watchdog. No mic in
  Firefox: the button hides and typing works. The daily audio-minute cap
  does not apply yet (no audio reaches the server).
- **The model is reached only through `llm.mjs`** (`llmTurn`, Anthropic
  Messages shape). Default `claude-haiku-4-5-20251001`, overridden by
  `WMP_VOICE_MODEL_ID`. Bedrock is gate 13.

## Commercial mix on the project (2026-09-29)

A project's non-residential uses live in the Development Summary as
`summary.com = [{ use, value, days, label? }]` — the calculator's own COMM
rows (`use` a COMM code, `value` its measure, `days` 0 = the use's default).
Tested in `tests/commercial-mix.test.js`.

- **AI extraction maps to a use code or reports the row.** Both plan-extraction
  prompts carry `wpComPromptRules()` — the live use list from `WMPG_COM_USES`
  (via `wpComUses()`, a later script block) — and the reply goes through
  `wpComFromExtract` (pure). A tenancy with no matching code or no written
  figure is **named in the status line**, never seated on the nearest use and
  never dropped. An extraction that finds no commercial use leaves a
  hand-entered mix alone.
- **The project page edits it** (`dsCom*`), saved through `writeProjectSummary`
  (`com` is a watched field) and synced to the cloud (`dsSyncToDB`).
- **Summary → calculator** rides `ws-calc-fill` `com` (absent on older
  projects, so their commercial rooms are untouched). No commercial room →
  one is seeded. One commercial room that differs → the summary is applied to
  it with a drift note, as the unit mix is for room 1. Several → nothing
  moves and the note says to update each room in the calculator.
- **Calculator → summary**: the results `summary.com` is the calculator's
  commercial rooms, so the project page shows what the calculator holds.

## Site preparation & construction stages (C&D) — PWC staff only (2026-09-17)

NSW councils want a Resource & Waste Management Plan covering site
preparation, construction and occupancy; the app did occupancy only. Steps 1–3
of the brief are built (record + estimator + DOCX appendix; facilities and
council profiles server-side; the Central Coast fillable-PDF field map).
Stage layers and calibration follow. Rules, tested in `tests/cd-stages.test.js`:

- **One canonical StageRecord per stage** (`cdEmptyStage`: description,
  contractor, workers comp, asbestos, hazardous, facilities, declarations,
  `materials[]`, recycling, journeys, risks, site-plan checklist,
  `estimatedWith`, `calibration`) at `p.stages.site_prep` /
  `p.stages.construction` — **server-authoritative through `app_data.stages`**
  both ways. Occupancy stays in its own shape for now (decided 2026-09-17:
  the calculator, layout, Collection Point and generator all read it, and a
  migration bought no output). Everything sits behind `wmpgIsStaff()` inside
  the generator; no new routes.
- **The estimator is parametric and transparent.** Rates are a **versioned
  JSON seed** (`#cd-rates-seed`, `cdRates()`) — the brief's §5 priors, which
  reproduce the Terrigal fixture exactly — never constants in code, and the
  version stamps every estimate. `cdEstimateSitePrep` / `cdEstimateConstruction`
  (pure) return the Central Coast 20-row superset in its order: a stream at or
  above the 10 m³ threshold (or one the council always wants a figure for —
  residual, excavation) gets a rounded quantity, its split
  (`cdSplit` from the seed's split table; excavation keeps the retained
  fraction on site) and a `basis` string naming the rule; **every other
  listed material is the council's "under 10 m³" tick with no figure**, except
  *Other* — that is what the submitted form did. A pre-1990 building makes
  asbestos **TBC (survey)** and never a guessed volume. Diverted = reuse +
  separated + unseparated × the council's recovery factor (0.8), so 12 m³ of
  packaging counts 10, as submitted; `cdDiversionPct` is over quantified rows.
- **An override is never overwritten.** Rows carry `source` (`estimate` ·
  `override` · `contractor`); `cdApplyEstimate` moves estimate rows only and
  keeps the fresh estimate beside an override (`estimate`) for the ↺. A hand
  edit in the form tags the row `override` (`cdSetMaterial`). Contractor
  quotes and dockets go in `calibration`, apart from estimates — the dataset
  a later "fit rates from history" job reads.
- **Pre-fill is templates, not generation** (`cdPrefill`, pure): one journey
  per key stream group with the council's **nine** touchpoints (generation ·
  capture · consolidation · transfer · on-site reuse · transfer to
  collection · collection point · vehicle access · off-site — the rows the
  council's own form has), destinations picked from the facilities table
  (licence numbers null until verified against the EPA register — renderers
  print *EPL TBC*; a `tbc` facility is marked), a missing street is a
  `[street]` placeholder; risks from the Terrigal rows as templates. Council
  profile (`cdCouncilProfile`: target, recovery factor, tick rule,
  renderers) by council-name match, NSW default otherwise.
- **Facilities and council profiles are server-side** (`cd_facilities`,
  `cd_council_profiles`; `sql/2026-09-17-cd-facilities.sql` — GRANTs + RLS,
  every signed-in user reads, `profiles.is_staff` writes, seeded with the
  seven Terrigal facilities and two profiles). `cdLoadRemote` runs per
  generator open for staff; `cdRates()` merges the rows over the JSON seed
  and says which it used (`facilitiesSource`, stated in the section note —
  "built-in seed … run the SQL" until the tables exist). The **rates**
  themselves stay the versioned seed. `cdSaveFacility` upserts from the
  section's form and never takes a licence number — that is typed in only
  after the EPA register is checked, so nothing prints an unverified EPL.
- **One node list feeds both renderers.** `cdAppendixNodes` (pure) builds the
  appendix as doc-model nodes — general information, declarations, the
  materials table with a total row and the diversion sentence, recycling,
  the journey table, risks, the ticked site-plan items; the preview renders
  them and `cdNodesXml` turns them into the master's own styles
  (`ProWaste-Heading3`, `ProWaste-Table`, captions). `cdTplAppendixE` (pure)
  replaces the master's Appendix E body under its own "Construction and
  demolition waste" `ProWaste-Appendices` heading (matched with tags and
  spaces stripped — Word splits the words across runs) up to the next
  appendix heading or the section end; no heading → not placed, export note.
- **The Central Coast RWMP form is the council's own PDF, filled — never
  redrawn.** The field map is a JSON seed (`#cd-ccc-map`, `cdCccMap()`)
  decoded from the form's own geometry: Part A, the page-3 and page-9 grids
  (quantity · reuse · recycled separated · recycled unseparated · landfill ·
  diverted per material, the under-10 m³ tick, the % cell), three journey
  columns and risk rows per stage, the site-plan checklists, Part D
  (occupancy, from the WMP's own rooms and bins) and the page-19
  declarations. `tests/fixtures/ccc_rwmp_fields.json` is every field's
  page, name, type and rect (structure only — never the filled form, which
  is client work) and §5 proves each mapped name exists, sits on its row and
  is the right kind. `cdCccValues` (pure) builds `{ text, checks, radios,
  notes }` from the stage records and the draft — §6 reproduces the
  submitted Terrigal grid, ticks and percentages by the form's own field
  names; a fourth journey or an extra risk row is a **note**, never dropped
  silently. `cdCccFill` (pdf-lib, loaded on demand from cdnjs like jsPDF)
  writes them and returns every field the PDF lacks **by name** — an old or
  different form is reported, not half-filled. Radio option names are read
  from the PDF at fill time (`Choice1` on this form, `/0` or `Yes`
  elsewhere). The blank form comes from the `pwc-templates` bucket
  (`ccc_rwmp_form.pdf`) with a per-device IndexedDB cache behind the ⬆
  button; the fill button appears only for a council whose profile lists
  the `pdf` renderer. **`sharedFields`**: the council's form has one field
  (`C9`) serving both the page-1 "site preparation completed" box and the
  page-3 asbestos tick, so they can only ever agree — the grid's value
  wins, page 1 does not claim it, and the export says so. Not built yet:
  stage layers, calibration capture / fit-rates, the tonnage view
  (densities are in the seed).

## Council requirements list (C3, revised 2026-09-15)

The "Requirements review queue" is gone. Each council has ONE persistent,
always-editable **Requirements list**, and the list IS the live data — there
is no approved state to graduate into. In `council_requirements`,
`status = 'approved'` now means *in the list* (the anon/authenticated read
policy keys on it, so every consumer is unchanged) and `'proposed'` is
retired (`sql/2026-09-15-requirements-list.sql` promotes any old queue rows
and adds `source` = `extraction` | `manual`). **Removing a row deletes it**
(2026-09-16): it used to be parked as `'rejected'` "for audit", which nobody
read and every tool hid; `sql/2026-09-16-requirements-hard-delete.sql`
purges those and nothing writes the status any more. Rules, all tested in
`tests/council-pipeline.test.js`:

- **Extraction is append-only.** `crqExtract` only ever INSERTs rows pinned
  to the document version it read; it never updates or deletes an existing
  row — an earlier run's rows, an older version's rows and hand-typed rows
  all survive every re-run and every new upload. A row whose stream cannot be
  resolved joins the list with the stream blank and the wording noted, and
  the list flags it ("⚠ stream to set") — never guessed, never dropped.
- **Duplicates are flagged, never merged.** `crqDupFlags` (pure) marks the
  NEWER of two rows of the same type and stream as a possible duplicate when
  they share a figure (value + unit + use class), the same clause across
  document versions, or mostly the same wording. Two facts under one clause
  in the same document are not duplicates. Removal is always a human act.
- **Add / inline edit / remove need no approval.** `crqAdd` inserts a live
  `source: 'manual'` row pinned to the council's serving document (a council
  with no document cannot hold rows — the FK is the data model, and the
  panel says so); `crqSave` saves a field as it is left; `crqRemove` /
  `crqRemoveSelected` **delete** — one row, or every ticked row at once
  (a checkbox per row, select-all over the rows the filter shows, the
  selection scoped to the council) — through one path (`crqRemoveRows`)
  and one confirmation that says it is a delete and names the rows. Removal
  is still a human act; nothing is parked. Every row keeps a source: the
  clause, or where it came from.
- **Serving is automatic.** `crqSyncServe(councilKey, name)` projects the
  council's WHOLE list — every live row across every version, plus manual
  rows — onto the serving guideline version's `requirements` JSONB after
  every change (extract, add, edit, remove). No Serve button.
- **Extraction continues past the length cap.** A council rate table can
  run to 100+ rows, well past one reply's cap — a single pass silently lost
  everything after the cut. `crqExtract` now loops (at most six passes):
  each continuation is told which clause/use/stream combinations are already
  captured and returns only what is missing; rows repeated across passes are
  dropped by key, a pass that adds nothing ends the loop, and a failed
  continuation keeps what was read and says so.
- **The rate table is TRANSCRIBED, not summarised** (`crqRateSweep`). A
  general "extract the requirements" pass reads a 50-row table as *some*
  rates, and asking for structured JSON over that table made it worse: the
  model summarises. Asked to **copy** it, it copies. So the sweep is two
  independent reads — a verbatim pipe-delimited **transcription**
  (`CRQ_SWEEP_TRANSCRIBE`) parsed by our own code, and a short label
  **manifest** (`CRQ_SWEEP_LIST`) that acts only as the **verifier**.
  Anything the manifest saw and the transcription did not is re-asked **by
  name**, once, and then REPORTED BY NAME — never a blind "continue", never
  assumed read. A failed manifest leaves the transcription standing; only a
  failed transcription is a failed sweep. Sweep rows join the general pass's
  dedupe.
- **`crqRateLines` / `crqRateCell` are pure and are where the table's
  structure is decided** — so it can be tested against the real table
  instead of trusting a model's idea of the right JSON shape. They handle
  split garbage/recycling columns, a single **combined** figure (carried as
  `stream: null, combined: true` — never halved), indented sub-rows under a
  heading (`"Assembly Rooms — Social"`), a bare figure taking its row's unit
  (`Car parks | 0 | 0L/100m²/day`), a rate of **0** as a real figure, and an
  unusual unit copied verbatim (`L/seats/screening` — which has no formula
  in the commercial table, so the row is captured, listed and reported
  rather than forced onto a unit the council did not write).
- **Generation rates go straight into the rate tables.** A
  `generation_rate` row is a rate, not a clause to list: `crqExtract` hands
  them to `crqWriteRates`, which maps each onto a `res_rates` row (dwelling
  type via `crxResUnit`, L/week per dwelling — per day ×7, per fortnight ÷2)
  or a `com_rates` row (use matched to `com_uses` by label; the unit mapped
  onto the calculator's exact formula keys by `crqComBasis`, per m² → per
  100 m²) and INSERTs the ones the table does not already hold. **The unit's
  basis picks between use VARIANTS**: the uses list carries per-bed,
  per-m² and per-occupant versions of the same premises, so `crqUseBasis` +
  `CRQ_UNIT_BASIS` keep a per-100 m² rate off the per-bed row, and refuse
  with the mismatch named when no matching variant exists. A **combined**
  garbage-and-recycling figure is labelled as such and never split
  automatically — the split is a judgement call, typed into the report's own
  GW/REC boxes (`crqPlaceSplit`), which writes the garbage half onto the row
  and a `source: 'manual'` recycling sibling under the same clause. — never an
  upsert, so an existing rate is never overwritten (the extraction's commercial sync excepted — see "Per-council commercial lists"). Anything that would need
  a guess (no dwelling type, an unknown use, a unit with no formula) is
  reported with the reason and typed in by hand — or resolved in the rates
  report itself, whose picker can also CREATE a commercial use
  (`crqUseCode` derives the code, the row is inserted into `com_uses` and
  appears at once in the commercial table's picker). **A premises is never
  relabelled onto a lookalike**: the wording is read for a use only when the
  row names no premises of its own (a *broad* class), and generic words that
  name a KIND of premises rather than one — "retail", "store", "goods",
  "house" (`CRQ_GENERIC_WORDS`) — never carry a match, because "Retail store
  (non-food)" seated on "General retail" is how one premises' figure lands
  under another's name. Two premises claiming one cell are BOTH named in the
  report (`out.clashes`) — first-wins is not silence. No list, no diff, no
  approve button: edit them in the tables, then ⬆ Publish to live. The
  clause still serves the checker's citations via `crqSyncServe`; the
  Requirements list never shows it (`CRQ_RATE_TYPES`, `crqIsRate`). Not
  built: version-to-version diffing.

### State-level guideline documents (2026-11-02, Lachy)

Admin › Rates & Councils with Scope on **State defaults** is a scope of its
own: the state's guideline documents, its requirements list and the state
rates. Tested in `tests/state-guidelines.test.js`.

- **Same table, a key no council can have.** A state document is a
  `council_guidelines` row with `council_key = 'state:<ST>'`
  (`wpStateGuideKey` / `wpGuideStateOf`, pure). `council_name` is
  `"<ST> — state guidelines"`. `cgSlug` only makes `[a-z0-9_]`, so no council
  key can collide. Files go to `guidelines/_state/<ST>/`. No SQL was needed.
- **Every council reader refuses a state row**, whatever its name reads:
  - the platform bridge `glBridgeServingRow` (`glBridgeStateRow` reads the
    state by key);
  - the checker's `cgFetchStructured`, the WMP's `wmpgPickGuideline` /
    `creqLoad` / `wmpgCouncilChoices`;
  - the admin council picker, `crqSyncServe`'s name fallback and the layout
    warnings (`wsCouncilReqsRefresh`).

  The admin library and requirements list filter through `cgScopeMatchesRow`:
  a state scope shows only that state's rows, and a council scope never shows
  them.
- **Rates.** A state document's extraction writes the state rows
  (`council_value` null) and nothing else. `crqWriteRates` takes the state
  from the key and does no council lookup. `crqRateToTable` refuses a state
  document a council value, and still refuses a council document without
  one. Residential stays add-only. The state commercial list takes adds and
  updates, but is **never trimmed or cleared** by a read (every council
  without its own list leans on it) and never touches `com_own`. *⤓ Extract
  from the guideline PDF* (residential table) reads the state document at
  State defaults.
- **The fallback is one rule, `wpGuideServing` (pure):**
  1. the council's own document when it serves requirements;
  2. else the state's when IT does (carrying a requirement-less council PDF
     as `councilDoc`, so it can be said);
  3. else whichever document exists, council first.

  Rates already fell back to state rows and are unchanged.
- **The fallback is stated wherever it is used:**
  - the checker card ("State fallback — no council requirements on file") and
    the scan prompt ("STRUCTURED STATE REQUIREMENTS … STATE FALLBACK"), with
    `checkedAgainst.scope`;
  - the WMP compliance document (`complianceSrc.kind = 'state'`,
    `wmpgPickStateGuideline`, used only when the council has no document) and
    the requirements pack (`creqSource.scope`);
  - the layout's advisory header.

  The built-in `STATE_GUIDELINES` names remain the last resort when a state
  has no document.

### Several documents per council or state (2026-11-02, Lachy)

A council can publish a DCP chapter and a waste guide, separate residential
and commercial documents, an appendix, a checklist. Each is a **document**
with its own versions. Tested in `tests/guideline-docs.test.js`. Needs
`sql/2026-11-02-guideline-documents.sql`; until it runs, the app behaves as
before (one document per council, every upload the next version of it), and
the library says so (`cgDocsSchema` / `crqRateProvenance` probe the columns).

- **Data.** `council_guidelines` adds:
  - `doc_slot`: which document a row is a version of. Every existing row is
    `'main'`.
  - `doc_title`.
  - `doc_kind`: guideline · dcp · appendix · checklist · reference.
  - `applies_to`: all · residential · commercial.

  Versions number and supersede **per document** (`cgInsertVersion`, unique
  `(council_key, doc_slot, version)`), so a new version of one document
  leaves the council's other documents current. `com_rates.source_doc` /
  `res_rates.source_doc` (`<council_key>#<doc_slot>`, `crqDocSource`) record
  which document an extracted rate came from.
- **Upload** (`cgStoreDocument` → `cgDocFieldsPlan`, pure): *a new document*
  (the scope's first document is `'main'`, later ones get a fresh slot) or
  *new version of: X*, which keeps X's slot, name and tags. The library shows
  **one card per document** (`cgScopeDocs`, `wpGuideDocs` pure), each with its
  own Extract / Edit / Retire, and inline name / kind / applies-to editors
  (`cgDocMetaSave`, which re-tags every version and re-projects the list).
- **One requirements list per council or state.** Every document's rows are
  projected onto the council's **primary** row (`wpGuidePrimary`: the live
  `'main'` document, else the newest live one), and every reader finds it
  with `wpGuidePickServing` (pure; the checker iframe's mirror is
  `cgPickServing`, pinned by a test). `crqToLegacy(rows, docs)` gives a row
  its document's applies-to when the document is residential- or
  commercial-only. When the council has several documents, it also prefixes
  the clause with the document's name ("DCP Part B3 · cl 4.2"). The admin list
  filters by document (*From: …*) and names the document in its From column.
- **Checklists** are extracted into the requirements list (rows carry
  `checklist: true`) and are **never read for rates**: no sweep, no write to
  the rate tables.
- **Rates follow the document** (`crqWriteRates`):
  - a residential-only document never writes commercial rates, and never
    syncs the commercial list; a commercial-only one never writes residential
    rates (`crqDocAppliesBlock`, pure);
  - every written or updated rate is tagged with its document;
  - with other documents on record, a re-read removes only rates **its own
    document** wrote, and never clears the list (`crqComSyncMayDelete`
    `owned`). Rates from another document, or typed by hand, are kept and
    reported. Without the provenance column, the earlier guard holds:
    nothing is removed.
  - "other documents" means other `doc_slot`s once the schema has them, so a
    new version of the same document can remove its dropped rates again.
- **State fallback per development type** (`wpGuideMergeState`, pure;
  checker mirror `cgMergeState`):
  - a council with no requirements at all is served the state's (scope
    `'state'`);
  - a council covering only one type keeps its own and takes the state's
    items for the type it lacks, plus the state's general ones. Each is
    marked `stateFallback`, with its clause prefixed "NSW state ·".

  The checker card, the WMP requirements panel and the bridge reply
  (`stateFilled`) say so.
- **The WMP** names every current document that applies
  (`wmpgPickGuidelines`, pure): checklists are left out, a document for the
  other development type is left out when something still applies, and
  nothing is filtered to an empty list. `d.compliance` joins them with "; ",
  `complianceSrc.docs` lists them, and **§1.5 gets one line per document**
  (`wmpgCouncilGuidelineLines`; `guidelinesCouncil` holds one string or an
  array). `creqEvaluate` checks commercial requirements on a project with a
  commercial component (`wmpgShape`).

### Two guardrails on rate extraction (2026-09-14)

Both are **refusals**, both are tested in `tests/council-pipeline.test.js`,
and neither is a UI preference to be traded away for convenience. They exist
because a wrong rate on an issued drawing reads as the council's own number.

**1 — A combined figure is never force-fit into GW/REC.** Where a guideline
states ONE figure covering garbage and recycling together (Northern Beaches
has seven: Automotive 3350, Camera shop 130, Domestic appliance 50, Domestic
hardware 40, Fabric 40, Florist 1170, Newsagent 80), that figure is neither a
garbage rate nor a recycling rate. `crqRateToTable` **refuses** it and never
divides, apportions or assigns it to one stream; the rates report **holds**
it in its own section (`crqIsCombined`, pure), shows the council's figure
verbatim, and says the rate tables have no combined type yet — a pending
schema decision, surfaced rather than worked around. Nothing is written for
a held row until that type lands. `crqPlaceSplit` survives only as an
explicit disclosure ("record a split myself") that requires both halves,
states on screen that the numbers are the user's and not the council's, and
records the split on the row as a human act (`source: 'manual'`, same
clause). Inventing a split deliberately would be worse than the accidental
80-instead-of-50 bleed that prompted these rules.

**2 — The use taxonomy grows only from a person or a guideline that names
the use** (revised 2026-10-19 by Lachy's decision; it used to be "never on
its own"). `com_uses` is written in exactly three functions, and a test
enforces it:

- `crqPlaceFixed` — the rates report's "+ new use…";
- `rdbComTypedUse` — the commercial table's "+ type a new use…";
- `crqComSyncApply` — the extraction's sync, and only for a `newUse` that
  `crqRateToTable` planned for a premises the guideline **names**.

A broad class ("commercial") still never becomes a use, and a premises is
still never seated on a lookalike. What the engine cannot place surfaces as
**not placed**, with the create-a-use action on the row.

Not decided by these guardrails, and deliberately left open: how a
combined-rate type is structured in the data model and the calculator, and
the final shape of the not-placed review state.

Matching is by registry value first, then normalised council name —
`glBridgeNorm` (parent) and `councilKey` (calculator) must stay identical; a
test compares them.

**Downstream:** the results payload carries `method` and `cycle` per target —
the council's own week letter (`A`/`B`) when the row still runs on the council
cadence, else `W`/`F`/`M` from the frequency — and a `presentation` block
naming the cadence's source. The Collection Point:

- **Kerbside methods** → the kerb line. Scenarios come from the cycles
  (`wsCollectCyclesFromTargets` → `wsCollectSchedule(streams, saved, calc)`:
  panel edit → calculator → default pattern): weekly and monthly streams in
  every week, A/B alternating, OFF never — the busiest week is the design case,
  so the kerb shows the weekly bins plus the larger of the two alternating
  fortnights (plus monthly), never every stream at once.
- **Bulk collection point / private shared bin collection** → a drawn
  **Collection point area** (zone type `COLLECT`, drawn through the zone
  polygon tool from the tab's own button). `wsCollectBulk` packs **every**
  bulk-method bin, all streams at once — neither service alternates weeks —
  first-fit across the areas via `wsPackBins`; the verdict counts what does
  not fit. DXF: `A-COLLECT-BINS`.
- **The tab shows the calculator's bin set before anything is drawn.**
  `wsCollectCompute` returns null only when there is no kerb, no area *and*
  no schedule; with a schedule and nothing traced it lists the design-week
  bins per stream (`wsCollectBinSummary`, pure) and says which alternating
  week won and why, so the user traces the kerb knowing what must fit. A
  fresh calculator payload refreshes the open tab (`wsLayoutSetTargets`). Bin
  labels are the **scheduled size**; the footprint is the record's, and a
  borrowed footprint (a size whose record has no W×D, placed as the nearest
  sized record) is flagged with the fix, never relabelled. The DXF still
  carries kerb content only once a kerb or area exists.
- Bin types resolve against the **live** bin list
  (`wsCollectBins(targets, streams, types)`) — library ids used to miss the
  built-in lookup and silently empty the kerb.
- **Kerb and collection point bins are real placed bins.** Committing a
  kerb (Enter, double-click or the panel's ✓ Finish kerb) runs
  `wsCollectPlaceBins`; drawing a `COLLECT` zone runs
  `wsCollectPlaceAreaBins`. Both go through `wsCollectMaterialise`, which
  turns the pack (`wsCollectKerbBinPoses` / `wsCollectAreaBinPoses`, pure)
  into `slot.bins` entries tagged `kerb: <kerbId>` or `collectArea:
  <zoneId>` — from then on they select, drag, rotate and delete like any
  bin, print on the sheet and export to `A-KERB-BINS` / `A-COLLECT-BINS`.
  The engine never draws ghost bins on the canvas. Such a bin is
  **presentation, not storage** (`wsIsPresentationBin`):
  `wsLayoutPlacedCount`, `wsLayoutUntagged`, the targets
  fallback and `wsTagBinsToRooms` all leave it out — an area drawn inside
  the bin room must not double-count the schedule. Deleting a kerb deletes
  its bins (stated on the button); deleting the zone prunes its bins
  (`wsCollectPruneAreaBins` on every delete path); both undoable. Flipping
  the kerb side re-places; the panel's re-place buttons snap moved bins back
  to the pack. The kerb LINE (trace, committed line, blocked stretches)
  renders into `ws-layer-binroom`, so the Bin room layer toggle hides it. No
  verdict text on the drawing — only the "don't fit" mark when the busiest
  week overflows.

Not built (its own brief): equipment **categories** with distinct calculation
branches — balers, transpackers, organics processors. Today anything with a
compaction ratio is "compaction equipment", collectable or plant; see the
Equipment section.

## Plans: replace, stage slots, revision (2026-09-18)

A project's plan is replaceable from inside the Design tab, and PWC staff get
one plan and one layer state per C&D stage. Rules, tested in
`tests/plan-slots.test.js`:

- **ONE way a PDF becomes a plan: `wsSetProjectPlan(projectId, buf, name,
  { stage, file, docId, keepOld })`.** The empty-state upload, the float bar's
  **⇄ Plan** button, a PDF dropped on the loaded canvas (`wsOnDrop`), the
  Documents grid's *Open in Design* and the stage slots all come here. It
  files the new PDF as a Plans document (unless it already is one), stores it
  through `storeProjectPdf` (which stamps `pdf_name` + `pdf_rev` on the
  record for the stage), and **keeps the plan being replaced**: if it has no
  card in the Documents grid (`wsFileOldPlan`), its bytes are filed first.
  Replacing a plan never discards one. The identical file (same revision)
  is a stated no-op. **One current plan (2026-10-29):** the Documents grid
  tags the plan in Design "✓ In Design" (`wpDocsInDesign`, pure; by file
  name, newest copy, per stage), and every other plan PDF is
  **Superseded** (`wpDocPlanState`, pure): greyed, main button Download,
  and *⋯ › Make this the current plan…* (`docMakeCurrentPlan`, asks first
  — the one drawing stays put, check scale and pages) is the deliberate way
  back. Letters, reports, exports and DXF underlays are untouched; with no
  plan in Design yet every plan still offers Open in Design.
- **Placed work stays where it was, and the status line says so.** Layout,
  swept paths and markups are keyed by page number in canvas pixels; a
  replacement keeps them at their page and position and keeps the current
  page when the new file has it. Nothing re-fits — the note
  (`wsPlanReplaceNote`, pure) counts what was kept (`wsPlanPlacedCount`,
  pure), names the scale to check (scale is **per stage**, not per plan) and
  says where the old plan went. A re-issued sheet at a new scale or with
  pages reordered leaves the layout over the wrong linework until the user
  fixes it: stated, not silently corrected.
- **Slots (`wpPlanSlot`, pure).** Occupancy keeps the legacy keys exactly
  (IDB key = projectId, cloud `{uid}/{projectId}.pdf`, `p.pdf_name`), so no
  existing project changes. A stage's plan is `projectId:stage:<stage>` /
  `{uid}/{projectId}.<stage>.pdf` with metadata at
  `p.stage_plans[stage] = { pdf_name, pdf_rev }` (`wpPlanMeta` /
  `wpPlanMetaSet`, pure). Both travel in `app_data`, so the change is
  schema-free. `WP_PLAN_STAGES` is the registry; cross-block readers use
  `wpPlanStages()` / `wpPlanStage()`.
- **Stage slots are PWC staff only** — `wsStageAllowed()` is the single gate
  (it is `wmpgIsStaff()`, the C&D generator's own), checked in `wsStageSet`,
  `docOpenInDesign` and the menu/switcher renderers. A non-staff user never
  sees the switcher, and every stage request falls back to occupancy.
- **Exactly one stage is LIVE** in `WS_LAYOUT` / `WS_SWEPT` / `WS`; the
  others rest in `WS_STAGE.park[stage]` in the draft's own shape
  (`wsStagePack`, pure: layoutData, sweptByPage, currentPage, scale, paper).
  The bin calculator targets, provision streams and project summary are
  occupancy facts shared by every stage and are never parked. **Occupancy is
  saved at the top level of the draft**, where the WMP generator, project
  open and crash recovery already look; the other stages sit under
  `draft.stages` (`wsStageDraft`, pure). When a stage is live, occupancy comes
  from the park, else from the last saved draft — never from the live stage
  and never blanked. The reconciliation snapshot is always occupancy's
  (`wsOccupancySlot`): a demolition layout must not become the WMP's bins.
- **A project always opens on occupancy**; `wsOpenProject(project, { stage })`
  (from the grid's staff-only *Use as stage plan* entries) switches after the
  state loads. A stage with no plan shows its own empty state, with **⧉ Start
  from the project's plans** copying the occupancy plan into the stage's slot
  — independent from then on — beside its own upload. Opening a project with
  no plan while another project's plan is on the canvas now shows the empty
  state instead of the stale sheet.

Not built: the stage named on the exported sheet's title block, and any
stage layer content of its own (stockpiles, C&D bins) — the stage canvas
carries the same tools as occupancy today.

## Layout: rooms, schedules and bins

Three things interact in the layout generator, and the link between them is
containment:

| Thing | Lives in | Means |
| --- | --- | --- |
| Bin-calculator room card | `WS_CALC_ROOMS` | what a room **requires** |
| Drawn polygon room | `slot.rooms` | where it **is** on the plan |
| Bin | `slot.bins` | what has been **placed** |

- Every drawn room has a stable `id` (`wsRoomNewId`). Legacy saves predate it, so
  `wsLayoutSlot()` calls `wsEnsureRoomIds()` on every access — that is the single
  choke point, don't scatter id assignment.
- A bin belongs to the drawn room whose polygon contains its **centre**
  (`bin.roomId`, set by `wsBinRoomId`). This is the same containment rule
  equipment already used for `calcRoom`, generalised to any polygon. Retag with
  `wsTagBinsToRooms()` after anything that moves a bin or changes an outline —
  a stale tag keeps counting toward a room the bin has left.
- `room.calcRoom` assigns a schedule; `room.streams` optionally narrows it to a
  subset so two drawn rooms can split one calculator card (residential vs
  commercial). `null`/`[]` both mean "the whole schedule" — never store a subset
  that happens to be complete.
- `wsRoomReconcile(roomId, targets, bins)` is the single source of truth for the
  chip, the pill and the status line. Green means every stream meets its
  requirement; surplus satisfies but is flagged `over`.

`wsRoomAtPt`, `wsBinRoomId`, `wsTagBinsToRooms`, `wsRoomTargets` and
`wsRoomReconcile` are **pure** — geometry and plain objects in, plain objects out,
no DOM and no globals. Keep them that way; they are what `tests/layout-rooms.test.js`
covers. Rendering and pill wiring sit on top and are not unit-tested.

Deleting a room removes the outline only — the bins inside stay on the plan and
are untagged. Never silently discard placed work.

### Editing rooms

Rooms are editable polygons. The pure operations (`wsRoomTranslate`,
`wsRoomMoveVertex`, `wsRoomInsertVertex`, `wsRoomDeleteVertex`, `wsRoomDragMove`)
keep `pts` and the derived `x1/y1/x2/y2` box in sync via `wsRoomSyncBBox` — older
code still reads the box, so never move points without resyncing.

- **Hit-test order is load-bearing.** A selected room's corner and edge-midpoint
  handles are grabbed *before* contents (same convention as the aisle end handles);
  the room *interior* is grabbed *last*, after bins, chutes, equipment and
  callouts. A room grab sets `WS.isPanning = false` like every other grab.
- A whole-room drag translates what is **tagged** to the room, not what currently
  falls inside it — a bin deliberately parked outside stays put.
- Any room edit retags on drag end (`wsTagBinsToRooms` for both bins and equip)
  and re-renders, so reconciliation needs no separate bookkeeping.
- A polygon never drops below three corners.

Chips are placed by `wsRoomChipAnchor` (outside the outline — above the top edge,
flipping below when the room is hard against the top of the sheet) and gated by
`wsRoomChipState`, which returns the CSS classes. **The class names and the CSS
must agree**: `.ws-chip.ok` collapses to a ✓ badge, `:hover`/`.sel` expands it,
and `#ws-overlay-svg.ws-hide-labels .ws-chip` hides the whole group with the
Labels layer. Room line style is *not* exported to DXF (the entity writer emits
layer and colour only, no linetype group code), so screen styling is free to
change — a test guards that assumption.

## Chutes and receivers

The chute-angle geometry mirrors the "Chute Angle" tab of `PW_WMP_Master.xlsm`
(Method 1): per level, `drop = (ffl_above − ffl) − termH×[terminate] −
slab×[not deflecting_above]`; the max horizontal transition is
`Σ drop×tan(θ)` over deflecting levels. Pure functions (`wsChuteLevelDrops`,
`wsChuteRmaxM`, `wsChuteOpeningGeom`) are covered by
`tests/chute-geometry.test.js`; the reference case is 3100 FFH / 300 slab /
1330 bin → drop 1.47 m, r_max 1.47 m @45°, 0.609 m @22.5°.

- **3100 / 300 / 150 / 22.5° are defaults, set in `normChute` only** — every
  value is per-room editable in the calc chute editor, and a room carrying a
  `levels_mm` array uses the full multi-level table instead of the two-level
  default. Angles: GW/ORG 45°; REC prefers 22.5°, may be raised to 45° as a
  stated worst case — past 22.5° every REC receiver is tagged in warnings.
- **Chute linework is royal blue `#4169E1`** (symbol, connectors, drag-only
  radius circles); red `#E06B4E` only past r_max, always with the breach
  named. Not a stream or zone colour. DXF: symbol + connectors on `CHUTE`
  (ACI 5), receivers on `E-CHUTE-RECV`.
- **Placement has three ways in, all through `wsChutePlaceFor`**: the calc
  toggle (`wsChuteSyncFromCalc`, runs on every calc payload — it never sweeps
  when the payload is empty), the room-card drop, and the card's by-hand
  button (`wsLayoutChuteMode`). A same-shape calc edit refreshes metadata but
  keeps dragged receiver positions.
- **Receivers are library records** (`equipment.category = 'chute_receiver'`,
  keys `LIB_<code>`), merged over the `RECV_SPECS`/`WS_RECV_SPECS` built-ins
  which stay as the offline fallback. Anything containing a compactor is
  garbage-only, enforced in `recvOptsFor` regardless of the record. A
  receiver-bundled compactor IS the room's compaction plant (record's own
  ratio, footprint counted once); index/carousel bin counts floor the
  collection-bin count because those bins exist physically.
- **Receivers draw like placed bins and sit UNDER the chute (2026-10-19).**
  A bin receiver, and the bins inside an index or carousel, are solid stream
  fills with the `wsShade` 1 px outline and lid band (`recvBin`), the same
  look as a placed bin; compactors and unknown sizes keep the outline box.
  Paint order inside each chute is receivers → chute symbol/connectors →
  labels (`grpR`, `grp`, `grpL`), so the chute reads as over the bins.
- **A receiver rotates independently of its chute.** `opening.rrot` is its
  own angle; `wsRecvRot(ch, o)` (pure) is the one reader — `rrot` when set,
  else the chute's `rot` (so old drawings are unchanged). Hit-test, keep-outs,
  manoeuvre obstacles and the DXF all read it. Select a receiver (`selKind
  'recv'`, `selOp` = opening index) and use R or its ⟳ handle; Shift snaps to
  15°. Rotating the chute carries a receiver that has its own angle round by
  the same amount, so it keeps its angle relative to the chute.

## Equipment, compaction and reconciliation

A placed item references the equipment library **by id** (`equipmentId`) and carries
the stream it was assigned **at placement**. Both matter:

- **By id, never by name.** Name-keyed lookup was the workbook’s approach; a rename
  silently repointed a record. `wsEquipLibrary()` keys on id.
- **Assigned once, explicitly.** `wsEquipAssignStream()` resolves the user’s current
  stream against the record’s allowable set at placement time. It is never re-derived
  later, and `inferStreams()` is not consulted in this path. Library `streams[]` is
  picker metadata: **empty = unrestricted, populated = physically restricted**.

Two pairing kinds, and the difference is not cosmetic:

| | Means | Effect |
| --- | --- | --- |
| `densify` | same container, less volume in it | bin count drops, stream survives |
| `convert` | material leaves the stream in a new form | input volume removed, paired output emitted with its own footprint and collection line |

**The two invariants are refusals, not warnings.** A ratio that fires without its
counterpart silently destroys material on a compliance drawing:

- **A** — `convert` must resolve its paired output. If it cannot, the ratio does
  **not** apply and the reason is reported.
- **B** — a chute compactor must have a `receiver` allocated in the same room. Same
  rule: no receiver, no ratio, and say so.

Three deliberate refusals to guess, all tested:

- A ratio ≤ 1 is ignored, never applied — it would *inflate* a requirement.
- Missing bin capacity or frequency returns **null, not 0**. "No bins required" and
  "nobody filled this in" must not print the same.
- A target with no volume basis is **never compacted**; the row is flagged
  `needsVolume`. A count approximation double-rounds and would disagree with the
  calculator and the WMP.

`wsRoomReconcileLive()` is the single entry point. The room pill, the project
snapshot and the WMP generator all read it, so they cannot drift apart — three
callers each computing the number slightly differently is how a document ends up
disagreeing with its own drawing. The WMP links rooms by **calculator room id**
(`room.srcId` ↔ `room.calcRoom`), never by name.

Volumes reach the layout as **data only**. The panel shows counts; a test asserts no
volume key reaches the room view.

**Stream values must be resolved, never matched.** `equipment.streams` has been
written in three vocabularies over the life of the table: canonical ids (`paper`),
`WS_STREAMS` labels (`Paper/Card`), and the bin calculator’s display names
(`Paper & cardboard`, `General waste`, `Commingled recycling`). `wsStreamId()`
collapses all three onto the canonical id — case, punctuation and `&` vs `and` are
noise. A bare `indexOf` against the id list reads every calculator-vocabulary name
as "serves no stream", which is what silently made three live rows **unplaceable**:
they appeared in the picker and clicking the plan did nothing.

That is also why **a restriction nobody can read is not a restriction.** When every
stored value fails to resolve, the item falls back to *unrestricted* and the bad
values are reported by `wsEquipStreamIssues()` at placement time. Refusing on
unreadable metadata blocks real work over a data-entry error. This does not weaken
the invariant — populated **and readable** still restricts, and that is tested.

Legacy instances (no `equipmentId`) are mapped by code where one matches and
otherwise **preserved and flagged `legacy`** — guessing at the nearest record would
silently change what an old drawing says.

## Provision streams and zones

**Provision streams** are things a development must provide for but which have no
generation rate — you cannot compute litres of e-waste per dwelling per week. They
are therefore absent from the bin calculator by design (a test asserts no provision
id is ever a calculator stream) and reconcile as a **presence check**, never a count.
Custom ids are namespaced `custom:` so a future predefined stream can never be
shadowed. Assignment and management both live in the **room side panel** — never on
the canvas; a presence check is a checklist, not a drawing.

**Zones** are floor-area *claims*, not equipment records: no capacity, no compaction
ratio, never in a collection table. They are placeable from the Zones palette, share
the aisle end-handle drag (the claimed area is the point), and export to their own
DXF layer — stable per type, or derived from the label for a custom zone, truncated
on word boundaries.

A zone and an access aisle can **never** share a colour. One expression decides it.

**Zone palette (2026-09-21).** Picking a zone type offers its default W×D but
**never overwrites a size the user typed** (`wsZoneDimOnPick`, pure: only an
empty field, or one still holding the previous pick's own default, takes the
new default) — typing the dimensions first and then picking the type is the
natural order. A **Custom zone takes the caption typed in the palette**
(`wsZoneLabelFor`, pure; read at the click like the W×D, and by the polygon
draw), and any placed zone renames on **double-click** (`wsZoneRenameAt`,
undoable). A caption is presentation: reconciliation and the provision link key
on `zoneType` / `allow` ids, so a predefined type keeps its own label whatever
is typed, and a custom zone's DXF layer follows its caption (`wsZoneDxfLayer`).

## Sheet export

`wsExportPDF()` opens the export dialog; `wsSheetExport()` builds an A3 landscape
sheet — plan viewport above a title block strip.

**The stated scale must be physically true.** "1:200@A3" means 1 mm of paper is
exactly 200 mm on site. That only holds because the crop window is derived *from*
the scale (`wsSheetCropPx`), never the drawing fitted to the page. Do not add a
fit-to-page path; if the content does not fit, the sheet crops and the dialog
says so before export.

- `window.print()` is **not** viable for this. Paper size, margins and Chrome's
  default "fit to printable area" belong to the browser, which silently rescales.
  jsPDF places content at exact millimetres; svg2pdf converts the overlay to
  vector. Both load from CDN and are optional at run time — export reports a
  clear error rather than producing a wrong sheet.
- The plan underlay is a rendered PDF page, so it exports as high-DPI raster
  (re-rendered through pdf.js at export DPI, not upscaled from the screen canvas).
  Annotation is vector, with a raster fallback if svg2pdf chokes — the fallback is
  reported in the status line, never silent.
- Export renders **currently visible layers**. Hidden layer groups are removed
  from the overlay clone outright rather than relied upon to stay styled off.
- Editing chrome must never print: the selection is cleared and re-rendered before
  export and restored in a `finally`.
- `wsLegendItems` lists only styles that are both on a visible layer and actually
  present on the page — an unplaced stream gets no swatch.
- Default scale: the plan's own scale when the visible extent fits at it,
  otherwise the most detailed standard that does. 1:50 is not offered, so a plan
  set to it falls through to 1:100 — stating a coarser scale is always safe,
  stating a finer one never is.

**The base plan is screened back to 60% on export.** The sheet is an overlay on
someone else’s drawing, so the waste layout, markups and swept paths have to be
the figure and the architect’s linework the ground. `wsPlanScreenAlpha()` bounds
it to `[0.05, 1]` — never fully transparent, because a blank underlay would drop
the base plan with no error at all — and `null`/`''` fall back to the default
rather than to `Number(null) === 0`.

Two things about how it is applied:

- It is composited **against white**, inside `wsSheetRenderUnderlay()`. Alpha over
  a white ground lightens every tone toward paper, which is what "screened" means
  on a drawing. Alpha over whatever happens to be behind it would just make the
  plan translucent.
- It touches the **raster underlay only**. Annotation is the thing screening exists
  to make readable, so fading it too would be self-defeating. A test asserts the
  vector path never passes through that canvas.

Screen editing stays at full contrast — this is an export concern, not a view mode.

The DXF export is a separate path and is unaffected by any of this.

## Markups

Markup tools live in a floating collapsible card (`#ws-markup-panel`) below the
Layers card, both inside `#ws-side-stack`. They work from **any** tab, which is
why:

- `wsMarkSuspend()` parks the currently armed tool (`WS._mode` plus its
  in-progress state) and `wsMarkExit()` puts it back. Markup finish, callout
  finish and Escape all route through `wsMarkExit`, never `wsLayoutEndMode` —
  ending the mode outright is what discards the parked tool.
- The layout keydown handler bails on `!WS_LAYOUT.tabActive` *unless* the mode is
  `layoutmark`, so Enter/Escape still close a markup started from another tab.
- The pan guard keys off `#ws-side-stack`, so clicks on either card never pan.

## Ramp section mode

The swept tab's `⛰ Ramp section…` launcher opens `#ws-ramp-modal`: a longitudinal
grade-clearance check (scrape / ground-out at grade changes), separate from the
plan-view canvas. The engine is pure and lives at column 0 near `WS_VEH`
(`tests/ramp-section.test.js` covers it):

- **The model is the segment table** — `{grade %, len m horizontal run}` per
  segment, travel in +x. The uploaded section drawing is a tracing backdrop
  only (same contract as the admin shape tracer): calibrate with two points +
  a metre distance, trace the surface, and `wsRampSegsFromTrace` merges the
  near-collinear clicks into segments. Nothing from the image is stored;
  `slot.ramp` persists segments + vehicle + hand-entered heights.
- **Underside = three flat lines** (the brief's own parameters): front-overhang
  underside `gcf`, belly `gcm`, rear-overhang `gcr`, heights above ground on
  the flat, rigid perpendicular to the wheelbase chord. `wsRampScan` walks both
  wheel contacts along the profile (`wsRampPose` solves the chord = wheelbase)
  and measures clearance **vertically** — a negative number is mm of
  interference. On flat ground each feature reads exactly its entered height.
- **Heights come from the vehicle library** (`contractors.gc_front_m`,
  `gc_rear_m`, and the pre-existing `ground_clearance_m` for the belly). Null
  falls back to `WS_RAMP_SEC_DEFAULTS` per category and the result is flagged
  **assumed** everywhere it appears, snapshot included — a scrape verdict on a
  guessed sump height is not a verdict.
- **AS 2890.1 is a labelled light-vehicle REFERENCE, not the truck verdict.**
  `wsRampTransitionCheck` takes its rule as data (`WS_RAMP_RULES`); the
  clearance scan is the commercial-vehicle check (the AS 2890.2 template
  method). A vertex passes when the grade change is within the rule, so the
  standard's own remedy — a half-grade transition segment — passes naturally.
- A profile shorter than the wheelbase is reported (`short: true`), never
  padded with invented ground; overhang tips past the profile ends are judged
  against the end segment's grade extended.

## Manoeuvrability checks (layout tab)

**PWC staff only (2026-12-28):** `wsManAllowed()` gates the panel (ships hidden)
and every way a check starts.

The "Can it be wheeled?" panel animates a bin/equipment footprint along
user-clicked waypoints and checks every pose — travel, chute bin swap (two
runs + a swept-envelope conflict test), spin-in-place, and an automated
easy-to-reach peel. Engine is pure, column 0, next to the wsFp* SAT section
it builds on (`tests/manoeuvre.test.js`):

- **Two-tier turning model**: small MGBs (≤ 360L) pivot on the spot; 660L+
  and large equipment turn wide on an effective radius (fillet arcs, clamped
  and *flagged* when a corner is too sharp). Per-record override via
  `equipment.turn_type` / `turn_radius_mm`; everything else is a size-based
  default and the result says the behaviour is **assumed**.
- **Walls are door-trimmed segments** (`wsManWalls`): doorway spans are cut
  out of the room edges, so passing through a door is legal and brushing the
  jamb still counts. Aisles, zones and doors are walkable; fixtures, chutes,
  receivers and other bins are obstacles.
- **The operator zone is a separate verdict.** A person-width strip trails
  the bin; a route can fit the bin and still squeeze the pusher — that reads
  amber, never silently green.
- **Access peel** (`wsManAccess`): a bin is directly takeable when it can
  slide out along one of its own axes by its diagonal plus a hand's-width;
  peeling rounds give tiers. Tiers count *rounds of clearing*, not exact bins
  — the UI says so.
- **Friendly on the surface, numbers underneath.** Building managers and
  cleaners see this panel: canvas labels stay plain ("stuck here", "tight for
  the pusher"); mm values live under "Numbers for the report", the PNG
  snapshot and the DXF.
- **Export hygiene**: the overlay is editing chrome — `wsSheetOverlayClone`
  strips `#ws-man-overlay`, so a paused animation never prints. The DXF
  envelope (corner traces + endpoints on `A-WASTE-MAN`, ACI 6) is written
  ONLY while a check is live on screen — an issued DXF never grows silent
  extra content.

## Collection Point (kerbside presentation)

Its own tool tab (Layout → **Collection Point** → Swept Paths): does the kerb
frontage physically fit every bin on collection day? Engine is pure, column 0,
after the manoeuvrability engine (`tests/collection-point.test.js`):

- **The kerb is a traced polyline parameterised by arc length** (`slot.collect
  .kerbs`, each `kind: 'line'`). Obstructions project onto it as exclusion
  intervals (default width per street-furniture fixture + a working clearance
  each side — both flagged assumptions, both editable); sight-**splay** zones
  (a `WS_ZONE_TYPES` entry — drawn polygons, they scale with the frontage) cut
  the stretch they cover. Bins pack first-fit into the clear stretches,
  spilling across segments so corner lots split bins across frontages.
- **The design case is the busiest collection week**, never the sum of every
  stream: `wsCollectScenarios` resolves the cycle pattern (garbage weekly,
  recycling/FOGO alternating — the flagged default; every stream's cycle is
  editable, weekly/A/B/off, so odd councils are manual entry, and glass joins
  whichever week it lands in). Identical weeks collapse to "Every week".
- **The verdict is metres, not pass/fail**: required vs clear, shortfall
  stated; a frontage too short even when *empty* reads as a **site
  constraint**; enough total length in too-short stretches reads as
  **fragmented**. Plain words on screen, clause-grade numbers in the export.
- **One assembler (`wsCollectCompute`) feeds the panel, the canvas and the
  DXF** — they can never disagree. Kerb content is real placed drawing content
  (renders in the waste layer, prints on the sheet, exports to `A-KERB` /
  `A-KERB-EXCL` / `A-KERB-BINS` with a DESIGN CASE header naming the scenario
  and the metres) — unlike the manoeuvrability overlay, which is chrome.
- Street furniture (`POLE/TREE/XOVER/PIT/HYDRANT/SIGN`) lives in the shared
  `WS_FIXTURES` library with an `excl` default, usable on any canvas.
- **A committed kerb is editable like a route markup (2026-09-21).** Click
  selects it (selection kind `kerb`, from the canvas or the panel's list);
  the line body drags the whole kerb **with the bins placed along it**
  (`wsKerbTranslate` — a translation keeps the pack exact, so nothing
  re-places); corners reshape (`wsKerbMoveVertex`), ⊕ midpoints add one
  (`wsKerbInsertVertex`), Alt/right-click removes one down to the two-end
  floor (`wsKerbDeleteVertex`), and a reshape **re-packs** that kerb's bins on
  drag end through `wsCollectPlaceBins(ids, { noSnap: true })` so the drag
  stays one undo step. Del deletes the kerb through the panel's own
  `wsCollectKerbDelete`, bins and all, Ctrl+Z restoring both. `wsKerbHit`
  (pure, the `wsLayoutHitMarkup` shape) is the one hit-test: the SELECTED
  kerb's handles are tried before contents so a bin on a corner cannot steal
  the grab; any kerb's line body only after bins and markups. The click that
  follows mousedown (`wsLayoutSelectAt`) keeps the kerb selected rather than
  falling through to the room under it. Hidden with the Bin room layer, like
  the line itself; the handles are editing chrome and never print.
- Future **area mode**: holding bays and presentation areas pack a polygon,
  not a line — new kerb entries carry `kind` so they are never forced through
  the line logic.

## Swept-path refinement

`wsRefinePos` polishes **hand-driven** paths only. Cursor jitter shows up as steering
chatter *within* the vehicle limits, not as limit violations, so refinement resamples
the rear axle, low-passes it, and re-integrates through the bicycle model.

Four rules hold it together — none of them are optional:

1. **Planner output is never refined.** `wsShouldRefine(path)` returns `false` for
   `label: 'AUTO'` (Reeds-Shepp) and `'CAL'` (full-lock circle). Reeds-Shepp assumes
   *instantaneous* steering; a 6.0 s lock-to-lock truck needs 8.33 m of travel to go
   lock-to-lock, against arcs only a few metres long. Re-integrating a planner path
   under that limit moves the truck off a path it was already drawing perfectly.
2. **Gear segments chain.** Each segment re-integrates from the previous refined
   segment's *end pose*, not from its own raw start point. Starting from the raw point
   teleported the swept envelope by up to 8 m at every cusp.
3. **Smoothing is curvature-aware.** A Laplacian pass scales a circular arc by
   `cos²(Δθ/2)`, so low-passing a full-lock turn yields a reference tighter than the
   truck can hold. The repair pass caps each triple's sagitta at `h²/2·rMin`.
4. **Tracking is feedforward + bounded feedback.** The follower commands the
   reference's own curvature, plus cross-track and heading correction that settles over
   about one wheelbase. Pure pursuit alone has *zero* authority on a reference already
   at the curvature limit — it under-turns on the first sample, drifts inside the arc,
   and orbits until the iteration backstop.

Do not crank the feedback gains. The steer-rate limit is a lag in the loop, so a
tighter settle oscillates instead of converging — halving `SETTLE` takes worst-case
endpoint error from 15 px to 214 px. The stable plateau is roughly `WB × [0.8, 2.0]`.

The test corpora mirror this split: `drivenPath()` in `tests/helpers.js` generates
hand-driven input and carries the full contract (length, endpoint, continuity);
Reeds-Shepp paths are kept as a deliberately untrackable reference that must still
satisfy the safety invariants (bounded curvature, preserved gears, termination).

## Status pill and on-screen wording (2026-12-28)

Lachy's rule: minimal words, larger type. `wsFloatStatus` shows one short line
that hides itself after a few seconds, except while a tool is armed
(`WS._mode`), when it stays and says how to finish. Under it, only the clash
warning (`wsLayoutUpdateStats`): no bin counts, footprint or "% used". Do not
announce a selection or repeat shortcuts. Refusals, "would not fit" and
assumption warnings are still stated. In the calculator, kerbside individual
adds a line only when one bin does not hold a dwelling's share. The council service
line shows only when the row departs from it, and compaction plant only when
there is one to choose. Swept path: ⌀ Calibrate is PWC staff only; smoothing and
lock-to-lock sit under *Advanced*.

## Layout drawing conventions

- **Callouts have their own scale floor.** `wsCalloutF()` is `max(0.85, wsLblF())`
  — a note is unreadable long before a bin label is, and `wsLblF()` bottoms out at
  0.5. Both the renderer and the callout hit-test must use it, or the box and its
  clickable area disagree. The PDF export inherits it for free (same SVG).
- **Bin outlines are 1 px.** The shaded-outline colour logic (`wsShade`) is what
  separates adjacent same-stream bins, not stroke weight.
- **Zones vs aisles.** Hard waste zones (`wsIsHardWasteZone`) use the keep-clear
  hatch convention in **purple**; access aisles stay red. They must never share a
  colour — one is a storage allowance, the other is circulation that must stay
  empty. DXF puts them on separate layers (`A-WASTE-ZONE` / `A-WASTE-AISLES`).
- **Dimensions are rooms only.** `wsRoomDimEdges` letters each room edge in metres
  to one decimal, offset outside the polygon, angle normalised into (-90°, 90°] so
  nothing reads upside-down. Bins and equipment are dimensioned by the schedule.
- **Door symbols come from `wsDoorGeometry`**, in metres, and are shared by the
  screen renderer and the DXF writer so the linework can never drift. Arcs are
  chorded for DXF rather than emitting an LTYPE.
- **Handles are sized in screen pixels.** Anything grabbable — room corners, edge
  midpoints, aisle ends — converts through `wsCanvasPerScreen()`. A fixed
  canvas-pixel radius becomes a sub-pixel target at 53% zoom.
