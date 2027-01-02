# Internet links

Keep every internet connection in one place, let your monitoring tool say when one goes
down, and record what was done about it.

A superadmin switches it on for a company under **Settings → Features**. It then appears
as **Internet** in the side menu, with **Internet links**, **Outages**,
**Service requests** and **Uptime graphs**.

## Adding links

Press **Add a link** and give it a name and a provider. Everything else can wait:
the site, speed, circuit and account numbers, addresses, support contacts, plan expiry
and the uptime you were promised.

**Login and notes** are kept encrypted and are never shown with the rest. Someone with
the right to see them presses **Show**, and each look is written to the audit log.

**Finding one.** The search box looks at everything but the login and notes: name,
provider, circuit, service and account numbers, addresses and monitor ID. Type several words
in any order. You can also narrow by site, provider, up or down, main or backup, and whether
the link is still in use.

### From a spreadsheet

Press **Import** and download the template, or upload a sheet with the same headings.

- Links are matched on **Title**. One that exists is updated, and a blank cell leaves what
  is stored alone.
- If there is a **Company** column, only rows for the company you are working in are taken.
  The others are skipped and counted.
- A **Location** must be spelled as the site is in Reportly.
- If any row is wrong, nothing is saved and every problem is listed.

## Connecting a monitoring tool

There are two ways. A **shared webhook** serves many links. A link's **own webhook** serves
that link alone. Both can be used at once. The tool must be able to reach Reportly's address.

### One webhook for many links

Best for Uptime Kuma, which then needs a single notification. Open **Internet links →
Setup**, press **Add a shared webhook** and name it after the Uptime Kuma server. The secret
is shown once, so copy it then.

In Uptime Kuma:

1. Add one notification of type **Webhook**. Paste the address as the **Post URL** and
   choose **JSON** as the body.
2. Turn on **Additional Headers** and paste the line Reportly shows.
3. Press **Test**. Reportly answers that the webhook works and records nothing.
4. Switch the notification on for each internet monitor.

Each message goes to the link that names this webhook under **Watched by** and whose
**Monitor ID** is the number Uptime Kuma gives the monitor. You need not look that up: a
monitor that no link has appears under its webhook after its first message. Choose its link
and press **Match**. What it last said is recorded at once, so a link that is down then shows
as down.

- **Several Uptime Kuma servers:** add a webhook for each. They can give out the same monitor
  IDs without being confused. The address is the same and the secrets differ.
- Two active links cannot have the same Monitor ID on the same webhook.
- Webhooks belong to a company and cover every site, so somebody limited to some sites
  cannot open them.
- The link's history says which webhook reported each change.
- Once it works, switch the old notifications off in Uptime Kuma and revoke the links' own
  webhooks.

Another tool can use one too, by adding `"monitorId": "12"` to the body shown below.

### A webhook for one link

Open the link, press **Add a webhook** and name the tool. You get an address and a secret.
The secret is shown once, so copy it then.

A link can have up to ten webhooks. Give each tool its own: the address is the same and the
secrets differ, so **New secret** or **Revoke** on one leaves the others working. The
link's history says which tool reported each change.

**Uptime Kuma.** Add a notification of type **Webhook** for each link:

1. Paste the address as the **Post URL** and choose **JSON** as the body.
2. Turn on **Additional Headers** and paste the line Reportly shows for it.
3. Press **Test**. Reportly answers that the webhook works and records nothing.
4. Switch the notification on for that one monitor.

**Power Automate, n8n and anything else that can send a request.** Send a `POST` to the
address with the secret in an `X-Webhook-Secret` header:

```json
{ "status": "down", "time": "2026-12-24T09:30:00Z", "message": "Ping failed" }
```

`status` is `up`, `down`, or `alive`, which only says that the tool is running. `time` and `message` can be left out. The secret never goes
in the address, because addresses are written to logs.

Saying the same thing twice is harmless. A signal that arrives late is put where it
belongs, and the days it touches are worked out again. Signals more than 31 days old are
refused.

If you fill in the link's **Monitor ID**, a message about any other monitor is refused,
which catches a notification attached to the wrong one.

**Without a tool**, press **Record by hand** on the link.

### When a tool goes quiet

An outage is only seen if something reports it. For a tool that calls on a timer, fill in
**Should call every (minutes)**. If nothing is heard for that long, the link shows **Not
heard from** with the tool's name, and people who hold `isp:manage` are told once. The link
itself is not counted as down.

Leave it empty for a tool that only calls when something changes, as Uptime Kuma does. To
cover that too, add a second webhook for a Power Automate or n8n flow that sends `alive`
every few minutes. That shows the flow is running and can reach Reportly.

**An outage nobody reported.** Press **Record by hand**, choose **An outage that is over**
and give both times. It appears under **Outages** for its SR and cause, the uptime of those
days is worked out again, and nobody is alerted.

## Dealing with an outage

Each time a link goes down, an outage appears under **Internet → Outages**. Search by link,
provider, circuit ID or SR number, or open **Filters** for dates, site, cause, length, and
how it was resolved. **Columns** adds the circuit ID, what fixed it and more.

Open one to record its cause, what fixed it, remarks and files. The **Resolved** column says
where it stands:

| Shows           | Means                                                      |
| --------------- | ---------------------------------------------------------- |
| Still down      | The link is not back yet                                   |
| Needs attention | It is back, and nobody has said it is dealt with           |
| Manual          | Somebody pressed **Mark as resolved**; their name is below |
| Auto            | It was short, and resolved by itself                       |

**Reopen** puts a resolved one back to **Needs attention**.

This is separate from the link, which shows **Up** as soon as it is back. An outage longer than
a short one waits for somebody, and its SR stays open until somebody closes it.

### Short outages

Many outages last seconds. Under **Internet links → Setup** say how long a short one is, in
seconds or minutes, and choose either or both:

- **Resolve short outages by themselves.** Once the link is back, a short outage becomes
  **Auto**. Its details are filled in: cause **Short drop**, what fixed it, and SR **Not
  needed**. It still counts in the uptime. One with an SR, a cause, notes or
  files is left for you, and so is one somebody reopened. If a late message shows it lasted
  longer, **Auto** and those details are taken away.
- **Wait before saying a link is down.** Nobody is told until the outage has lasted longer
  than a short one. If the link is back before that, nobody is told at all. An outage
  recorded by hand is always told at once.

Both start switched off. To clear up what is already there, press **Find them** under
**Past short outages**. You see how many there are before anything changes.

## Service requests

Press **Raise SR** on an outage, or under **Internet → Service requests**. Give the number, when
it was raised, who you spoke to and what was said. The number can be left empty and added
later. Tick every outage it is about: one request can cover several outages of the same link.

To add a later outage to a request that is open, open the outage and choose it under **Part of
which SR**. If none is needed, choose **Not needed** there.

On the request's own page, anybody who holds `isp:log` can:

- **Add update**, as often as needed. Each keeps its author and time, and cannot be changed
  or deleted.
- **Close SR**, whoever raised it, and resolve its outages at the same time.
- **Reopen SR** if the fault comes back, saying why.
- correct the number, contact or time. What changed is added to the history.
- attach files.

Closing a request never happens by itself, and a request raised by mistake is closed, not deleted.

## Who is told

People who hold `isp:log` are told when a link goes down and when it comes back. If it
is still down after 30 minutes and nobody has said anything about an SR, they are asked
once. Whoever raised or wrote on a request is told when somebody else updates, closes or
reopens it. People who hold `isp:manage` are told 30 days before a plan expires. Both waits
are on the **Setup** tab of **Internet links**.

## Uptime, graphs and reports

When a day finishes, Reportly stores its uptime, downtime and outages for each link.
Uptime therefore never includes today. Time before a link's first signal is "not
watched" and counts as neither up nor down.

Under **Reports** there are eight:

| Report              | Shows                                                    |
| ------------------- | -------------------------------------------------------- |
| Uptime by link      | Uptime, time down and longest outage, worst first        |
| Day by day          | The stored summary of each day                           |
| Outage log          | Every outage with its cause and SR                       |
| Service requests    | Each SR, how long it took to raise and to be fixed       |
| SR history          | Every update, closing and reopening, and who made it     |
| Provider comparison | Uptime and average time to fix, by provider              |
| SLA by month        | Uptime against what was promised, met or missed          |
| Site availability   | When a site had no working link at all, backups included |

The reports with a row for a link, an outage or a request have a **Columns** list. Tick what
you want: circuit, service and account numbers, addresses, support contacts, and everything
about the SR, its updates included. Narrow them by **Location** or **Link**. Excel and print
show the same columns. Logins and notes are never in a report.

## Who can do what

| Permission     | Allows                                                    |
| -------------- | --------------------------------------------------------- |
| `isp:view`     | See the links, outages and graphs                         |
| `isp:log`      | Record outages and SRs, and be told when a link goes down |
| `isp:manage`   | Add, change and import links, and set the reminders       |
| `isp:webhooks` | Add, change and revoke webhooks, the shared one included  |
| `isp:secrets`  | See logins and notes                                      |

**Internet links viewer**, **editor** and **admin** are ready-made roles. **Internet link
reports viewer** opens the eight reports.
