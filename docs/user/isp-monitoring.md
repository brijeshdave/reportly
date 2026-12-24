# Internet links

Keep every internet connection in one place, let your monitoring tool say when one goes
down, and record what was done about it.

A superadmin switches it on for a company under **Settings → Features**. It then appears
as **Assets → Internet links**.

## Adding links

Press **Add a link** and give it a name and a provider. Everything else can wait:
the site, speed, circuit and account numbers, addresses, support contacts, plan expiry
and the uptime you were promised.

**Login and notes** are kept encrypted and are never shown with the rest. Someone with
the right to see them presses **Show**, and each look is written to the audit log.

### From a spreadsheet

Press **Import** and download the template, or upload a sheet with the same headings.

- Links are matched on **Title**. One that exists is updated, and a blank cell leaves what
  is stored alone.
- If there is a **Company** column, only rows for the company you are working in are taken.
  The others are skipped and counted.
- A **Location** must be spelled as the site is in Reportly.
- If any row is wrong, nothing is saved and every problem is listed.

## Connecting a monitoring tool

Open the link and press **Create webhook**. You get an address and a secret. The secret
is shown once, so copy it then. **New secret** replaces it, and **Revoke** ends it.

The tool must be able to reach Reportly's address.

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

`status` is `up` or `down`. `time` and `message` can be left out. The secret never goes
in the address, because addresses are written to logs.

Saying the same thing twice is harmless. A signal that arrives late is put where it
belongs, and the days it touches are worked out again. Signals more than 31 days old are
refused.

If you fill in the link's **Monitor ID**, a message about any other monitor is refused,
which catches a notification attached to the wrong one.

**Without a tool**, press **Record by hand** on the link.

## Dealing with an outage

Each time a link goes down, an outage appears on the **Outages** tab. Open it to record:

- the **service request**: raised, with its number and time, or not needed
- the cause, who you spoke to, what they said and what fixed it
- files, such as a screenshot or the provider's email

## Who is told

People who hold `isp:log` are told when a link goes down and when it comes back. If it
is still down after 30 minutes and nobody has said anything about an SR, they are asked
once. People who hold `isp:manage` are told 30 days before a plan expires. Both waits
are on the **Setup** tab.

## Uptime, graphs and reports

When a day finishes, Reportly stores its uptime, downtime and outages for each link.
Uptime therefore never includes today. Time before a link's first signal is "not
watched" and counts as neither up nor down.

Under **Reports** there are seven:

| Report              | Shows                                                    |
| ------------------- | -------------------------------------------------------- |
| Uptime by link      | Uptime, time down and longest outage, worst first        |
| Day by day          | The stored summary of each day                           |
| Outage log          | Every outage with its cause and SR                       |
| Service requests    | How long each took to raise, and to be fixed             |
| Provider comparison | Uptime and average time to fix, by provider              |
| SLA by month        | Uptime against what was promised, met or missed          |
| Site availability   | When a site had no working link at all, backups included |

## Who can do what

| Permission     | Allows                                                    |
| -------------- | --------------------------------------------------------- |
| `isp:view`     | See the links, outages and graphs                         |
| `isp:log`      | Record outages and SRs, and be told when a link goes down |
| `isp:manage`   | Add, change and import links, and set the reminders       |
| `isp:webhooks` | Create and revoke webhooks                                |
| `isp:secrets`  | See logins and notes                                      |

**Internet links viewer**, **editor** and **admin** are ready-made roles. **Internet link
reports viewer** opens the seven reports.
