# Print log

Read each printer's page counter once a day, and Reportly works out the pages printed.

A superadmin switches it on for a company under **Settings → Features**. It then appears
as **Daily logs → Print log**.

## Choosing the printers

On the **Setup** tab, add printers one by one or every device of a type at once. Only
these appear on the sheet. Taking a printer off keeps its readings.

Also choose which **days** readings are expected on. A day left out, such as Sunday, is
never counted as missed.

## Who is told when counters are missing

Set this on the **Setup** tab. Each step happens once a day, and only if printers are still
unread.

1. **Remind people at** an hour you choose. Everybody who may record counters is told about
   the printers at their own sites.
2. **Then tell the site manager**, a number of hours later. Each hears only about their own
   sites.
3. **Then tell the head of department**, some hours after that. You choose which
   department, for example IT.

Set site managers under **Companies → Locations**, with the pencil on a site. One person
can manage several sites. A printer with no site, or a site with no manager, goes to the
print log administrators instead, as does a department with no head.

All three steps must fall on the same day. Give managers and heads the **Print log viewer**
role so they can open the sheet from the message.

## Filling in the sheet

1. Open the **Daily sheet**. It starts on today.
2. Type the number each printer shows. The last counter is beside it, and the pages
   appear as you type.
3. Press **Save**. You can save a few and come back for the rest.

A counter cannot go down. If the number is lower than last time, check it again. If the
printer was replaced or its total was cleared, tick **Counter reset**: pages are counted
afresh from that number. The box appears only for people with `device-meter:reset`. Anybody
else has to ask one of them.

Under each printer you can see who typed the counter and when, and who corrected it.

If one counter is refused, nothing is saved and the message is under the printer it is
about. The other numbers stay as you typed them.

## Finding a printer

Under each name are its model, type, asset ID, site and department. Type in **Search
printers**, or press **Filters** to narrow the list by printer, asset ID, serial, model, type,
site, department, who entered it, and whether it is still to be read. Numbers you have typed
are kept when you change a filter, and **Save** saves those out of sight too.

The model comes from the device's own page, or from [Snipe-IT](device-sync.md).

## Setting a counter

Use **Set counter**, under a printer's name on today's sheet, when Reportly's number is not
the printer's: when you start, or after a wrong reading. Type what the display shows and, if
you like, a reason.

- Any number is accepted, higher or lower, even when today's counter is locked.
- Pages are counted from the new number. The step to it is never counted as pages.
- What it was, what it became, who set it and when are kept. They show under the printer that
  day, on the device's page and in the report **Every entry, who and when**.
- A cartridge in the printer at that moment shows its pages as not known, because it was
  counted from the old number. Set counters before installing cartridges where you can.

Only people with `device-meter:reset`, such as a Print log admin, see the button.

## Missed days

You can fill in a day up to seven days back. If nobody can tell what the counter said,
leave it. The next reading then covers both days and says so, for example "over 3 days".
Those pages are counted on the day of the reading.

## Changing a counter

You can change a counter you typed for one hour after you typed it. The sheet shows until
when. After that it is **Locked**, and only somebody with `print-log:correct`, such as a Print
log admin, can change it. Nobody without it can change a counter somebody else typed.

The time is set on **Setup**, under **A counter can be changed for**: from not at all, to the
rest of that day. Changing a counter does not start the time again.

The same holds when the counter is reached from a cartridge's **Correct the readings**.

## Graphs and reports

The **Graphs** tab shows pages by day, by month, by printer, by site and by department.

Under **Reports** there are nine, all of which can be saved, printed and exported to
Excel:

| Report                       | Shows                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| Every entry, who and when    | Every counter typed anywhere: who, when, where, the pages since the last one, and who corrected it when |
| Daily readings               | One line per printer per day, with its pages                                                            |
| Totals by day                | Printers read, printers missed and pages for each day                                                   |
| Week by week                 | Each week and the change from the one before it                                                         |
| Month by month               | Each month and the change from the one before it                                                        |
| Pages by printer             | Total, daily average, share and missed days                                                             |
| Pages by site and department | Where the printing happens                                                                              |
| Entries by person            | How many each person typed, how many were late, corrected or resets                                     |
| Missed readings              | Every day a printer should have been read and was not                                                   |

## One entry a day

A counter is typed once, wherever that is: on this sheet, at a cartridge change, or on the
device's page. The first one of the day counts for all of them.

- Changing a cartridge in the morning fills in the sheet for that printer.
- If the sheet was filled in first, the cartridge form shows **Read today** with the number
  already in the box. Accept it, or type a higher one if the printer has printed since.
- Correcting the number corrects the sheet and the cartridge's page count together.

A counter a cartridge's page count rests on cannot be removed, only corrected.

## Who can do what

| Permission           | Allows                                            |
| -------------------- | ------------------------------------------------- |
| `print-log:view`     | See the sheet and the graphs                      |
| `print-log:log`      | Fill in the sheet, and be reminded                |
| `print-log:correct`  | Change or remove any reading, on any day          |
| `print-log:manage`   | Choose the printers, the days and the reminder    |
| `device-meter:reset` | Set a counter, or say it was reset, on any screen |

**Print log viewer**, **editor** and **admin** are ready-made roles. **Print log reports
viewer** opens the nine reports.
