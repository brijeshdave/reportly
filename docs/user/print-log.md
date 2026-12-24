# Print log

Read each printer's page counter once a day, and Reportly works out the pages printed.

A superadmin switches it on for a company under **Settings → Features**. It then appears
as **Assets → Print log**.

## Choosing the printers

On the **Setup** tab, add printers one by one or every device of a type at once. Only
these appear on the sheet. Taking a printer off keeps its readings.

Also choose which **days** readings are expected on, and the hour to **remind people**. A
day left out, such as Sunday, is never counted as missed.

## Filling in the sheet

1. Open the **Daily sheet**. It starts on today.
2. Type the number each printer shows. The last counter is beside it, and the pages
   appear as you type.
3. Press **Save**. You can save a few and come back for the rest.

A counter cannot go down. If the number is lower than last time, check it again. If the
printer was replaced or its total was cleared, tick **Counter reset**: pages are counted
afresh from that number.

If one counter is refused, nothing is saved and the message is under the printer it is
about. The other numbers stay as you typed them.

## Missed days

You can fill in a day up to seven days back. If nobody can tell what the counter said,
leave it. The next reading then covers both days and says so, for example "over 3 days".
Those pages are counted on the day of the reading.

You can fix your own reading on the day you took it. After that, somebody who may correct
readings has to change it.

## Graphs and reports

The **Graphs** tab shows pages by day, by month, by printer, by site and by department.

Under **Reports** there are five, all of which can be saved, printed and exported to
Excel:

| Report                       | Shows                                                |
| ---------------------------- | ---------------------------------------------------- |
| Every reading                | Each day's counter and pages, and who read it        |
| Pages by printer             | Total, daily average, share and missed days          |
| Pages by site and department | Where the printing happens                           |
| Month by month               | Each month and the change from the one before it     |
| Missed readings              | Every day a printer should have been read and wasn't |

## With the cartridge module

Both use the same counter. A reading taken at a cartridge change counts here, and a daily
reading is offered when the next cartridge is fitted.

## Who can do what

| Permission          | Allows                                         |
| ------------------- | ---------------------------------------------- |
| `print-log:view`    | See the sheet and the graphs                   |
| `print-log:log`     | Fill in the sheet, and be reminded             |
| `print-log:correct` | Change or remove any reading, on any day       |
| `print-log:manage`  | Choose the printers, the days and the reminder |

**Print log viewer**, **editor** and **admin** are ready-made roles. **Print log reports
viewer** opens the five reports.
