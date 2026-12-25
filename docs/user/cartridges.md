# Cartridges

Some teams look after things that go round: a printer cartridge is refilled,
fitted to a machine, used up, brought back, and refilled again. Each one has its
own identity, its own history, and a point at which it is no longer worth
keeping.

Reportly tracks those as **parts**. The screens say "cartridges" because that is
what most teams using this are refilling, but nothing underneath knows what toner
is — the vocabulary is a catalogue you fill in yourself, so a team looking after
UPS batteries, filter units or calibrated tools uses the same module with
different words.

> **This module is off by default, per company.** See
> [Switching it on](#switching-it-on). Until then it is not in the sidebar and
> its pages do not exist — which is the point: a company that does not do this
> work should not have to look at it.

![The cartridge register, grouped by where each part is](../screenshots/cartridges.png)

---

## Switching it on

**Settings → Features → Cartridges → Switch on**, beside the company. Only a
superadmin can (`features:manage`).

Two things are decided here:

| Setting            | What it means                                                                       |
| ------------------ | ----------------------------------------------------------------------------------- |
| **Cartridges**     | Whether this company does this work at all. Off, and nobody here sees the module.   |
| **Failure window** | How soon a part coming back faulty counts against the service before it. See below. |

It is per company, not per server: one company on an installation can refill
cartridges while another never sees the word.

Switching it **off** deletes nothing. The cartridges, their history and their
points stay exactly where they are, out of reach until it comes back on.

---

## The lifecycle

A part is always in exactly one of four states, and the screen only offers the
move it can actually make.

```
  needs service ──service──▶ ready ──install──▶ installed
        ▲                      ▲                    │
        │                      └──mark ready────────┤ book in
        └──────────────────────────────────────────-┘
        └──────────── scrap ──────────▶ scrapped
```

**Needs service** — on a shelf and _not_ usable: newly collected, or just back
from a printer. Refill or repair it first.
**Ready** — serviced and deployable. **The only state an install accepts.**
**Installed** — in a machine. A part is in one machine at a time.
**Scrapped** — retired. The only state it never leaves.

> **Why two shelf states.** These were one state called "in stock", which was two
> answers wearing one name: a cartridge just refilled and a cartridge sitting
> empty looked identical, and both could be installed. Whether a part is usable
> is the question this module exists to answer, so it is the status.

**Registering** asks which of the two it arrives in. A new cartridge from the
supplier is _ready_; one collected from a printer for refilling is not, and that
is the default — a part wrongly marked ready gets installed empty, which costs
more than a click.

**Mark ready** is for a cartridge that came off working and needs nothing — a
printer retired, a wrong fit spotted early. It is the only way to reach _ready_
without recording a service, and it exists precisely so nobody invents a refill
to move a part along.

Three refusals are worth knowing about, because they are deliberate rather than
oversights:

- **A part that does not fit is refused.** Compatibility is a property of the
  model — "an HP 12A fits an M404" — so it is stated once rather than per
  printer. A cartridge in the wrong machine will not work whatever the record
  says.
- **Nothing goes back into a printer without being made ready.** It is either
  serviced, or **marked ready** — which exists precisely so a cartridge that came
  off working has an honest way back. Forcing a service record to move it would
  pay somebody for work nobody did.
- **A part cannot be scrapped while it is installed.** Book it back in first; a
  part inside a machine is still inside it.

---

## The register

A table like every other register in Reportly — the server pages, sorts and
filters it. Filter by **status** for the workshop queue, by **model** for one
kind of cartridge, by **Site**, or search the identifier. A part past its rated
cycles is flagged in the Cycles column.

### Cartridges belong to a site

**You see the stock at your own sites, and nobody else's.** The register, the
detail page and the install picker are all scoped the same way, so a technician at
one plant is never offered a printer or a cartridge at another. Asking for one
outside your sites answers _not found_ rather than _forbidden_ — the register
already declines to admit it exists, so the detail page says the same.

**A cartridge with no site set stays visible to everybody.** Every cartridge
registered before sites existed has none, and hiding those would empty the register
at a stroke. They show as **Not placed** until somebody sets one.

---

## Registering one

**Cartridges → Register.** Needs `parts:manage`.

The **identifier** is the label your team writes on the part. It has to be unique
within the company, because it is how a person at the printer and the record in
Reportly agree they are talking about the same object.

Every part points at a **model**, which is what carries the compatibility list and
the rated cycle count. Add models first, under **Cartridge setup**.

The **Site** is where the cartridge lives. If you work at exactly one site it is
filled in for you. You can only register stock into your own sites — sending
another site's id is refused rather than quietly filtered, because it would put a
record where the person who made it cannot look.

### The site is not the machine

They are two different things, and one never overwrites the other:

- **The site** is whose stock the cartridge is — which plant owns it. It decides
  who can see it, and it does not change when the cartridge goes into a printer.
- **The placement** is which machine it is in right now, and the history of every
  machine it has been in.

**A cartridge can only go into a machine at its own site.** The install picker
offers that plant's printers and no others, and sending another site's machine id
by hand is refused. Move the cartridge to the other site first if that is really
what you want.

In the register, **Where** is the machine and **Site** is the plant. A cartridge
that is not in a machine reads **In store** — the two columns never print the same
answer twice.

### One cartridge to a machine

A printer holds **one cartridge at a time**, so installing a second is refused,
naming the one already in it. The install picker still **lists** that printer
rather than hiding it — greyed out, with the cartridge number that is in the way
underneath, because a machine missing from the list reads as a broken list to
somebody standing in front of it. Book the old one back in and the printer becomes
selectable again.

This used to be per **model** rather than per machine, so that a printer taking a
set of four colours could hold all four. On a fleet of mono machines that quietly
allowed a second cartridge to be installed on top of the first whenever the two
were different models — and two cartridges in one printer each claim a share of
the same pages, which makes both tours wrong. A printer that genuinely takes a set
would need this reading the device's type; it is not open to everything now.

### Setting or correcting the site

Open the cartridge and use the **Site** control on its page. It needs
`parts:manage`, and it works **whether or not the cartridge is installed** — a
cartridge booked in at the wrong plant can simply be corrected.

This is how the cartridges you registered before sites existed get placed: they
read **Not placed** until you set one, and until then they are visible to everyone.
Stock with no site yet may go into any machine you can reach, and **takes that
machine's site when you install it** — so unplaced cartridges place themselves as
they are used.

### Correcting the number

**Edit number** on the cartridge page changes the identifier, behind the same
`parts:manage`. The number is how the person standing at the printer and the record
in Reportly agree they mean the same object, so a typo in it is worth fixing rather
than living with.

---

## Recording a refill or a repair

**Open the part → Service.** Needs `parts:service`.

Available on any cartridge on a shelf, whether it is waiting for work or already
ready — so the first refill of one you have just registered takes two clicks, and
a top-up before it goes out is recordable too. Refused only while it is inside a
machine (book it back in first) or once it has been scrapped.

**Recording a service is what makes a cartridge ready.** Pick what was done, and enter
what it used — toner in grams, a drum as one each. Leave a box empty for anything
you did not use.

The consumables offered are the ones that kind uses — a refill lists toner and a
repair lists the spares, so neither offers the other's. See
[what a kind uses](#what-a-kind-uses).

Two things the form deliberately does not do:

- **It does not ask what the job is worth.** The points come from the model and
  the service kind, resolved on the server, so what you see and what the ledger
  pays cannot drift apart.
- **It does not touch stock.** This module records what a job consumed. It has no
  stock levels, no reorder points and no low-stock warnings, and it must never
  look as though it knows what is left in the cupboard.

Recording a service puts the part back in stock and adds one to its cycle count.

---

## A cartridge's history

Open any cartridge and its whole life is one table, newest first: registered,
installed into a printer, taken out with how it ended and what it printed,
refilled or repaired with what that used and what it paid.

Installs and services used to sit in two lists side by side. That reads fine and
analyses badly — "was it refilled before or after that printer chewed it?" is a
question about one sequence, and two lists leave you interleaving them by eye.

Filter it by **event** to see only the services or only the tours of duty, and by
**printer** once the cartridge has been in more than one. A reversed service keeps
its place with the reversal shown beside it; nothing is ever removed from the
record.

---

## Page counts

A cartridge that gives 2,000 pages one time round and 600 the next is telling you
something. Reportly records what each tour of duty printed, and compares it with
what the model is rated for.

### Recording it

**When you install it**, type the printer's own page counter. **When you book it
back in**, type it again — the difference is what the cartridge printed.

Two readings rather than one "pages printed" box, because whoever books a part in
can read today's counter and cannot know what it said when the cartridge went in
weeks ago, quite possibly under somebody else. Each person types what is in front
of them and Reportly does the subtraction. The book-in form shows the opening
reading, so you can see both numbers together.

**The counter belongs to the printer, not to the cartridge.** This is the thing
worth getting straight, because a cartridge moves between machines and carries no
count of its own. A tour's pages are the difference between two readings of
_whichever printer it was in at the time_, so moving a cartridge around costs
nothing — the arithmetic never spans two machines. A cartridge's life total is
simply its tours added up.

**You type it once a day.** If the printer was already read today, on the
[print log](./print-log.md), at another change or on its own page, both forms say so
and fill the number in. Leave it, or type a higher one if it has printed since. On any
other day the box starts empty. A reading **below** the last one is refused:

> PRI-KOS-PKG-L10 last read 114,381 pages, and a counter does not go down.

A counter only goes up. When one appears to have gone down, either the machine
was replaced or its total was cleared — which is worth recording — or somebody
has read the wrong number off the display. Saying which is the whole point, so
the form asks outright, and ticking **"the counter was reset, or this printer was
replaced"** starts a new series rather than counting the gap as pages printed.
That box is shown only to people with the `device-meter:reset` permission. Anybody
else is asked to check the number, or have one of them record it.

Where a machine has no counter to read, the form asks for the page count directly
instead. Both are optional: a team that records neither still gets a working
module, and the tour simply says "pages not recorded".

### Reading a counter between swaps

A printer's page counter can also be read on its own, from the printer's page
under **Assets → Devices**. Worth doing on a round, because between two cartridge
swaps a machine may print for months — and a printer's output over any period
shorter than a cartridge's life cannot be worked out from swap readings alone. A
window with fewer than two readings reports "not known" rather than nought, which
is the honest answer and not the same as a machine that sat idle.

The same page lists **every reading** the printer has: the number, when, who took
it, and whether it came from an install, a book-in, a round, or a reset. Resets
are called out by name, because a reset is the only legitimate way for the series
to go backwards and a wrong one quietly changes every page figure built on it.

If one machine has been declared reset several times, the page says so. A printer
is replaced rarely; several resets in a window almost always means somebody has
been reading the wrong line of the display.

### Reading it

Each finished tour shows what it printed, and — when the model has a rated
figure — what fraction of it that was.

![One cartridge: its service history, its tours of duty, and a reversal](../screenshots/cartridge-detail.png)

The cartridge above is the awkward case worth understanding. It was refilled,
went out, and came back faulty three days later having printed 640 pages against
a rated 2,300 — so the refill's points were reversed, and both the award and its
reversal stay on the record.

The part's header carries the average across its measured tours, so a cartridge
that is quietly declining is visible before it fails outright. Tours nobody
measured are left out of that average rather than counted as zero, which would
make a healthy part look like a failing one.

**"Meter reset — pages unknown"** means the closing reading was lower than the
opening one. That is a counter that was reset or a printer that was replaced, not
negative pages. Reportly keeps both readings exactly as they were typed and
declines to report a number it cannot stand behind.

### Putting a reading right

A reading that went in wrong can be corrected. Open the cartridge, find the tour
on its timeline, and use **Correct the readings**. It needs `parts:manage` —
taking a reading is the technician's job; rewriting one that every page figure
depends on is not.

If the number is also the printer's counter for the day on the
[print log](print-log.md#changing-a-counter), it can be changed there and here for the same
time only. After that it needs `print-log:correct` as well.

**Either box can be left empty**, and that matters as much as changing a number.
A reading entered before anything checked it is often not wrong by a digit but
unknowable — nobody now remembers what the machine said. Clearing it leaves
"pages not recorded", which is true, where a guess would not be.

The printer's own series moves with the correction, so the tour and the machine
keep telling the same story. A tour that is still open cannot be corrected: its
closing reading has not happened yet, and its opening one is what the next
reading is checked against — book the cartridge in and the form asks for it
properly.

### What it does not do

**Nothing to points.** A poor yield is shown, and highlighted below half the
rated figure, and that is all. It measures what people printed as much as it
measures the refill, and the reversal already covers a cartridge that genuinely
did not work. Like the rated cycles: compared against, flagged, never enforced.

---

## Points, and getting them back

A refill or a repair pays into **the same points ledger** as journal work and
routines. That is deliberate: a point earned refilling a cartridge has to be
comparable with a point earned filing work, or the standings mean nothing. They
show on **My points** under the **Cartridges** source.

What it pays is the model's rate for that kind of service, falling back to the
kind's own default — so "Refill" can be worth 3 on a small cartridge and 5 on a
big one without inventing a second service kind.

### When a part comes straight back faulty

Booking a part in asks how the tour ended. **Faulty** is a decision, not a note:
if the part lasted no longer than the company's **failure window**, the points for
the service before it are taken back, and the person who did it is told.

Three things about that:

- **The window matters.** Outside it, the part wore out rather than the refill
  being wrong. Docking somebody two months later for a cartridge that ran dry is
  how a scoring scheme stops being trusted. Setting the window to **0** switches
  the reversal off entirely.
- **Nothing is deleted.** The reversal is a second, negative entry sitting beside
  the original — both stay on the ledger and on the part's history. A score that
  drops with nothing to show for it is worse than one that shows the award and
  its reversal side by side.
- **It happens once.** If the same cartridge goes out and fails again with no new
  service in between, nothing further is taken back. There is nothing new to
  reverse.

---

## Cartridge setup

**Cartridges → Cartridge setup.** Reading it needs `parts:read`; changing it needs
`parts:configure`.

| Tab               | What it holds                                                                    |
| ----------------- | -------------------------------------------------------------------------------- |
| **Models**        | The kinds of cartridge: what each fits, its rated cycles and pages, what it pays |
| **Service kinds** | What can be done to one — Refill, Repair, whatever you call it — and its value   |
| **Consumables**   | What gets used up: toner powder, drums, blades, chips, and the unit each is in   |

Nothing here is ever deleted. A service kind that scored somebody's work has to
survive, or the history it scored stops meaning anything — so retiring one marks
it **no longer offered** and leaves every past record intact.

### Fixing what you typed

Names are editable everywhere in **Cartridge setup**: a model's name, its rated
services and rated pages; a service kind's name and default points; a
consumable's name and unit. A mistake made at creation is corrected in place
rather than retired and made again.

Two of those change what later numbers mean rather than merely what they are
called. **Rated pages** and **rated services** are compared against a part's
running totals, so a correction moves every "past its rated life" verdict at
once — which is the point, if the figure was wrong. A consumable's **unit** does
not convert what is already recorded: quantities logged as grams stay the
numbers they were. Change the unit only to correct a label, never to switch a
consumable from grams to kilograms mid-life.

### What a kind uses

**Cartridge setup → Service kinds → Uses.**

Each kind says which consumables it may take, and how much:

| Column    | Meaning                                                                   |
| --------- | ------------------------------------------------------------------------- |
| tick      | This kind may use it. Untick it and it is not offered, and not accepted   |
| **least** | Above zero makes it required — a refill that used no toner did not happen |
| **most**  | A ceiling, so a slipped decimal is refused rather than recorded           |

So a Refill can be set to toner only, at least 1 and at most 2, while a Repair
lists the drum, blades and chip with none required — a repair may be a repair
without any spare at all.

Tick nothing and the kind is **unrestricted**: everything offered, nothing
required — which is the usual reason a Refill offers a drum and a chip alongside
the toner. The kind's row says so, and points at **Uses**. That is how every kind behaved before these rules existed, so adding
them changed no kind already in use.

The rules are enforced when the service is recorded, not merely in the form — a
stale tab is still refused, and told which consumable and which kind.

### What a model fits

Compatibility is by **device type** — "an HP 12A fits an M404" — so it is stated
once rather than per printer. The types come from
**Journal setup → Device types**, where they belong to a department; if the
machine you want is not in the list, add it there first.

> **Device types, not asset types.** The two sit near each other in the
> vocabulary and are easily confused. **Assets** are the structural tree — plant,
> line, station, building. **Devices** are the machines you report on, each
> standing at an asset. A printer is a device, so a printer type is a _device_
> type. A part is installed into a device, and an asset type will never appear in
> this list.

Use **Fits** on a model's row to change it later. A model that fits nothing says
so, and every attempt to install a part built on it will be refused until it
fits something.

### Rated cycles and rated pages

A model may say how many services its maker rates it for, and how many pages one
charge should produce. Both are optional, and leaving the page figure empty gives
you page counts without a comparison rather than a comparison against zero. Passing that number
**warns and never refuses**: the figure is an opinion, and the technician holding
the part has better information. When a part crosses it, whoever may scrap parts
is told once, and the part is flagged wherever it appears.

---

## Reports

Under **Reports**, in a **Cartridges** tab of their own. They all print and export
to a spreadsheet like every other report, and can be saved as views.

| Report                        | The question it answers                                            |
| ----------------------------- | ------------------------------------------------------------------ |
| **Cartridges — the register** | What do we have, where is it, how many cycles has each done        |
| **Cartridge services**        | What was refilled or repaired, by whom, what it used, what it paid |
| **Consumable usage**          | How much toner, how many drums and blades went in this period      |
| **Cartridge workload**        | Who serviced how many, what they used, and how much came back      |
| **Cartridge handling**        | Who fits, who removes, and who does anything to them afterwards    |
| **Cartridge failures**        | What came back faulty, after whose refill, and who took it out     |
| **Cartridge health**          | Which cartridges fail or yield badly — the ones to retire          |
| **Printer health**            | Which _printers_ eat cartridges                                    |
| **Printer pages**             | What each machine has printed, and how many cartridges it took     |
| **Cartridge pages**           | What each cartridge has printed, this period and over its life     |

**Cartridge workload** answers "who did what". One row per person: how many
services, split by kind, how many distinct cartridges, what they consumed, and —
the column that makes it more than a tally — **how many of their services came
back faulty**. Twelve refills is not a fact about anybody until you know whether
they held up; the same number with three returns and with none describe two
different technicians. It counts a comeback whether or not the points were
reversed, because a cartridge that failed a month later still failed, and the
reversal only fires inside the failure window.

**Cartridge handling** answers a question the workload report cannot. That one is
built from service events — so somebody who only ever _swaps_ cartridges leaves no
row on it at all. They are invisible precisely because they did nothing.

One row per person, for the period:

| Column                   | What it counts                                                             |
| ------------------------ | -------------------------------------------------------------------------- |
| **Fitted**               | Cartridges they put into a machine.                                        |
| **Removed**              | Cartridges they took out.                                                  |
| **Removed faulty**       | Of those, the ones booked in as faulty rather than just spent.             |
| **Serviced**             | Refills and repairs they carried out, with the kinds beside it.            |
| **Left unserviced**      | Cartridges they removed **as faulty** that nothing has been done to since. |
| **Services per removal** | The first four as one number — what "just swapping" looks like.            |

**Left unserviced** is the column it exists for: a dead cartridge pulled out, a
fresh one fitted, and the dead one left on a shelf. Only _faulty_ returns count — a
cartridge taken out because it was spent and swapped for a full one needs nothing
done to it, and counting those would turn the column into an accusation about
ordinary work.

> **It is a prompt, not a verdict.** Whoever books a part in is not necessarily
> whoever repairs it. In a shop where one person swaps and another refills, a high
> number here is the division of labour working exactly as intended. The report says
> what happened; reading it takes somebody who knows the shop.

**Printer pages** and **Cartridge pages** answer the same question from two ends:
what has actually been printed. Both are read off the printers' counters, because
a cartridge carries no count of its own — so their totals agree by construction,
and if they ever disagreed one of them would be inventing a number.

**Printer pages** is one row per machine: pages over the window, the last reading
and when it was taken, how many cartridges it got through, and the mean each one
managed. It also counts how many times the counter was declared **reset** — a
printer is replaced rarely, so a machine showing several is usually one whose
display is being misread, and that is a data problem worth fixing at the source.

**Cartridge pages** is one row per cartridge: tours in the window, pages this
window, pages over its whole life, the mean per tour, and the life total against
the model's rated yield. That last column is the one to act on. A cartridge
finishing well under its rating refill after refill is either being pulled early
or not being filled properly, and neither shows up in a single tour.

Pages over a window are the gaps between consecutive readings added up, and the
step across a **reset** is left out — it is a replaced machine or a cleared total,
not pages anybody printed. A window with fewer than two readings says "not known"
rather than nought: a period nobody read the printer in is not a period it printed
nothing in. If that shows up more than you would like, take a reading on a round.

**Cartridge failures** is the one that answers "did the work we did hold up". Each
row is a faulty return: how long it lasted, what it printed, the refill or repair
it had been given first, **who did that**, **who took it out**, and whether the
points were reversed. A cartridge that failed with no service before it says
"never serviced" rather than leaving a blank — it arrived broken, which is not
somebody's work gone wrong.

Naming the person is not about blame; the reversal has already moved the points.
It is so a pattern in _whose_ refills come back is visible at all, which is the
only way to spot somebody who needs showing something rather than docking.

The last two are the ones to look at when something feels wrong, and they are
deliberately separate. A cartridge failing repeatedly is a cartridge problem;
three **different** cartridges failing in one printer is a printer problem, and
only grouping by machine tells them apart. Both list the worst first, because a
report meant to surface trouble should not ask you to sort it.

**Filtering by person.** The four reports that have a person to narrow by —
services, consumable usage, failures and workload — offer a **Serviced by**
picker. The register and the two health reports do not: a cartridge has no
technician, and offering a filter that changed nothing would read as a broken
filter rather than an inapplicable one.

A reversed service shows in the log with its reversal noted rather than netted
away, the same as everywhere else.

The whole tab is absent for a company that does not use the module, and running
one of these reports there is refused rather than answered with an empty table.

### Something to look at

The health reports rank what they are given, so with two cartridges and one
refill they have nothing to say. To see them working:

```bash
pnpm --filter @reportly/api cli seed:demo-cartridges
```

Ten invented cartridges with tours of duty and services, built from **your own**
models, printers, service kinds and consumables — two of which fail early every
time, so the health reports have something to find. Safe on a database holding
real work, unlike `seed:demo`, because it adds only cartridges. Every identifier
is prefixed `DEMO-`, and the command prints the two statements that remove them
again.

---

## Who can do what

| Permission        | Allows                                                            |
| ----------------- | ----------------------------------------------------------------- |
| `parts:read`      | See parts, their history, and what has been done to them          |
| `parts:deploy`    | Install one on a machine, book it back in, put it back on a shelf |
| `parts:service`   | Record a refill or a repair — the act that pays points            |
| `parts:manage`    | Register parts, correct them, scrap them                          |
| `parts:configure` | The catalogues: models, compatibility, service kinds, consumables |

Two ready-made roles use them: **Cartridge technician** (read, deploy, service)
and **Cartridge admin** (all five).

`service` is separate from `deploy` on purpose. Installing a cartridge and
recording that you refilled it are different acts, and only one of them pays.

None of these do anything unless the company has the module switched on. The
setting says whether this company does this work; the permission says who does
it, and neither substitutes for the other.

---

## Notifications

Two, both narrow:

| Notification                    | Who is told                               | When                                             |
| ------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| Points for a service taken back | The technician whose service was reversed | A part came back faulty inside the window        |
| A part passed its rated cycles  | Whoever may scrap parts (`parts:manage`)  | The service that takes it past its model's limit |

Both can be turned off per person under **Profile → Notifications**, within
whatever the administrator's matrix allows. See
[Notifications](notifications.md).

---

## Questions

**Can I track something that is not a cartridge?**
Yes, and it is designed for it. Nothing in the module names toner or printers:
what a part is, what can be done to one, and what that uses up are all catalogue
entries. The screens are labelled "Cartridges" because that is what most teams
here are refilling.

**Does it manage stock?**
No, deliberately. It records what each job consumed. There are no balances, no
receipts and no reorder points anywhere in it — a half-built inventory system that
looks authoritative and is not would be worse than none.

**Somebody scrapped a part by mistake.**
Scrapping is final by design, and there is no un-scrap. The record and its whole
history survive, so nothing is lost; register the physical part again under its
own identifier if it really is still in service.

**Why is a printer missing from the install list?**
The list holds only machines this cartridge's model fits — a desktop or a switch
will never appear there. If the printer you want is missing, either its model
does not list that printer's **type** yet (fix it with **Fits** on the model's
row under Cartridge setup → Models) or the printer has not been registered as a
device of a fitting type.

**The device type I want is not in the "Fits" list.**
Device types are not part of this module — they are the kinds of machine your
company keeps, and they live in **Journal setup → Device types** under a
department. Add one there and it appears here.
