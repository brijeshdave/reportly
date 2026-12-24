# Memos

A memo is a written reminder or warning from a manager to one of their people, for work
not done, irregularity or conduct. The person acknowledges it and can answer. Memos are
always sent by a person, never automatically.

A superadmin switches them on for a company under **Settings → Features**. They then
appear as **Work → Memos**.

## Writing one

Press **Write a memo** and choose who it is for. You can write to people in your own
reporting line, at any depth. Somebody with `memos:issue-any`, such as HR, can write to
anybody in the company.

Choose what it is about and its level: **reminder**, **warning** or **final warning**.

**From the record** shows the person's overdue tasks, missed routines and activity over
the days you choose. Tick what to attach. It is copied into the memo as it stands on the
day you issue it, so it does not change when a task is done later. A routine shared by
several people counts as missed only when nobody did it.

**Save draft** keeps it to yourself. Read it through, then press **Issue memo**. From then
on its words cannot be changed. If something is wrong, withdraw it and write another.

## Getting one

You are told in Reportly and by email that you have a memo, but not what it says. Open it
and press **I have read this**. That means you have read it, not that you agree.

You can reply at the same time or later. A reply is sent once and cannot be changed.

If you do not acknowledge it within three days, you are reminded once.

## Afterwards

The person who issued it can:

- **close** it once it is acknowledged, with a note if they like
- **withdraw** it at any time, saying why. It stays on record, marked as withdrawn

An issued memo is never deleted. **Print** gives a one-page letter with the reply.

## Who can see a memo

- the person it is to
- the person who issued it
- that person's own managers, all the way up
- anybody with `memos:read-all`

For everybody else it does not exist. The audit log records that a memo was issued or
answered, not what it says. Memos are not in the management pack and do not affect points.

## Who can do what

| Permission        | Allows                                                                  |
| ----------------- | ----------------------------------------------------------------------- |
| `memos:issue`     | Write to people in your own reporting line                              |
| `memos:issue-any` | With the above, write to anybody in the company                         |
| `memos:read-all`  | Read every issued memo in the company                                   |
| `memos:manage`    | Set the types and the reminder; close or withdraw any memo you can read |

Reading and answering your own needs no permission. **Memo issuer** is a ready-made role
for managers, and **Memo admin** for HR. An administrator is not given `memos:read-all`;
a superadmin can grant it.

The groups **Memo issuers** and **Memo administrators** carry those roles. Add people to them.
