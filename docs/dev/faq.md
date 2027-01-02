# FAQ — developing and operating Reportly

For people changing the code or running the server. If your question is about
using the app, see the [user FAQ](../user/faq.md).

---

## Getting set up

### What do I need?

Node 24+, pnpm 11+ (`corepack enable`), Docker. Then:

```bash
pnpm install
pnpm app:infra    # Postgres, Redis, Mailpit, then the API and web app
```

`pnpm app` alone skips the infrastructure if you already have it running.

### The API will not start and complains about an environment variable

Working as intended. Every variable is validated once, in `core/env.ts`, and the
process refuses to boot rather than run half-configured. The message names the
variable. `docs/reference/environment.md` is generated from that same schema, so
it is never out of date.

### `pnpm dev` runs but the browser cannot reach it

On Windows, Hyper-V and Docker Desktop reserve blocks of TCP ports and the blocks
move after a reboot. The dev server starts and serves fine inside WSL while
`localhost:<port>` refuses from the browser. Check with
`netsh interface ipv4 show excludedportrange protocol=tcp` and pick a port
outside every listed range.

---

## Working in the codebase

### Where does a new feature go?

`apps/api/src/features/<name>/`, with a fixed layering:

```
routes.ts    HTTP, the Zod schema, guards, audit
service.ts   business rules
repo.ts      the only file that touches Drizzle
tests/       beside the feature, never beside the source file
```

The web app mirrors it under `apps/web/src/routes/<name>/`, with every external
call in `src/services/<resource>.ts`. No `fetch` in a component.

### How do I add an optional module?

An **optional module** is a feature a company can switch off — cartridges is the
first, and the pattern is meant to be copied. Four pieces, and the last one is
what makes it a module rather than a feature with a hidden menu:

1. **A company-overridable setting with an `enabled`, listed in
   `FEATURE_SWITCHES`** (`packages/shared/src/settings/features.ts`). That one list
   draws Settings → Features, fills `modules` on `/me` and hides the sidebar
   entries. Switching takes `features:manage`, which only a superadmin holds, and
   the ordinary settings routes refuse to flip a switch without it. A module's own
   rules stay on `companies:update`.
2. **`requireModule()` in every route**, resolving the company id. It throws
   **404, not 403**: "you may not" tells somebody the feature is there and they
   need a grant, which sends them to their administrator asking for the wrong
   thing. For a company that does not do this work, it genuinely is not there.
3. **`/me` reports it** under `modules`, and the sidebar drops the whole nav
   group. Read it through the settings registry, never by importing the feature.
4. **A static isolation guard** — `features/parts/tests/isolation.test.ts` is the
   model. Nothing outside the module may import it except the route
   registration; the module may import no other feature; every route must go
   through the module check. All three are read out of the source, because the
   edge that breaks this gets added by somebody in a hurry next year, not today.

Reach the rest of the app through `core/` only. Cartridges writes to the shared
point ledger and reads the device register, and both are tables in `core/db`
touched through its own repos — never another feature's service.

### Why does the Snipe-IT sync not match on serial numbers?

Because a register can hold one serial on two machines, and the first one it was
built for did, sixty-four times over. Matching on it would merge a switch with an
access point. The asset tag is unique per company here, so that pairs a device the
first time, or serial and name together when both are unique on each side, and Snipe-IT's own id is remembered from then on.

A run stores every field's value before and after, so an applied run is its own
backup. Undoing one touches only fields still holding what the sync wrote.

A sync holds `running_since` on the connection, taken in one UPDATE, so a second never
starts beside it. One cut off gives it up after 30 minutes. The housekeeping queue looks for
due syncs every five minutes, and each runs as a job on the `device-sync` queue.

The API token is sealed with a key derived from `BETTER_AUTH_SECRET` (`core/secret-box.ts`),
so a database dump does not carry a usable one. Changing that secret means pasting
the token again. Not covered: a scheduled run never deletes here, and nothing is ever
written back.

### Where does maintenance mode live?

In Redis, read by `core/maintenance-mode.ts`, because a restore replaces the database. The
gate is in `authenticate`: everything answers 503 `MAINTENANCE` except `/me`, and signing in
is not gated. While a restore runs, a second key closes even that, before anything reads the
database. A new background worker must be passed to `holdDuringMaintenance` in `server.ts`.
`core/queue/maintenance.ts` is something else: the housekeeping queue.

### How does an internet link's webhook stay safe?

`POST /isp/hook/:id` and `POST /isp/hook/shared/:companyId` are the only routes that write
without a session. The id only says which link, or whose links; a 256-bit secret in a header proves the caller, and only its SHA-256 is
stored. A wrong secret, an unknown link, a discontinued one and a company with the
feature off all get the same 401, so the route cannot be used to find links. It is
rate limited by address and by link, and all it can do is say up or down.

`isp_events` holds only changes of state. Outages and the daily summary
(`features/isp/timeline.ts`) are derived from it, so a late signal just works them out
again; an outage keeps its row, and so its SR, when its times move.

A service request is its own row (`isp_srs`) that outages point to, and `isp_sr_updates` is
only ever added to. `settle` in `features/isp/repo.ts` marks short outages Auto inside the
same transaction as the signal. `down_told_at` on an outage is claimed with one `UPDATE`, so a
held alert is sent once whether the timed check or the five-minute one gets there first.

### Why does a memo answer 404 rather than 403?

That somebody has been given a warning is itself private, so whoever may not read a memo
is told it does not exist (`readable` in `features/memos/service.ts`). For the same reason
notifications and audit rows carry its number or id and never its subject or text. Its
evidence is worked out by the server and copied in on issue, so it cannot be typed or
altered, and later work does not change it.

### How is a memo note kept from the person it is about?

`seenBy` in `features/memos/people-repo.ts` leaves out notes about the reader before it looks at
any permission, so even `memos:read-all` does not show somebody their own. Every read goes
through it. A memo copies its notes when it is issued, and the copy is what its reader sees.

### Where are the ready-made memo templates?

In code, `READY_MEMO_TEMPLATES` in `packages/shared/src/entities/memo-template.ts`. A company's
change to one is a row in `memo_templates` with that `ready_id`; deleting the row brings the
original back. Drafts have their blanks filled in when saved, so changing a template never
touches a memo.

### Why did deleting a starter group not bring it back?

`STARTER_GROUPS` in the seed offers each group once and records the name in the
`seed.starterGroups` setting. After that it belongs to the administrator. Roles differ:
the shipped ones are reconciled on every seed.

### How is the storage forecast worked out?

`storageGrowth` in shared fits a straight line through the last 30 days of readings and
returns GB a day; `daysToFull` divides what is free by it. Under a week, or under three
readings, it returns nothing rather than a guess. Each reading stores the volume's size
on that day, so an expansion never changes an old percentage. Every size is GB in the
database and the API; a volume's unit is only for display.

### Why can one counter reading belong to several things?

`device_meter_readings` holds what the printer said. The daily sheet claims one with
`log_day`, and each end of a cartridge's tour points at one (`start_reading_id`,
`end_reading_id`). A tour started on a day already read links to that row instead of adding
another. `core/counter.ts` keeps `meter_start` and `meter_end` in step when a row is
corrected, so change `pages` only through there.

### Where do a printer's pages come from?

One table, `device_meter_readings`, whoever read the counter. A daily reading is a row
with `log_day` set, unique per printer and day; a cartridge swap is a row with a
`placement_id`. `printsByDay` in shared turns the series into pages and is the only
place that does, so the graphs and the five reports cannot disagree.

A day filled in later is given the last second of that day, in the company's time zone,
which is what keeps the series in order. Not covered: a missed day is never split into
an estimate per day; the next reading carries all of it and says how many days it covers.

### Why can I not just import the schema in both places?

You can — from `@reportly/shared`. What you must not do is _re-declare_ it. A
type, a Zod schema, a permission constant, an error code: one definition, both
consumers. The same `can()` that guards an API route hides the nav entry.

### Do I need to write the OpenAPI docs?

No, and you should not. Every route declares a Zod `schema` with `params`,
`querystring`, `body`, `response`, `tags` and `summary`. That does double duty:
Fastify validates against it at runtime, and `core/docs.ts` turns it into the
spec at `/api/v1/docs`. Hand-maintained API docs rot; generated ones cannot.

One gotcha: a route parameter that should 404 rather than 400 must be
`z.string()` and checked in the handler, or the schema rejects it first.

### Why does every report have its own permission?

Because one `reports:view` meant that granting the downtime figures also granted
the leaderboard and the cartridge register — and, worse, granted every report
added later, without anybody deciding to. `REPORT_VIEW_PERMISSION` maps each
source to its key, and there is deliberately **no umbrella key**: a new report
starts granted to nobody.

Three consequences worth knowing before changing it:

- **The check cannot be a route guard.** Which report is being run arrives in the
  request body, and a saved view names its own source, so the permission is
  checked in `assertMayRead` right where the definition is resolved. A guard on
  the route could only ever check one fixed key.
- **Viewing includes exporting.** The export routes run the same report through
  the same function, so they answer the same way. There is no separate export key
  by choice — someone who can read every row on screen can photograph it.
- **Adding a report to `REPORT_SOURCES` will not compile** until it has a key:
  `Record<ReportSource, Permission>` is exhaustive. That is stronger than a test,
  because it fails before the tests run. `report-permissions.test.ts` covers the
  rest — that the key is in the catalogue, that no key outlives its report, and
  that every runner takes the caller so it _can_ narrow its rows.

### How does a report know which rows a reader may see?

Two facts decide it, and `REPORT_SCOPE` in `@reportly/shared` says which apply to
each source:

| Shape    | Narrowed by                                                   | Sources                                                          |
| -------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `people` | the reader **plus their downline**, the company, and the site | journal, downtime, leaderboard, both routine reports             |
| `place`  | the company and the site                                      | reliability, the four shift reports, all seven cartridge reports |

The site is not always a column. A points award, a routine completion or a day
worked has no location of its own — the _person_ in the row has, through their
department memberships, which is what `withPersonLocations()` narrows by. Somebody
with no membership recorded stays visible to everyone, for the same reason an
unplaced asset does: not yet placed is not the same as hidden, and it keeps the rule
safe to switch on in an organisation that has not filled its memberships in.

`report-permissions.test.ts` fails the build if a source declares no shape, if a
runner never receives the caller, or if the narrowing helpers disappear from the
report queries. It cannot prove a given query is _right_ — that is what the
integration tests do, one per family, each asserting that a reader confined to Plant
A sees no Plant B row and that a superadmin does.

### Why can an admin role not delete anything?

Because deleting is not administration. An edit leaves the change history behind,
which is how anybody afterwards works out what happened; a deletion takes the
history with it. Those are different consequences, so they are different tiers:
every area ships a `* admin` that runs it day to day, and — wherever the area has a
`:delete` key — a `* superadmin` that holds exactly those keys and nothing else.
The broad `Admin` role follows the same rule, plus `backups:manage` (restoring
replaces the database) and `debug:toggle` (log volume, everywhere).

Two things to know before changing it:

- **The superadmin tiers are derived, not typed.** `SUPERADMIN_TIERS` in the seed
  copies each `* admin` that holds a `:delete`, then the admins are stripped. An
  area whose deletions are added later gets its superadmin tier the moment they
  are — and the two lists cannot drift apart, because there is only one list.
- **Upgrading does not promote anybody.** Migration `0005_role_recut` removes the
  keys and leaves the decision to whoever runs the server. A migration that quietly
  handed the deletion right to every group that used to have it would have made the
  change meaningless.

### What happens when the system roles are switched off?

`access.systemRoles` is read in exactly one place that matters: `buildAuthContext`
adds `roles.is_system = false` to the permission query when it is off. Everything
else follows from that — the context is rebuilt per request, so the switch bites
immediately and no session has to be dropped.

What it deliberately does **not** do is touch a single `group_roles` row. That is
what makes it reversible, and it is the whole design: an administrator has to be
able to try it and put it back. Two consequences to keep in mind when changing this
area:

- **The UI must not pretend the roles are gone.** A group that holds a shipped role
  still shows it, locked, and marked "switched off" — hiding it would make the
  restore look like magic. `/me` carries `systemRoles` so the picker knows.
- **The Superadmin group is the escape hatch.** It grants access directly rather
  than through a role, so it is excluded from the impact count and from the switch
  itself. Without that, an installation could lock itself out of its own settings.

### Why is a role's tier not always viewer/editor/admin?

Because a tier nobody would ever be given is worse than a missing one. Most areas
ship the full ladder; the exceptions are declared in `SINGLE_TIER_ROLES` beside the
roles themselves, each with its reason — points are earned rather than edited,
`backups:manage` is one permission covering take/schedule/restore, downtime is
either read or recorded, and a shipped report is a viewer by definition. The
role-shape test reads that list, so adding a deliberate exception is one line in one
place rather than a test edit.

### Why do reports narrow rows by site and reporting line?

An audit in 2026-08 found that of seventeen report sources, only two narrowed
their rows to the reader's sites. Reliability rolled up every root asset in the
company — and an asset tree can cross sites, so a subtree total quietly mixed
plants. The seven cartridge reports read every part. A user confined to one plant
could read another's figures.

The rule is the journal's, reused rather than reinvented: **(the reader plus their
downline) AND company AND location**, with location narrowing and never widening.
Reports about places (assets, parts) drop the reporting-line half — a machine
reports to nobody.

`scoped-callers.test.ts` now has a second list for repos that take the _caller_
rather than a prepared condition, because the column to scope differs per query: a
part's own site here, the device it sits in there, the rota's site somewhere else.

### Can I work on a copy of production?

Yes, through `cli restore:dev` — never by restoring a dump and getting on with it.
The reason is in `features/backups/dev-scrub.ts`: the risk is not the rows, it is
that the app on your laptop still believes it is production. It has the reminder
cron and six notification channels pointed at real addresses, and it does not know
the database underneath it changed.

So restore and scrub are one command and one transaction, and there is deliberately
no "scrub later" mode. The scrub also switches every channel but the in-app bell
off — belt and braces, because an erased address and a live channel still add up to
a job that runs.

Two decisions worth knowing before changing it:

- **Emails keep their local part and lose the domain.** `priya@real.example`
  becomes `priya@dev.local`. Anonymising them entirely would make a copy nobody can
  navigate — you would not know whose account you were looking at — and email is
  the sign-in handle.
- **Only credential accounts get the development password.** An OIDC account has no
  local password, and giving it one would invent a way in that production does not
  have.

The test plants a real-looking hash, TOTP secret, mobile number, provider token and
SSO client secret, runs the scrub, and asserts each is gone — then signs in as the
scrubbed user through the real auth route. A scrub with a missed column looks
exactly like one that works.

### When does a picker get to stay a native `<select>`?

When its options are **written in the code**: a priority, a cadence, a status, a
month. Those are as long today as they will be next year.

Anything **fed by a server query** — people, departments, sites, assets, devices,
models — uses `components/searchable-select.tsx` (one value) or
`components/multi-select.tsx` (several). Not a row-count rule: a list that is five
rows in the demo database is four hundred in a real one, and nobody re-checks that
number a year later.

Two things follow for anyone converting one:

- **Give it `Field`'s id.** `{...props}` from `Field` carries `id` and
  `aria-describedby`, and both controls accept them. Without the id the `<label>`
  points at nothing and a screen reader announces an unnamed button.
- **Fix the e2e spec in the same commit.** `selectOption` throws on a button, and
  the options only exist in the DOM while the popover is open — so assertions
  about a _closed_ control's contents (which a native select allowed) have to be
  reworked into opening it. `pickFromCombo` in `e2e/tests/helpers.ts` is the
  standard way to drive one.

### Why are end users their own table rather than a flag on `users`?

Because the exclusion has to be structural. An end user has no password, no company
access, no place in the reporting line, no points and no inbox — so a flag on the
account list would oblige every surface that reads people to exclude them one at a
time: the assignment picker, the downline walk, the leaderboard, review chains,
rosters, the org chart, every people filter. The first one that forgot would be a
leak, and it would look like a populated dropdown rather than like a bug.

Their own table means they appear where they are asked for — the register, the
journal's **End user** field, the two end-user reports — and nowhere else, without
anybody having to remember.

What is deliberately NOT done: the 206 historical targets that named _accounts_
(`target_kind = 'user'`) were left alone. `user` is still a valid target kind and
still resolves a label, so old entries keep reading correctly; nothing converts
them, because a guess about which colleague meant which end user would be a
fabrication in somebody's record. The picker no longer offers accounts, so the set
cannot grow.

### Why do departments carry a `path` and a `companyName`?

Because a picker rendering `d.name` is ambiguous, and it is ambiguous in a way the
server is in a much better position to resolve than every caller is.

`GET /departments` answers flat and the tree lives in `parentId`, so any client
that wants to show where a department sits has to assemble the tree itself. Two
did, badly: both recursed into a `children` field the payload has never had, so
they indented nothing while looking like they handled nesting. `path`
(`Engineering › Platform › Backend`) is built once in the service — the same
cycle-guarded walk the spreadsheet export uses — and every consumer gets it right.

`companyName` on `GET /users/:id/departments` answers a different problem. That
route deliberately returns memberships across **every** company, and
`departments_company_name_unique` is on `(company_id, name)` — unique within a
company, not across. So somebody in a "Maintenance" at two companies got the same
word twice with nothing to choose by. The company is the only thing that separates
them, so it travels with the row.

Note which fix applies where. Only lists that genuinely span companies show the
company; a form creating something company-scoped filters to the active company
instead, because a department it cannot post to is not a choice — the API rejects
it, and it used to sit in the dropdown looking exactly like the one that works.

### Why is `schedules.location_id` nullable, and what does NULL mean?

NULL is the **central rota** — the department's travelling staff — not "unknown"
and not "all sites". That is why the uniqueness is
`UNIQUE NULLS NOT DISTINCT (department_id, location_id, year, month)`: without
`NULLS NOT DISTINCT`, Postgres treats every NULL as its own value and a department
could hold any number of central rotas for one month.

The same trap sits in the query layer. `eq(col, null)` is never true in SQL, so
looking a rota up with a null site has to use `IS NULL` — get that wrong and the
month reads as "no rota yet" and offers to start a second one.

Two rules decide who is on a rota, and both are in `rosterFor`:

- a site's rota holds the people whose membership covers that site, and a
  membership covering _no_ sites means all of them (the meaning "no sites" already
  has everywhere else);
- **plus anyone already holding a cell on it**, whatever the rule says now. That
  second clause is not politeness. Every rota built before sites existed landed on
  the central rota in the migration, and a roster computed purely from the rule
  would render those months empty — the cells still in the table, with no row to
  show them against.

Creating a rota therefore refuses to guess: if the company has any sites, the
request must name one or pass `central: true`. "No site" would otherwise silently
mean the central rota, and a department's ordinary staff are not on it — the month
would open empty and read as a bug rather than a choice.

### Why do central staff have a flag instead of "no sites"?

Because "no sites" already means _all_ sites. Inferring travelling staff from an
empty site list would reclassify everybody an administrator had not finished
placing, and quietly move them off the rotas they are on.

`department_users.is_central` is explicit, and the two are kept from disagreeing:
setting the flag clears the site list, and the site picker goes quiet.

### How do I change the database?

Edit `core/db/schema.ts` — one file, because drizzle-kit loads it outside the TS
path resolver. Then write the migration **by hand**:

1. Add `apps/api/drizzle/NNNN_short_name.sql`, using the next number.
2. Add a matching entry to `apps/api/drizzle/meta/_journal.json` — `idx`, `tag`
   (the filename without `.sql`) and a `when` larger than the entry before it.
   The migrator reads that journal, not the directory listing, so a file with no
   entry is silently never applied.
3. `pnpm db:migrate` from the root (or `pnpm --filter @reportly/api db:migrate`)
   to apply it.

`db:generate` is left in `package.json` but is not used here: drizzle-kit cannot
round-trip this schema, and hand-written SQL is also what lets a migration carry
a back-fill beside its DDL.

### What is `0000_baseline.sql`, and may I edit it?

It is the whole schema as one file, and **no**.

The schema was built over eighty-one migrations. For publishing, those were
replaced by a single baseline generated with `pg_dump --schema-only` from a
database migrated through the full original sequence — so a fresh install creates
the tables as they are rather than replaying every column that was ever added and
later dropped.

It carries the **original first migration's timestamp**, deliberately. Drizzle
decides what to run by comparing the journal's `when` against the newest applied
row and nothing else, so a database that already ran the old sequence sees a
baseline older than its last migration and skips it untouched. Only a database
with nothing applied runs it.

Change the schema the ordinary way — a new numbered migration on top. Editing the
baseline would rewrite history for fresh installs while doing nothing to any
database that already exists, which is the worst of both.

### Why did my re-seed not change the role?

It should now: system roles are **reconciled** against their definition, so
removing a permission removes the grant. That was not always true — the seed used
to insert and never delete, so a role's grants could only grow. Roles an
administrator cloned are deliberately untouched.

### A test is failing that I did not touch

Several static guards fail the build on purpose, and each names the problem:

- `core/db/tests/scoped-callers.test.ts` — a location-bearing repo whose read
  skips the scope helper. Scope it, or add an exemption **with a reason**.
- `core/db/seed/tests/permission-coverage.test.ts` — a permission enforced by
  nothing, or granted by no role. Wire it up, retire it, or exempt it with a
  reason.
- `features/parts/tests/isolation.test.ts` — something outside the cartridges
  module imports it, or one of its routes forgot `requireModule`. Either makes
  the module non-optional; see [adding one](#how-do-i-add-an-optional-module).
- `routes/tests/notification-links.test.ts` (web) — a notification links to a
  route the app does not declare. Emit `link: null` until the page exists rather
  than pointing at one that does not.

They exist because the same bug has happened four times: a column, a setting or a
permission that was written, displayed, and read by nothing. Do not delete the
assertion.

---

## Testing

### What kind of test do I write?

| Kind                    | Runs                                       | For                                      |
| ----------------------- | ------------------------------------------ | ---------------------------------------- |
| `*.test.ts`             | `pnpm test`, no infrastructure             | Pure logic, pure functions               |
| `*.integration.test.ts` | `test:integration`, needs Postgres + Redis | Routes, services, repositories           |
| `e2e/*.spec.ts`         | `test:e2e`, real browser                   | Flows spanning requests, cookies or time |

If it spans two requests, a browser, or time — 2FA, cookie behaviour, tail
polling — it belongs in `e2e/`. Unit and integration tests cover the logic; e2e
proves the seams.

### What does e2e deliberately NOT cover?

Two things, both on purpose.

**Backup and restore.** Restore replaces the database, and the e2e suite runs
serially against one shared stack — so a restore mid-run wipes the state every
later spec depends on. Taking a backup also needs `pg_dump` reachable from the
API host, which the test stack does not guarantee (see `PG_DUMP_CMD`). Both are
covered by `features/backups/tests/`, where the destruction is contained.

**Retrying and removing queue jobs.** Arranging a genuinely failed job means
breaking a worker on purpose; pausing `email` or corrupting a payload to force a
failure leaves every spec after it running against a damaged stack. The e2e specs
cover the screens — the list, pause/resume, a queue's schedules — and the API
tests cover the actions.

The rule behind both: an end-to-end test may not leave the stack worse than it
found it, because the next spec is still using it.

### Why do some specs take their own session?

Signing out revokes that session **on the server**, and the storage state the
suite shares points at exactly that token. So any spec that signs out would leave
whatever runs after it unauthenticated. Specs that sign anybody in or out declare
`test.use({ storageState: { cookies: [], origins: [] } })` and sign in themselves.

This was not theoretical: it cost eight specs the day a new one happened to sort
first alphabetically.

### Why is the integration suite serial?

`fileParallelism: false`. Suites share tables, and `resetDb()` truncates
everything before each test. Parallel files would race.

It runs in about eleven minutes. If that changes sharply, measure before
optimising — the last time it looked slow the obvious suspect (the seed) was 4%
of the cost, and truncating fifty-seven tables one statement at a time was the
other 96%.

### My web test passes alone and fails in the full run

Almost certainly timing under load, not a real failure — but check the actual
error before assuming. One that looked like a timeout turned out to be
`userEvent` typing characters out of order under contention, which is why every
`userEvent.setup()` here passes `{ delay: null }`.

---

## Running it in production

### How do I deploy?

`scripts/install-ubuntu.sh` on a fresh box; `scripts/upgrade.sh` thereafter. The
full walkthrough is [Deploying on Ubuntu](../ops/deployment-ubuntu.md).

### Is this install healthy?

```bash
cli doctor
```

Checks both databases, Redis, the SMTP connection, that the attachment store is
genuinely writable (it writes a probe, reads it back and deletes it — a missing
volume mount leaves a directory that exists but is read-only), and that
`pg_dump`/`pg_restore` exist and are at least the server's major version. Exits
non-zero, so a deploy script can gate on it.

### Where do attachments and backups live?

The `app-data` volume, mounted at `/data`. `STORAGE_LOCAL_DIR` and `LOG_DIR` both
point inside it. Without that volume they are written into the container and lost
on the next deploy — which is exactly what used to happen.

For object storage set `STORAGE_BACKEND=s3` and the `S3_*` variables, then run
`cli storage:migrate` to move the existing files. Changing the backend only
redirects new uploads; existing files keep working from where they are.

### Backups keep failing

Run `cli doctor`. The usual cause is `pg_dump` missing or older than the server —
the API image installs `postgresql18-client` for exactly this, and the client must
be at least the server's major version.

### Do I need to run migrations by hand?

No. The compose file runs them as a `migrate` service that `api` waits on with
`service_completed_successfully`, so the app cannot start against a schema it has
not migrated.

### How do I ship logs somewhere?

They are already JSON, one object per line, with a stable field set — point Loki,
Vector or ELK at stdout and they parse without configuration. The fields are
documented as a public interface; treat them as one.

To turn up one noisy area without raising the global level, set a per-feature
level under Settings → Logging.

### Something is wrong and I need more detail

Turn on debug mode (needs `debug:toggle`). It is per-user or system-wide, and it
expires on its own so nobody leaves it on.

---

### Which dependency upgrades are still waiting, and on what?

One is waiting and one is done. Neither was blocked on effort alone, so
re-deriving this from scratch is wasted work.

**TypeScript 7** — our code is ready. The whole workspace typechecks on 7.0.2 with
zero errors, and the build passes. What blocks it is `typescript-eslint`, whose
newest release still declares `typescript: <6.1.0` and refuses to load on 7 with
"typescript-eslint does not support TS 7.0". Taking TypeScript 7 today means
giving up linting entirely, which is a worse trade than waiting.

There is also nothing to buy yet. Timed cold on this repo, the API typecheck was
**15.0s on 5.9.3 and 16.1s on 7.0.2** — marginally slower, not the step change the
native compiler promises. So the case for taking it early is weaker than it looks:
re-check when typescript-eslint ships TS 7 support, and measure again then rather
than assuming the speed-up arrived.

**@tanstack/react-table 9** — done, 2026-08-11. Left here only as a record: it
was a rewrite rather than a bump (141 type errors at first contact), and the
package ships its own migration guide at
`node_modules/@tanstack/react-table/skills/migrate-v8-to-v9/SKILL.md`. Read that
before touching it again; it is an exhaustive rename map, not marketing.

### A test says my new page is missing from the finder

Ctrl+K has to know every screen. Menu entries and settings appear in it by themselves. A page
or tab that is neither goes in `INSIDE`, in `apps/web/src/components/page-finder/finder-items.ts`,
with the permission it needs. `finder-items.test.ts` reads the router and the tabs to check.

## Releasing

### What has to be green?

```bash
pnpm turbo run typecheck lint test build
pnpm --filter @reportly/api test:integration
pnpm --filter @reportly/e2e test:e2e
pnpm format
```

Unit-green is not enough for anything touching a cross-cutting runtime concern.
A logging change once passed every unit test while silencing all logging, because
the only tests that touch that seam are integration ones.

### Why is zod still on 3?

Deferred deliberately. zod 4 moves 143 call sites across 66 files and rewrites the
internals two files here introspect (`describeSettingSchema`, `env-docs`). It
unlocks `fastify-type-provider-zod` 7 and is worth doing — as its own change,
with its own verification, not inside a dependency sweep.

`@tanstack/react-table` 9 and TypeScript 7 are held for the same reason.
