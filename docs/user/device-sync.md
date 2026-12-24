# Snipe-IT sync

If your devices are already kept in Snipe-IT, Reportly can fill its own register from
there. It works one way: **nothing is ever written back to Snipe-IT.**

A superadmin switches it on for a company under **Settings → Features**. It then
appears as **Assets → Snipe-IT sync**. Anybody using it needs access to every site,
because a sync covers all of them.

## Setting it up

On the **Setup** tab:

1. **Connection.** Type Snipe-IT's address and paste an API token. In Snipe-IT, that is
   your name → _Manage API Keys_ → _Create New Token_. An account that can only view
   assets is enough. Save, and the page says whether it connected.
2. **Which assets.** Everything chosen comes into the company you are working in. If
   Snipe-IT holds several companies, pick the right one here, or every company's
   assets will arrive in this one.
3. **Fields.** Choose which Snipe-IT field fills each of yours. Custom fields are in
   the list too. For each, decide whether **Snipe-IT wins** or it should **only fill if
   empty**.

Sites and departments are only ever matched to ones Reportly already has. Types can be
created: choose a department under **Create missing types in**, and a Snipe-IT category
with no matching type becomes a new one there. A new type keeps the cartridges its
printers already took.

## Choosing categories

The **Categories** tab lists every asset category in Snipe-IT with how many assets it holds.
Choose one of three for each:

- **Sync** adds, updates and retires devices.
- **Only update** keeps known devices up to date and does nothing else.
- **Leave out** does not touch them.

To set many at once, type part of a name, such as "printer", then use **Set these to**. Press
**Save categories** at the bottom. If you leave any out, a category added to Snipe-IT later is
left out too until you choose it.

## Keeping printers safe

Printers carry cartridges and counters, so a sync treats them with more care.

- **Leave out** a category and every device in it stays exactly as it is.
- **Only update** suits printers. The sync can change a device's name, asset ID, serial, site
  and department. It never adds or removes one, changes its type, or makes it inactive.
- **A device with cartridges, counters or a place on the print log** is always treated this
  way, whether or not its category is chosen.

The preview marks these **Update only**, and the list can be filtered to show just them.
Check it before the first sync.

## Matching names

The **Matching** tab lists every site, department and type name the last preview met,
and what each one means here. Where the names differ, such as "RS-Kosamba" and
"Kosamba", choose the right one and press **Save matches**. It is remembered. A preview
made before the change can no longer be applied, so preview again.

## Starting again from Snipe-IT

Tick **Remove devices that are not in Snipe-IT** before previewing. The preview lists
every device that would go. A device with journal entries, downtime or tags is kept and
marked inactive, so its history stays. Printers with cartridges or counters, and devices
outside the categories chosen, are left alone. The daily run never removes
anything. **Undo this sync** brings removed devices back.

## Running one

1. **Preview a sync.** This compares the two and changes nothing.
2. Read the list. **Needs attention** shows only what could not be matched.
3. If a name has no match, choose what it means on the **Matching** tab and preview
   again.
4. **Apply.** Exactly what the preview listed is done. A device somebody edited in the
   meantime is left alone, and the page says so.

**Undo this sync** puts the latest one back. Anything edited or used since is kept.

## Every day by itself

After one sync has been applied by hand, choose an hour under **Every day at**. If it
fails, or new names appear that do not match, whoever may run a sync is notified. If an
unusual number of devices has vanished from Snipe-IT it stops and asks somebody to
look, because a renamed company looks exactly the same as everything being deleted.

## Good to know

- Devices are matched by **asset ID**. One whose asset ID differs is matched when its
  serial number and name are both the same, never by serial number alone.
- A blank in Snipe-IT never erases what Reportly has.
- A device missing from Snipe-IT is listed, or marked inactive if you choose that. It
  is only removed when you ask for that in a preview.
- To stop people also adding devices by hand, switch off **Manual device entry** under
  Settings → Features.

## Who can do what

| Permission           | Allows                                    |
| -------------------- | ----------------------------------------- |
| `device-sync:view`   | See the runs                              |
| `device-sync:run`    | Preview, apply and undo                   |
| `device-sync:manage` | The connection, mapping and matched names |

**Device sync viewer**, **editor** and **admin** are ready-made roles, one for each.
