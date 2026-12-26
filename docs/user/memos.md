# Memos

A memo is a written reminder or warning from a manager to one of their people, for work
not done, instructions not followed, late tasks, irregularity or conduct. The person acknowledges it and can answer. Memos are
always sent by a person, never automatically.

A superadmin switches them on for a company under **Settings → Features**. They then
appear as **Work → Memos**.

## How it fits together

1. **Note** what happened on the day, while you remember it.
2. Look at **People** to see who may need a word.
3. Write a **memo**, starting from a template and resting on your notes.
4. The person **acknowledges and replies** by the day you set.
5. On the day you chose to **look again**, say whether things improved. If not, write the next one.

## Notes

On **People** or on a person's page, press **Add a note**. Choose one or more people, what
it is about, the day, and what happened. Each person gets a note of their own.

A note can be read by you, the managers above you and anybody with `memos:read-all`. The
person it is about never sees it and is not told, until you use it in a memo. You can change
or delete your note until a memo that uses it is issued.

## People

**People** lists everybody you can write to with their open notes, overdue tasks, tasks
finished late, missed routines and recent memos. Those over your company's limit are marked
**Needs attention** and come first. The figures are a reason to ask, not a finding, and
nothing is sent because of them.

Press a name for that person's page: their notes and memos in order, and how each one ended.

## Writing one

Press **Write a memo** and choose who it is for. You can write to people in your own
reporting line, at any depth. Somebody with `memos:issue-any`, such as HR, can write to
anybody in the company.

**Several people:** choose them all under **To**. Each gets a separate memo with their own
name, record and number, and nobody is told about the others. You read the drafts through on
one page and press **Issue all**. If one cannot be issued, the others still are.

**Start from a template** fills in the subject, the level and the words. Change anything you
like. Words in braces, such as `{name}` or `{overdue_tasks}`, are filled in for each person
when you save.

Choose what it is about and its level: **reminder**, **warning** or **final warning**. A level
is suggested from the person's memos in the last six months; you decide.

**Notes** lists your notes about the person that no memo has used. Tick the ones to include.
The person sees them as you wrote them.

**From the record** shows the person's overdue tasks, tasks finished late, missed routines and activity over
the days you choose. Tick what to attach. It is copied into the memo as it stands on the
day you issue it, so it does not change when a task is done later. A routine shared by
several people counts as missed only when nobody did it.

**Reply by** and **Look again on** are shown on the memo. Clear either one if you do not need it.

**Save draft** keeps it to yourself. Read it through, then press **Issue memo**. From then
on its words cannot be changed. If something is wrong, withdraw it and write another.

## Getting one

You are told in Reportly and by email that you have a memo, but not what it says. Open it
and press **I have read this**. That means you have read it, not that you agree.

You can reply at the same time or later. A reply is sent once and cannot be changed.

If you do not acknowledge it within three days, you are reminded once. If it has a reply day
and you have not replied, you are reminded on that day.

## Afterwards

The person who issued it can:

- **close** it, saying whether things **improved** or **did not improve**, with a note if they
  like. It has to be acknowledged first, unless the day to look again has come
- **write the next memo**, which names the one before it
- **withdraw** it at any time, saying why. It stays on record, marked as withdrawn

They are told once if no reply came by the day after it was due, and once on the day to look
again.

An issued memo is never deleted. **Print** gives a one-page letter with the reply.

## The record

**Record** counts notes and memos over the days you choose, by person, by subject and by
month, with how many were replied to and how many improved. It counts only what you may read.

Under **Reports** there are two, to print or export to Excel. They hold what you may read, never
a memo to yourself, and never what a memo or a note says:

| Report          | Shows                                                                              |
| --------------- | ---------------------------------------------------------------------------------- |
| Memo register   | Each memo: number, day, person, level, subject, who issued it and what came of it  |
| Memos by person | Notes, reminders and warnings per person, with replies and whether things improved |

The register includes withdrawn memos, marked as such. The counts leave them out. **Memo issuer**
and **Memo admin** can open both, and **Memo reports viewer** adds them to another role.

## Templates

**Templates** holds seven ready-made ones: work not done properly, instructions not followed,
tasks delayed or not completed, routine work missed, irregular attendance, conduct, and a
final warning.

With `memos:templates` you can add your own, change a ready-made one for your company, or
switch one off. **Reset** puts a ready-made one back as it came. Memos already written do not
change.

## Who can see a memo

- the person it is to
- the person who issued it
- that person's own managers, all the way up
- anybody with `memos:read-all`

For everybody else it does not exist. The audit log records that a memo was issued or
answered, not what it says. Memos are not in the management pack and do not affect points.

## Who can do what

| Permission        | Allows                                                                         |
| ----------------- | ------------------------------------------------------------------------------ |
| `memos:issue`     | Write to people in your own reporting line                                     |
| `memos:issue-any` | With the above, write to anybody in the company                                |
| `memos:read-all`  | Read every issued memo in the company                                          |
| `memos:templates` | Add, change and switch off templates                                           |
| `memos:manage`    | Set the types, the days and the limit; close or withdraw any memo you can read |

Reading and answering your own needs no permission. **Memo issuer** is a ready-made role
for managers, and **Memo admin** for HR. An administrator is not given `memos:read-all`;
a superadmin can grant it.

The groups **Memo issuers** and **Memo administrators** carry those roles. Add people to them.
