# Storage log

Record how much of each volume on a NAS or server is used once a day. Reportly shows how
fast it is filling, says when it will run out, and warns you before then.

A superadmin switches it on for a company under **Settings → Features**. It then appears
as **Daily logs → Storage log**.

## Adding volumes

The NAS or server must be in **Devices** first. On the **Setup** tab press **Add a
volume**, then give:

- the **device** and the volume's **name**, as the device shows it
- its **size**, in GB or TB. 1 TB is 1,024 GB, as a NAS or Windows counts it
- the percentages to **warn** at and to call **critical**. They start at 80 and 90

When you make a volume bigger, change its size here. Past readings keep the size they
were taken at. Taking a volume off the log keeps its readings, and adding it again under
the same name brings them back.

## Filling in the sheet

Open the **Daily sheet**, type how much is **used** on each volume, and press **Save**.
How full it is appears as you type.

A figure larger than the volume is refused. If one is refused, nothing is saved and the
message is under the volume it is about.

Missed days, and who may change a figure, work as they do in the
[print log](print-log.md#missed-days).

## Warnings

When a volume passes its warning or critical limit, the people who fill in the sheet are
told, in Reportly and by email. They are told once for each limit, not every day.

## Graphs, forecast and reports

The **Graphs** tab lists every volume, fullest first, with its growth and the days left.

The forecast uses the last 30 days of readings and needs at least a week of them. It
assumes the volume goes on filling at the same pace, so treat it as a guide.

Under **Reports** there are five:

| Report                  | Shows                                               |
| ----------------------- | --------------------------------------------------- |
| Every reading           | Each day's figure, and who recorded it              |
| How full each volume is | Used, free and level at the end of the span         |
| Growth by volume        | What it grew by, in all and per day                 |
| Days until full         | The volumes that run out first, and the likely date |
| Missed readings         | Every day a volume should have been recorded        |

## Who can do what

| Permission            | Allows                                            |
| --------------------- | ------------------------------------------------- |
| `storage-log:view`    | See the sheet and the graphs                      |
| `storage-log:log`     | Fill in the sheet, and get reminders and warnings |
| `storage-log:correct` | Change or remove any figure, on any day           |
| `storage-log:manage`  | Add volumes, set limits, days and the reminder    |

**Storage log viewer**, **editor** and **admin** are ready-made roles. **Storage log
reports viewer** opens the five reports.
