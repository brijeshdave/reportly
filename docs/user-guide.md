# User guide

Reportly shows you only what you may use. If a page or button is missing, your
groups do not grant the permission it needs — the sidebar, the pages and the API
all consult the same rule.

Each task below names the permission it requires. A **superadmin** bypasses all of
them.

## Everyone

These act on your own account, so they need no permission at all. Click your name
at the bottom of the sidebar.

| Task                           | Where                              |
| ------------------------------ | ---------------------------------- |
| Change your name               | Your account → Profile             |
| Set a profile picture          | Your account → Profile             |
| Change your password           | Your account → Security            |
| Turn on two-factor             | Your account → Security            |
| Verify your contact details    | Your account → Channels            |
| Choose what you are told about | Your account → Notifications       |
| See where you are signed in    | Your account → Security → Sessions |
| Pick a theme and page size     | Your account → Preferences         |

### Finding your way

The side menu is in groups. The one holding the page you are on is always open; press another
group's name to open it. Groups close by themselves when you go to another page. To keep them
open, change **Other groups** under **Your account → Preferences → Side menu**.

Press **Ctrl+K**, or the **Find a page** box in the top bar, and type part of a name to go
straight to a page, a tab, a form for something new, or a single setting. It offers only what
you may open. A superadmin can switch it off for a company.

### Choosing from a long list

Anywhere the app asks you to pick a **person, department, site, asset, device or
model**, the box opens a list you can type into. Start typing any part of what you
are looking for — the list narrows as you type, and it searches the smaller second
line as well as the name, so "platform" finds the person in Platform and "acme"
finds the department at Acme.

It works without a mouse: **↓** opens it, **↑ ↓** move, **Enter** chooses, and
**Esc** closes it without changing anything. Where you may pick several people,
Enter adds or removes one and the list stays open so you can keep going.

Short fixed lists — priority, cadence, a status — stay as ordinary dropdowns.
There is nothing to search in five words you can already see.

### Filing journal entries

Everyone logs their work under **Journal** — an **issue/breakdown** or a routine
**work log**. Save a **draft** to finish later (private to you), or **submit** it so
the people above you in the reporting line can see and score it.

The Journal opens on **My day**: your points, what you filed today, anything of
yours still down, what is on your plate, and what is waiting to be scored. The
**Entries** tab beside it is the full table, filterable and sortable.

Point an entry at what it concerns under **What is it about?** — a line, the machines
on it, a department, a person, or nothing at all. Assets come from a short list;
devices are **searched**, since there may be thousands.

The full picture — kinds, how scoring works, and how points roll up — is on
[The Journal](reporting.md) page.

### Work time, and downtime

These are two different numbers and Reportly keeps them apart.

**Work time** is how long _you_ were engaged with the job. Record it on every
entry.

**Downtime** is how long _production_ was stopped. It is only asked for when the
thing you are reporting on is of a type that can actually stop a line — a PC going
down is not a line stopping, and an administrator configures which types count.

The two routinely differ, and that is correct: a machine can be back in five
minutes and still cost you an afternoon of observation.

To record downtime, use the **Downtime** panel on the entry: pick one of the
things the entry is about, say when it went down, and **leave "back up" empty if
it still is**. It waits in **Downtime → Still down** until you come back and fill
the end time in. **Downtime → Totals** is what it has all cost, per machine, worst
first.

### Attaching files

The **Files** panel on an entry takes the photo, the PDF, the exported trace. It is
as private as the entry itself, and it follows the same lock: once the entry has
been scored, **re-open** it to add or remove a file. See
[The Journal](reporting.md#attaching-files).

### Working from tasks

**Tasks** shows what you have been asked to do, and what you have asked of others. You
may assign work to yourself or to anyone below you in the reporting line.

The list also shows every task made by, or given to, somebody below you, however many
levels down, including one that nobody has been given yet. You can hand that one out.

**A task can be given to several people at once**, and to nobody at all. Leave
**Assign to** empty and the task is saved as planned work: it stays on your list,
nobody is notified, and you hand it out when you are ready. Filter the list by
**Assignee → Not assigned yet** to see everything still waiting to be given out.

**Raised by** tells your own work from the work handed to you: **Raised by → Me** is
every task you wrote yourself. The task list also offers **Worth**, **Department**,
**Raised** and **Completed** as columns, from the Columns menu, and shows the
**Site** the work is for.

**A due date is required**, and how far ahead it may be depends on the priority —
two days for urgent, seven for high, fourteen for normal, thirty for low, unless an
administrator has changed them. The form says the limit under the Due field and the
date picker stops at it.

**Handing work over.** When a job outlasts a shift, the person holding it asks their
manager, and the manager uses **Hand over** on the task page. The outgoing person is
not removed — the task page shows them struck through, they can still open it, and
when the work is finally written up they are on the entry so the points can be
divided between everybody who did it. Re-assigning through **Edit** is the other
thing: that says the job was always somebody else's, and it leaves nobody behind.

**Complete & log work** opens an entry pre-filled from the task — and **filing that
entry is what completes the task**, so finishing the job and recording it really are
one action. Close the form without saving and the task is simply still open, waiting
for you; nothing is marked done with no record behind it.

If a task is already closed with nothing logged against it, its page says so and
offers **Log the work now**. A completed task is never a dead end.

### Seeing whether your work has been scored

For a manager's view of how much work each person is doing, see
[Workload reports](user/workload.md) — who did how many issues, tasks and cartridge
jobs, the days they were rostered to do them in, and who did little or nothing.

**Reviews** has two halves. If you manage people, the entries awaiting your score
are there. And whoever you are, **your own entries waiting on your manager** are
listed too — so you can tell the difference between work nobody has looked at and
work that has been scored.

**Read all**, on every section, opens the full table already filtered to what that
section shows — sorted, paged and exportable, which a card on a summary page cannot
be. It opens in a view of its own, so following it never disturbs the filters you had
on the journal or the task list, and coming back to either finds them as you left
them.

### Your points

**My points** shows your own ledger and your team's, with a summary. Points are
frozen once awarded: a correction appears as its own entry rather than by
rewriting what you earned.

### Your shifts

**Schedule** is the department calendar. If you need to swap one, **Shift change**
raises the request with the colleague you want to swap with; it routes to whoever
has to approve it, and both of you are told the outcome.

### Your routines

**My routines** lists the recurring duties assigned to you — the weekly check, the
monthly clean — and what is due. Logging an occurrence is what counts towards
compliance, and month-end awards follow from it.

### Signing in

Use **either your email address or your username** — the same box takes both. Both
are unique to you, and an administrator sets the username when they create your
account (you can ask them to change it).

If an administrator chose your first password, Reportly makes you replace it before
it will let you do anything else. That is deliberate: a password someone else knows
is not one to leave standing.

### Verifying your contact details

**Your account → Channels** lists every way Reportly can reach you: your email, your
mobile, and — if the number is on them — WhatsApp and Telegram, plus Discord if you
have a handle. Only the email is required; the rest are optional.

Beside each, **Verify** sends a one-time code to that address. Enter it and the
channel is marked verified. A few things worth knowing:

- **Only you can do this.** An administrator can record your mobile number, but they
  cannot verify it for you — that is the whole point of verifying it.
- **A code expires** after a few minutes, and dies after a handful of wrong guesses.
  Ask for a fresh one.
- **Changing an address undoes its verification.** A code sent to your old number
  says nothing about your new one.
- **"Unavailable"** means nobody has configured a provider for that channel yet — see
  [Configuration](configuration.md#contact-channels). It is not something you can fix.

### Setting up two-factor authentication

1. **Your account → Security → Set up two-factor.**
2. Confirm your password.
3. Scan the QR code with an authenticator app, or type the setup key by hand.
4. **Save the recovery codes.** They are shown once and never again. Each works a
   single time, and they are how you get back in if you lose your phone.
5. Enter a code from the app to finish.

Two-factor is not active until step 5 succeeds, so closing this halfway cannot lock
you out.

Signing in afterwards asks for a code. If you have lost the authenticator, choose
**Use a recovery code** on that screen.

### If you have lost your authenticator _and_ your recovery codes

You cannot get back in on your own, and no amount of clicking will change that — the
screen that turns two-factor off asks for a code from the device you no longer have.

Ask an administrator to remove it (**Users → you → Security → Remove**). They can
take the factor off; they cannot read it, and they cannot turn it back on for you.
You will be signed out everywhere, emailed that it happened, and can enrol again
after signing in with your password.

If you receive that email and **did not ask for this**, your account is now protected
by its password alone. Change it immediately and tell your administrator.

### If you forget your password

Use **Forgot your password?** on the sign-in page. You will get the same
confirmation whether or not an account exists for that address — that is on
purpose, so nobody can use the form to discover who has an account.

---

## Member

Read-only across the resources in scope for their groups.

| Task             | Permission         |
| ---------------- | ------------------ |
| View users       | `users:read`       |
| View groups      | `groups:read`      |
| View companies   | `companies:read`   |
| View locations   | `locations:read`   |
| View departments | `departments:read` |
| View roles       | `roles:read`       |

Switch companies with the picker in the top bar. Everything below it — the lists,
and the data in them — re-scopes to the company you choose.

---

## Manager

Everything a Member can do, plus creating and updating.

### Read the reliability figures

**Analytics** is a manager's screen. Pick an asset and a window, and it shows how
often things under it failed, how long they took to fix (MTTR), how much running time
there is between failures (MTBF), and how available the equipment was — with a
per-child breakdown so you can find the worst offender, and a "keeps happening" list
of issues that have recurred. A dash means **not measured**, never zero; the window is
shown because the figures move with it. The full explanation, written for the shop
floor, is in [Reporting → What keeps breaking](reporting.md#what-keeps-breaking--analytics).

It counts across everyone's entries under the asset, which is why it stops at Manager
(the `analytics:view` permission) and is not offered to a Member who only files their
own.

### Read the shape of the work

**Insights** is the other half of the picture, behind its own `insights:view`
permission so it can be shown or hidden independently: issues and work over time,
what kind of problem keeps coming up, where entries stand, and who is doing what.

Every chart has a **Table** button. The table is the same numbers the chart is
drawn from, and it is there for the print case, the screen-reader case, and the
"I want the actual figure" case.

### Build the month's review pack

**Management pack** is the page you open before a management meeting: one month of
the plant as headline numbers — each with its movement on the month before — then the
charts behind them, then the recurring issues.

It opens on the last complete month and can be pointed at any month, narrowed to a
site or a department, and carries a **by-site breakdown** — issues, resolved, open
and downtime hours per site. **Any section can be switched off**: untick Cartridges or
People and points and they are neither drawn nor calculated.

Three ways out of the app, because a monthly review is something you show other
people:

- **PowerPoint** — a real `.pptx` you can edit, laid out like a dashboard: the
  numbers and the by-site table, the charts by site and category, reliability, then a
  slide of per-person figures. **Indicators on the deck** chooses which numbers reach
  the first slide; the page still shows them all.
- **Print** — A4 landscape, which also saves as PDF.
- **PNG** on any chart, for the one picture you want on its own.

A figure that could not be measured shows a dash, never a zero: "median time to
resolve: 0 h" in a month when nothing was resolved would be a claim, not a
measurement.

It uses the same `insights:view` permission as Insights.

### Routines belong to a site

A routine carries the **site** its duty is done at, chosen when you write it. The
same rounds at two plants are two routines, and the monthly pack can only say which
plant kept up if each duty says where it belongs. It is **required**, as it is on a
journal entry and a task: a routine with no site cannot be counted towards any
plant's compliance. It can be moved to another site later but not cleared. The
routines table shows it as a column and filters by it.

A routine written before this existed has no site. The pack falls back to the site of
whoever signed the occurrence off, so old duties still report somewhere sensible
until you edit them.

### Score your team's work

**Reviews** lists the entries awaiting your score. An entry is scored twice: the
author splits the credit among everyone who worked it, and you review it. Where a
review exists it is the official figure, and it may move the number in either
direction.

The scoring is **blind upward** — the person being reviewed sees only their own
split, never your review. An entry is worth at most 10 points however many people
worked it: adding a name divides the ten, it never mints more.

Re-opening an entry clears its scores and its points. Points are for finished
work.

### Run the reports

**Reports** has a ready-made report for everything Reportly records: the journal, downtime,
reliability, shifts, routines, workload and end users, and cartridges, printing, storage,
internet links and memos where your company has those on. The tabs narrow it to one area. Pick a range and a grouping,
then print or export to a spreadsheet. Filters include a person, so "what did this
team member do, and when" is one report rather than a search.

**Each report is granted on its own.** There is one permission per report —
`reports:view:downtime`, `reports:view:part_register`, and so on — so a shift lead
can be given the rota reports without the cartridge figures, and somebody looking
after printers need not see the leaderboard. A report nobody has been granted does
not appear in the picker, and a saved view built on it is not listed either.

Two things follow:

|                                           |                                                                                                                                                                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Viewing includes taking a copy**        | Whoever may read a report on screen may also print it and export it to Excel. Somebody who can see every row can photograph it; a separate export permission per report would be a much longer list to maintain for very little. |
| **A new report starts granted to nobody** | When a new report ships, no role holds it until somebody grants it. That is deliberate — the alternative is an upgrade quietly handing every existing role a report nobody chose to share.                                       |

**What a report shows you** is narrowed the same way the journal is: your own work
and your downline's, in the company you are in, at the sites your access covers.
Two people can open the same report on the same day and see different rows, and
that is the point — the figures are about the part of the organisation you are
responsible for.

### Keep the team's routines

**Team routines** is where recurring duties are defined, assigned and tracked.
Compliance is per person and per routine, and month-end awards follow from it.

It is a table, with the filters, sorting, paging, column choice and export every
other list has. Two of its filters answer a question the routine itself cannot:

| Filter                        | What it keeps                                                                                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Assigned to**               | Routines somebody in your reporting line is assigned to. Only your own downline is offered — they are the people you may assign to in the first place.                                 |
| **Site (of whoever does it)** | Routines whose assignees work at that site. A routine belongs to a _department_, and a department can span every plant, so "where is this routine?" is really "where are its people?". |
| **Points at least**           | Routines worth at least that many points.                                                                                                                                              |

### Add someone

Two ways, both needing `users:create`. Either way they have **no access** until you
add them to a group — an account grants an identity, not permission. Their user page
says "Not in any group" until you fix it.

**Users → Invite** asks for a name and an email, and sends them a link to set their
own password. Quickest when you only have their address.

**Users → New user** is the full form: their login username (suggested from the
email, yours to change), job title, employee id, and contact details. It also lets
you **set a password now**:

| You set a password                                                                                                                                                 | You leave it blank                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| They can sign in immediately — but Reportly makes them replace it before they can use anything. A password you know is not a working credential to leave standing. | They are emailed a set-password link, exactly as an invitation does. |

Only the **email** is required. Mobile, WhatsApp/Telegram flags and a Discord handle
are all optional, and all start out **unverified** — you can record them, but only
the person themselves can prove them (see [Verifying your contact
details](#verifying-your-contact-details)).

The **designation** is chosen from a list, not typed — see below.

### Manage the designations

**Designations** (`designations:read`) is the catalogue of job titles a user can be
given. Making it a list rather than free text means "Sr. Engineer" and "Senior
Engineer" stop being two jobs, a title can be renamed in one place, and you can see
how many people hold each.

| Task                | Permission            | Notes                                                 |
| ------------------- | --------------------- | ----------------------------------------------------- |
| New designation     | `designations:create` |                                                       |
| Rename              | `designations:update` | Corrects **everybody** holding it — they point at it. |
| Retire (deactivate) | `designations:update` | Stops being offered; people who hold it keep it.      |
| Delete              | `designations:delete` | Refused while anybody holds it. Retire it instead.    |

The list shows a **head-count** beside each title. That count is the thing to look
at before you change one: a rename touches all of them at once, and a title cannot be
deleted while it is in use — retire it, and the people who hold it keep it while
nobody new is offered it.

### Manage the end users

**End users** (`end-users:read`) is the register of the people your team **supports** —
the ones an issue happens _to_. They are not accounts: they never sign in, they hold no
permissions, and they appear only on this page, in the journal's **End user** field and
in the end-user reports.

| Task          | Permission         | Notes                                                         |
| ------------- | ------------------ | ------------------------------------------------------------- |
| New end user  | `end-users:create` | Full name and employee number are both required.              |
| Correct one   | `end-users:update` | Every entry naming them points at this record, so it follows. |
| Make inactive | `end-users:update` | Out of the journal's picker; their history is untouched.      |
| Delete        | `end-users:delete` | Refused once an entry names them. Deactivate instead.         |
| Import        | `end-users:import` | Matched on the employee number; all or nothing.               |

Four shipped roles carry these: **End users viewer**, **editor**, **admin** and
**superadmin** — the last because deleting is a tier above administering everywhere in
Reportly. A journal role grants `end-users:read` and nothing more: naming somebody on
an entry is part of filing, maintaining the register is a different job.

The list shows an **entry count** beside each person, which is the reason the register
exists: it is what turns a staff list into the answer to "whose equipment keeps
failing". The full story, including how the journal narrows the list by department, is
in [End users](/user/end-users).

A user's designation is then picked from this list on their profile. A retired title
is not offered to anybody new, but if someone already holds one it still shows on
their profile (marked "retired"), so saving their profile never quietly strips it.

### Build the department tree

**Departments** (`departments:read`) shows the org structure of the company picked in
the top bar. Departments do **not** grant access — groups do. This is the shape of
the organisation, not who may see what.

| Task                 | Permission           | Notes                                             |
| -------------------- | -------------------- | ------------------------------------------------- |
| New department       | `departments:create` | Optionally under a parent, forming the tree.      |
| Rename / move        | `departments:update` | It cannot be moved under one of its own children. |
| Deactivate           | `departments:update` | Reversible; members and sub-departments intact.   |
| Delete               | `departments:delete` | Refused while it has sub-departments or members.  |
| Set members and HODs | `departments:assign` | Admin-only; Manager does not hold this.           |

**Prefer deactivating.** Deleting is refused while a department still has people or
sub-departments in it, so a whole branch of the org chart can never vanish by
accident.

### Saving keeps you where you are

Saving an edit stays on the page, with a brief confirmation in the corner — you can
carry on making changes instead of finding your way back. Creating something opens
what you just made, which is where the next edit happens anyway. Deleting is the
one that returns you to the list, because what you were looking at is gone.

The confirmations are yours to configure under **Your account → Preferences**:
whether they appear at all, which corner they sit in, and how long they stay
(including "until I dismiss it"). An administrator sets the default for everybody;
anybody may override it for themselves.

### Tables page from the top as well as the bottom

Every table carries the same paging controls above the rows and below them, so on a
full page you do not have to scroll to the end to reach "next".

### When an entry was written

The journal's **Created** and **Updated** columns (both in the Columns menu) and the
**Created** and **Last updated** rows on an entry's own page say when the record was
written and last touched — which is a different question from the date it is about.
The gap between the two is what tells a same-day record from one written up a week
later.

### A table opens the way you left it

**Columns** on any table lets you show or hide each column; clicking a header sorts;
the **Filters** panel narrows. All three are **remembered against your account, for
that table** — a refresh, a new tab or a different computer all open the table the
way you left it. They are kept per person rather than per browser because plant
machines are shared: your layout does not become the next person's.

Until you arrange a table, it opens on the organisation's default, and until an
administrator sets one, on the table's own — which usually hides the less common
columns so the table stays readable. Everything the row carries is one tick away in
the **Columns** menu.

If you administer Reportly, the **View** menu on each table holds two more:

- **Set as the default for everyone** — the table as it stands now is what anybody
  who has not arranged that table themselves will see.
- **Reset to the default** — throws away your own arrangement of this table and
  follows the organisation's again.

Arranging one table says nothing about the others: the journal you have set up your
own way and the tasks table you have never touched both do the right thing, and a
default set later still reaches the tables you have not arranged.

### Severity and priority are colour-coded

A severity badge takes its colour from where that severity sits in your own ladder —
the mildest is green, the worst is red, whatever you have called them — so a table
of entries shows what is serious without being read word by word. Task priorities
are coloured the same way: urgent red, high amber, normal blue, low grey.

### Filters open wide

The **Filters** panel is a wide, two-column panel on a desktop screen. Tables like
the journal have a dozen filters or more, and a narrow column meant scrolling
through them while most of the screen sat empty. On a phone it is a single column,
as before.

### How departments are shown when you pick one

Anywhere you choose a department — filing an entry, creating a routine, asking for
a shift change, filtering the journal — the list shows the department's name with a
smaller line under it saying where that department sits:

| The second line says   | When you see it                                                        |
| ---------------------- | ---------------------------------------------------------------------- |
| Its parent departments | The department is nested, e.g. `Engineering › Platform` under Backend. |
| The company            | The list covers more than one company (only your own profile does).    |

Two things follow from names being unique **per company**:

- Inside one company a name can never repeat, so a department is always
  identifiable by name alone; the parents are there to save you opening the tree.
- Across companies it easily repeats. If you work for two companies you may be in a
  "Maintenance" at each.

Forms that create something — an entry, a routine, a shift change — offer only the
departments of the company picked in the top bar, because that is the company the
new thing belongs to. If a department you expect is missing, switch company in the
top bar. **Users → _the person_ → Departments** is the one place that lists
memberships across every company, and there each one names its company.

These lists are searchable: type any part of the name, a parent, or the company.

### Set the reporting line

Open a department and use **Members** (`departments:assign`). Tick who is in it, and
for each person set three things:

| Field          | What it means                                                                |
| -------------- | ---------------------------------------------------------------------------- |
| **Rank**       | Head of Department, team leader, or member. A label — see the warning below. |
| **Reports to** | Who is above them. **This is the hierarchy.**                                |
| **Sites**      | Which locations their membership covers. Select none to mean _all_ of them.  |
| **Central**    | They travel between sites — rostered on the department's central rota.       |

Rank, reporting line, sites and **Central** can all be set from either end: the
department's **Members** tab, or **Users → _the person_ → Departments**. Whichever
page you are already on is the right one.

So a typical shape is: the boss in Management reporting to nobody; the HOD of
Engineering reporting **up to the boss** — a person in a _different_ department, which
is allowed and expected; the team leaders reporting to the HOD; and the juniors
reporting to their leader. One leader can cover several sites; pick more than one.

A person's **downline** is everyone below them in that line, at any depth — not just
their direct reports. Open **Users → _the person_ → Departments** to see it drawn out,
along with who they report to in each department.

### Read the organisation chart

**Organisation** (`departments:read`) draws the whole reporting line for the company
picked in the top bar.

|                   |                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| **Move around**   | Drag to pan, scroll to zoom, or use the buttons. **Fit to screen** scales the whole chart to the window. |
| **Fold a branch** | Click the badge under a card. The number on it is how many people are beneath — folded or not.           |
| **Department**    | Show only one department. People whose manager sits outside it are still drawn, from their own top.      |
| **Focus on**      | Show one person and everyone beneath them — their downline, drawn.                                       |
| **Highlight**     | Ring everyone matching a name, job title or email, without hiding the rest.                              |
| **Export**        | PDF, a self-contained HTML file, or CSV.                                                                 |

Exports carry whatever the **filters** are showing — that is part of what you meant.
They ignore which branches you happened to have **folded**, because folding is a way
of looking at the chart, not a claim that those people left.

- **PDF** opens your browser's print dialog; choose _Save as PDF_.
- **HTML** is one file with the pictures embedded, so it opens for somebody who has
  no Reportly account.
- **CSV** is one row per person, with their manager, depth and head-count — the
  questions a picture cannot answer.

> This chart is drawn from the very edges that decide who may see whose reports. If
> it looks wrong here, the access it implies is wrong too — which is the point of
> being able to look at it.

> **The reporting line is what decides who can see whose reports — the rank does
> not.** Making somebody a "Head of Department" grants them nothing on its own; what
> they can see comes from who reports to them. Check the downline on their user page
> after you change anything: that list _is_ the answer.

Reportly refuses a line that loops back on itself, or that names a manager who is not
in this company's org. Removing somebody who had people under them leaves those people
reporting to nobody rather than to a ghost — reassign them.

### Add, rename or retire a location

Open the company (**Companies → _name_**). Names are unique within a company.

| Task       | Permission         | Notes                                  |
| ---------- | ------------------ | -------------------------------------- |
| Add        | `locations:create` |                                        |
| Rename     | `locations:update` | Group scopes follow the rename.        |
| Deactivate | `locations:update` | Reversible. Group scopes are kept.     |
| Delete     | `locations:delete` | Refused while a group is scoped to it. |

**Prefer deactivating.** Deleting a location removes it from every group scoped to
it, which changes what their members can see. Reportly refuses the delete and names
those groups; you can then remove the scope deliberately, or deactivate instead.

Each company has a `Remote` location, created with it, for people without an
office. It can be renamed, but never deleted or deactivated.

### Somebody with no site sees every site

Site access is set per person (**People → _name_ → Sites**), and **a person with no
site assigned is unrestricted** — every site picker offers them all of them, and
every scoped list shows them everything. Nobody is narrowed until you narrow them,
because on a fresh install nobody has been placed yet and the alternative is an
application where no screen shows anything.

The consequence worth knowing: a person you forget to place sees the whole company
rather than nothing. If a site picker is offering somebody more than you expect,
check their Sites first — the pickers are scoped, so an unexpectedly long list is
almost always an unplaced person rather than a leak.

---

## Company administrator

Someone whose groups grant the update and delete permissions for a company and the
things inside it.

### Grant someone access

Access comes only from groups. To give a user permissions:

1. **Groups → _the group_ → Members** (`groups:assign`).
2. Tick the user, then **Save changes**.

The picker submits everyone who is ticked, not just your change — the server
replaces the whole membership. That is why it loads the current members first.

### Build a group

A group needs three things:

1. **Roles** — what its members may do.
2. **Companies** — where those permissions apply.
3. **Locations** — optionally narrower still. A location must belong to one of the
   group's companies, so assign the companies first; until then, the locations of
   other companies are not offered.

Then add **Members**.

### Retire a company

Open it (**Companies → _name_**).

**Deactivate** (`companies:update`) closes it for business. From that moment:

- **Nothing new can be filed into it and nothing in it can be changed** — journal
  entries, tasks, assets, devices, downtime, routines, shifts, locations,
  departments, categories, tags, parts. The API refuses the write and says why, for
  everybody including a superadmin. An exemption would make "deactivated" mean
  "deactivated unless somebody important is typing".
- **Everything stays readable.** Lists, exports, analytics and reports carry on. The
  point is to stop the company accruing work, not to hide the work already in it.
- **The app says so.** The company switcher labels it _(deactivated)_, and a banner
  sits at the top of every screen while it is the active company.
- Its locations and every group scoped to it are untouched; nothing is deleted.

Everybody holding `companies:update` is notified that it was closed — it changes
what other people can do, so it is not a private administrative act. Reactivating is
not announced: it restores the normal state of affairs.

**Reactivate** puts it straight back. That is deliberately _not_ one of the things
deactivation blocks — otherwise a company could never be turned back on.

**Delete** (`companies:delete`) destroys its locations, and every group scoped to
it loses that scope — which changes what their members can see. Reportly refuses
the delete and names what it would take, unless you confirm that explicitly. A
company that has only its `Remote` location and no groups deletes cleanly.

### Delete a group

**Groups → _the group_ → Delete group** (`groups:delete`).

A group holds no data of its own. Deleting it revokes its members' access and
destroys nothing — the users, roles, companies and locations it points at all
survive. The confirmation says how many people lose access.

System groups cannot be deleted.

### Build a role

**Roles & permissions → New role** (`roles:create`). Tick the permissions it grants,
grouped by the resource they name.

The seeded roles are marked **System** and cannot be edited or deleted: a role
defines what a permission set _means_, so changing one would silently re-grant
every group holding it. **Clone** one (`roles:clone`) to get an editable copy.

Editing a custom role changes what every group holding it may do, retroactively —
the editor names those groups before you save. Deleting a role is refused while any
group still holds it.

### Make two-factor compulsory

Three ways, and they add up rather than cancelling out — if any of them applies to
somebody, they must enrol:

| Where                                        | What it covers                                                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **A group** (Groups → _the group_ → Members) | Everybody in that group. The usual choice: "everybody in Admins enrols".                                                                   |
| **Settings → Authentication**                | The whole installation, and separately superadmins, who otherwise sit outside a rule that binds everyone else.                             |
| **A company's own setting**                  | Everybody working in that company. A company can require it where the installation does not; it cannot waive one the installation has set. |

**Nobody is locked out.** Somebody who has not enrolled keeps working normally until
the grace period runs out — the app shows a banner counting down — and after that the
only screen they can reach is the one that sets two-factor up. The way out is always
forward.

**The grace period** is in Settings → Authentication (seven days by default; zero
makes it bite immediately). It counts from when the requirement first applied _to
that person_, so somebody added to a required group later gets their own days rather
than a deadline that expired before they arrived.

If somebody loses their phone, an administrator with `users:manage-2fa` resets their
enrolment from their user page; they are then asked to set it up again.

### Turn the shipped roles off

**Settings → Access** (`settings:manage`). If you describe your access from
scratch, the fifty roles that ship with Reportly are noise. Switching them off hides
them from the pickers and stops them granting anything.

**Nothing is deleted.** Each group keeps the roles it holds, so switching them back on
restores every grant exactly as it was. Before you flick it, the panel says how many
people would lose _all_ access — those whose groups hold system roles and nothing
else. Superadmins are unaffected, so the switch can always be undone.

### See what a group actually grants

**Groups → _the group_ → Effective permissions.** A group with four roles answers
"what may these people do?" four times over, with overlaps. This tab is the union —
every permission the group grants, arranged the way the role editor arranges them,
and it is what the server checks when somebody in the group makes a request. Hover a
permission to see which role brought it.

On the **Roles** tab, what the group already holds sits at the top under
**Selected**, with the count beside the search box, and each role shows its
permission count and whether it is a **System** role or one of yours.

### Find a role, a group or a person quickly

The Roles, Groups, Designations, End users and Users lists each carry a **search
box** and a two-way **toggle** in the toolbar — System / Custom on roles and groups,
Active / Retired on job titles and people. They are the filters that get used
constantly, so they sit in the open rather than behind **Filters**, which still holds
everything else.

**One box, whichever fact you have.** Searching people matches their **name,
username, email or employee id**, and searching end users matches their **name or
employee number** — you type what you know rather than choosing a column first. The
same search backs every people picker in the app: naming somebody on a task, adding
them to a department, filtering a report by who filed it. Each option shows the staff
number beside the name, so what is on the row is what can be typed.

### Copy a system group

The seeded groups are marked **System**. Their roles and scope are fixed, because
changing them would silently change what everyone holding them can do.

To start from one, open it and use **Clone** on the groups list. You get an
editable copy of its roles and scope. Members are not copied.

### See where someone is signed in

**Users → _the user_ → Sessions** (`users:read`) lists their live sessions, with
the device and address each came from. **Sign out** (`users:update`) revokes one,
signing out that device only.

### Deactivate a user

**Users → _the user_ → Deactivate** (`users:update`). Every session they hold is
revoked immediately, and they cannot sign in again even with the correct
password. Nothing is deleted, and you can reactivate them later.

The last active superadmin cannot be deactivated — the API refuses, and says so.

### Check that email (or WhatsApp, or Telegram) actually works

**Settings → Channels → Send a test message** (`settings:manage`).

Sends one message straight away — not through the queue — and shows exactly what
the provider answered, refusal included. Leave the address blank to send to
yourself, or type one you can open.

Do this after changing any mail setting. A relay can accept a connection and then
refuse every message: that looks perfectly healthy from the outside and is
invisible until somebody says they never got their invitation.

### Cartridges belong to a site

Set the site when you **register** a cartridge — the field is on the form, and it
fills itself in for anybody who works at exactly one site. On an existing cartridge,
**Mark ready** asks which shelf it is going back on. The register has a **Site**
column of its own and a Site filter; "Where" still answers device-then-site, which
hid the plant whenever a cartridge was installed.

A cartridge carries the site it is stored at, and that now decides who sees it:

- The **register** shows the cartridges at your sites. A cartridge with no site set
  is visible to everyone — that is what "not placed anywhere" means, and every
  cartridge registered before this existed is in that state.
- Another site's cartridge answers **not found**, the same as the register says
  about it. A "forbidden" would confirm it exists.
- **Registering or restocking** into a site you do not hold is refused rather than
  filtered: it would put a record where you cannot look.
- **Installing** offers only the printers at your own sites, and sending another
  site's device id is refused too — a picker that merely hides an option is not a
  rule.

Who may do what is separate from where: `parts:read` to look, `parts:manage` to
register, correct and scrap, `parts:deploy` to install and book back in,
`parts:service` to record a refill or repair (this one pays points), and
`parts:configure` for the catalogues.

### Rotas: which site, and removing one

A rota belongs to **a department at a site**. The empty site selection is the
**central rota** — the one for people who travel — and it holds only staff flagged
central, so a site team will not appear on it.

If your site picker is empty, that is a **permission**, not an empty organisation:
the picker reads the locations list, which needs `locations:read`. Without it the
page falls back to the central rota and quietly shows the wrong team's calendar. The
shipped shift roles grant it; a hand-built role may not, and the page now says so
rather than pretending.

**Deleting a rota** removes the month and every shift in it, and it cannot be
undone. It needs `shifts:delete`, which is a superadmin's alone — building a rota
and destroying a published one are different acts.

### Setting the working day and the points a severity is worth

**Settings → General → Timezone** is chosen from a searchable list of every zone
your browser knows — search by city, "Kolkata" finds `Asia/Kolkata`. It decides the
day the _server_ counts by: which day a routine occurrence belongs to, which day
points were earned on, when a month closes. Anything you see in a browser already
follows your own clock.

**The most points an entry can be worth is set per severity**, under **System →
Journal setup → Severities** — not under Settings. A tier may share its ceiling
among several people; it can never exceed it.

**An entry filed against a task is worth what the task is worth**, not what its
severity allows. Every task carries a points number, set by whoever raised it and
changeable only by a manager; that number is the ceiling the author splits from.
Severity still sets the ceiling for everything not filed against a task.

**Settings → Tasks → Points** holds the one ceiling that bounds them all — the most
any single task may be worth, 100 by default. It exists so somebody writing their
own task cannot decide it earns a thousand.

**Regrading tells the people doing the work.** Changing a task's points sends
everybody on it a notification saying what it was and what it is now — finding out
at review time that the job you took on for forty pays ten is not a thing to
discover quietly.

### Giving yourself work

**Tasks → New task** lets anybody plan their own day: a task assigned to themselves,
which they complete like any other. Completing it opens an entry pre-filled from the
task, so the work still reaches the journal and is still scored there — a self-made
task is worth exactly what the same work would be worth if a manager had asked for
it.

An entry filed from a task **arrives with everybody who worked the task already on
it** — including anybody who handed it over part-way through — and the author
divides the points between them. Nobody has to remember who else was on the job.

**It can only ever be for yourself.** Handing work to somebody else needs
`tasks:create`, which managers hold; an ordinary person holds `tasks:create-own` and
the assignee is fixed to them. That is true even for somebody who has people
reporting to them without being a manager in the app — the narrow grant means
_yourself_, not _yourself or anyone below you_.

Assigning something to yourself sends you no notification. You know.

### The journal, and whose entries you are looking at

The journal opens on **the last week, newest first, your direct reporting team** —
the question most people arrive with. It used to open on every entry anybody could
see, in no particular order, which for a head of department is the whole
organisation back to the beginning.

Every one of those is an ordinary filter, so widen or clear them freely:

- **Whose** — only mine, my direct team, two levels down, my whole team,
  **everyone except my direct team**, or everyone I can see. The last-but-one is for
  a head of department reading everything that is _not_ their own immediate team.
  Like every other scope it can only ever narrow what you may already see.
- **Review** — **Waiting for review**, **Reviewed**, or **Not ready to review**. It
  does not show the score (scoring stays blind upward), only where the entry stands.
- **Source** — **Raised directly** or **From a task**: breakdowns somebody reported,
  versus work somebody was asked to do. Offered always, unlike **Kind**, which only
  appears while planned work is switched on.
- **Occurred** and **Submitted** — date ranges, beside the report date.

**Points are columns too.** **Self points** is the author's own split, which anybody
on the entry may see. **Review points** is the manager's review and is **blind
upward**, exactly as on the entry itself: only somebody above the author sees the
number, and for everybody else — the author included — the column reads **—**. The
server withholds it rather than the table hiding it. An entry nobody has scored
reads **—** in both, which is not the same as scored nothing.

The table has a **Review** column saying the same thing per row, so a list of thirty
entries shows at a glance which ones are still waiting. Like the filter, it says only
_where the entry stands_ — never what anybody gave.

**"Waiting" means a reviewer can act on it today.** An entry is waiting only when it
is submitted, resolved, and not rejected — the same three things the server insists
on before it will accept a score. Anything else reads **—**: still being worked,
finished in a way that earns nothing (cancelled, duplicate, not an issue), or struck
out. It used to say "Waiting" for all of those, which put work in managers' queues
that the server would have refused to score.

**My day** is its own page under Work now, rather than the journal's first tab, so
opening the journal takes you to the entries.

Each entry names the manager who will score it under **Reviewed by** — or says
**Nobody set**, which means it will sit unscored until the reporting line is fixed.

### Finding a device

**Devices** has a search box for the name, and filters for **department**,
**location**, the **asset** it stands at, and when it was **added** — alongside the
asset tag, tag/serial and status. The API always answered those questions; the page
simply never asked them, so the only way to see one department's machines was to
read the whole register.

### See when somebody was last here, and who is signed in now

**Users** shows a **Last seen** column with a **Signed in** badge for anybody
holding a live session — but only for people with `users:sessions:read`. Without
it the column is not drawn and the API does not send the field at all, because
when a colleague was last at their desk is attendance data, not directory data.

Three filters come with it: **Signed in now**; **Not seen for** (over a week, a
month, three months, a year) — the long-inactive list, which **includes people who
have never signed in at all**, since they are most of the answer to "who is not
using this?"; and **Last seen** as a plain date range for a particular window.

The same permission now governs the **Sessions** tab, which shows a person's
devices, addresses and times. It used to sit behind plain `users:read`, which made
gating anything beside it pointless.

"Signed in" means "holds a session that has not expired". Reportly cannot know
somebody walked away from the desk, and does not pretend to.

### Stop people resetting their own password

**Settings → Authentication → Password reset** (`settings:write`).

With it off, the **Forgot your password?** link is not drawn, the endpoint refuses
and says to ask an administrator, and every attempt is audited. You then set
passwords yourself from **Users → _the user_ → Security → Set a password**.

Turning it off does not stop you inviting people, even though an invitation uses
the same machinery underneath.

### Let somebody back in after too many failed sign-ins

**Users → _the user_ → Security → Release** (`users:manage-2fa`).

Too many failed sign-ins in a row and the account is held for a few minutes. The
count is per person **and** per address, and only failures count — so a colleague
fumbling their password on the same office connection cannot refuse your correct
one, and signing in successfully clears it.

You are told without having to look: anybody holding `users:manage-2fa` is notified
the moment an account is held out — once, on the attempt that closes the door, not
once per wrong password. The **Users** list also shows a **Locked out** badge in the
_Sign-in_ column, so you can see who is stuck without opening anybody. Both the badge and the card read the live
counter, so they are never a stale copy of a lock that has already expired.

Releasing is written to the audit trail. Treat it the way you treat a two-factor
reset: somebody who talks you into it has bought themselves another run of guesses
at that account.

### Remove someone's two-factor

**Users → _the user_ → Security → Remove** (`users:manage-2fa`).

This is the **only** way back for someone who has lost both their authenticator and
their recovery codes: the screen that turns two-factor off asks for a code from the
device they no longer have.

It is the one thing you may do to somebody else's second factor. You cannot turn it
**on** for them — that needs the authenticator in their own hands — and you cannot
read it.

Removing it signs that account out everywhere, is written to the audit trail, and
emails the person that it happened.

> **Treat a reset request as an identity check, not a chore.** After this, the
> account is protected by its password alone. Anyone who can talk you into doing it
> has got past their second factor without ever touching it — which is exactly why
> `users:manage-2fa` is a separate permission, held by Superadmin and Admin but not
> Manager.

If the person locked out is the **only superadmin**, this screen cannot help — they
are the one who cannot sign in, and nobody is left to click it. That case is
recovered from the command line: see [Operations](operations.md#two-factor-lockout).

---

## Superadmin

Bypasses every permission check, and is the only role that can see every company.

### The settings screens

See [Configuration](configuration.md). Everything applies immediately.

### Investigating something

Reportly gives you one thread to pull. Every request has an id, and it appears
everywhere that request touched.

1. **Audit → _the event_ → Details** shows who did what, and the **request id**.
2. **Logs → Search**, filter on that request id, and you have every log line the
   request produced — including anything the browser reported.
3. **_The record_ → History** shows the field-level before and after for any user,
   group or company.

The audit trail is append-only. Nothing in the application can edit or delete it.

### Watching the system live

**Settings → Debug** turns on verbose logging, with query counts per request, for a
duration you choose. Then **Logs → Live tail** streams lines as they arrive; pause
it whenever you like. It stops polling on its own when the tab is in the
background.

Debug switches itself off when the time is up.

### Deciding what the organisation is told

**Settings → Notifications** is a grid of every event against every channel. It is
both the default and the **ceiling**: a person's own preferences move inside it and
can never switch on something you have switched off. See
[Notifications](user/notifications.md).

### Switching an optional module on

**Cartridges** is off until a company turns it on, and while it is off it does not
exist for that company — the navigation hides it and its routes answer 404 rather
than 403, so nobody learns the feature is there. Switch it on per company in
Settings. See [Cartridges](user/cartridges.md).

Queue administration is gated by the server rather than by a permission: unless
the installation runs with `QUEUE_ADMIN` set, those routes are never mounted.

### Backups

**Backups** schedules a database dump and a copy of the attachment store, each
with its own retention. Retention counts copies, not days.

**Test a restore before you need one.** A backup nobody has restored is a
hypothesis. See [Operations](operations.md).

### Resetting the superadmin password

There is no way to do this in the app. On the server:

```bash
pnpm --filter @reportly/api cli reset-superadmin
```

It prints a new random password once. See [Operations](operations.md).
