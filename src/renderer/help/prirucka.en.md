## Getting started

Orbita – Administration tool for Zimbra servers is a Windows program for administrators of a Zimbra 8 mail server. All names, addresses and numbers in the pictures are made up.

### Installation

1. Unpack the downloaded archive and run `OrbitaAdmin-Setup`.
2. If Windows warns about an unknown publisher, click **More info** and **Run anyway**. The warning appears because the program is not signed. Continue only if you downloaded the installer from the project page.
3. The program is installed only for your Windows account.

The computer must be on the internal network, where administration port 7071 is reachable.

### Signing in

Enter the server address, the administrator account and the password. The program remembers the address and name, but not the password.

![Sign-in screen](./help/img-en/1-prihlasenie.png)

*Sign-in screen*

### Language

Switch the language on the sign-in screen or with the **SK** button at the bottom left. The program restarts and you sign in again. Records already in the change log stay in the language they were made in.

### First connection and the certificate

If the server has its own certificate, the program shows its fingerprint at the first connection and waits. Until then it sends nothing to the server, not even the password.

1. Run the command shown on the screen on the server.
2. Compare the two fingerprints.
3. If they are the same, tick the confirmation and click **Trust and continue**.

![Verifying the certificate fingerprint](./help/img-en/2-certifikat.png)

*Verifying the certificate at the first connection*

If the certificate changes later, the program stops and warns you. After a planned certificate replacement, verify the new fingerprint in the same way. If you did not change anything, do not continue and find out why.

### Turning on editing

After you sign in, the program is read-only. Allow changes with **Turn on editing** at the top right. Editing turns itself off after 30 minutes, or sooner with **Turn off**.

### How every change works

1. Fill in the form and click **Review change**. Nothing changes on the server yet.
2. The program shows the current values, the values after the change and anything to watch out for.
3. Click **Confirm change**.
4. The program makes the change, verifies it on the server and records it in the change log.

If someone else changed the data in the meantime, the program saves nothing and asks you to open the change again.

![Change review: now and after](./help/img-en/8-kontrola.png)

*Review before confirming a change*

## Overview

The overview opens after you sign in. **Needs attention** lists only real problems, the most serious first. **Show** takes you to the place where the problem is solved.

![Overview with warnings](./help/img-en/3-prehlad.png)

*Overview with warnings*

| Warning | When it appears | What to do |
| --- | --- | --- |
| Service not running | at once | Start it directly on the server |
| Disk full | from 85%; from 95% act at once | Free up space or enlarge the disk |
| Certificate expiring soon | less than 30 days | Replace it on the server |
| Full mailboxes | over 95% of the quota | Raise the quota or ask the user to clean up |
| Deferred messages | from 1 message, from 50 the queue is long | Check the reason in Server and queue |
| Locked accounts | after wrong passwords | Wait or unlock the account |
| Unused accounts | 180 days without sign-in | Consider closing them |

If the program cannot determine something, it says so below the list.

## Accounts

Find an account by name or address. Narrow the list by domain, status and class of service. Click an account to see its details on the right. Buttons for changes appear only after editing is turned on.

![Accounts with the Settings menu open](./help/img-en/50-ponuka-0.png)

*Account list and the Settings menu in the account details*

### What is where in the account details

| Place | What is there |
| --- | --- |
| **Edit** | name, class of service, quota, status |
| **New password** | setting a new password |
| **Settings** | mail and forwarding, calendar, sharing, personal details, features |
| **Mailbox** | opening the mailbox, recovering deleted messages, repairing the mailbox |
| **Account** | renaming, signing out of all devices, closing, deleting |

You cannot change the status, password or address of the account you are signed in with, so that you do not lock yourself out.

### New account

1. Click **New account**.
2. Fill in the address, domain, name and class of service.
3. Enter a password or click **Generate**. Write the password down at once, the program does not record it anywhere.
4. Review and confirm the change.

![New account form](./help/img-en/9-nove-konto.png)

*Creating an account*

### Forwarding and automatic reply

Open **Settings → Mail and forwarding**. Here you set forwarding, the copy in the mailbox, the automatic reply and access over IMAP and POP3. The user cannot see hidden forwarding, so the program asks for a reason.

![Mail and forwarding of an account](./help/img-en/11-posta.png)

*Mail and forwarding*

### Sharing a calendar

Open **Settings → Sharing**, click **Share with…** next to the calendar, enter the address and choose the rights. The program does not send an invitation. The colleague adds the calendar in webmail using **Find Shares**.

### Opening a user's mailbox

Open **Mailbox → Open mailbox** and enter a reason. Webmail opens in a separate window. You can do everything the user can, and messages you open are marked as read. The reason is recorded in the program's change log, and the server records the access as well.

### Recovering deleted messages

Open **Mailbox → Recover deleted messages**, enter a reason, select the messages and click **Recover selected**. They return to the Inbox folder.

![Recovering deleted messages](./help/img-en/35-zmazane.png)

*Selecting messages to recover*

You can recover only messages that were deleted while the account was keeping deleted messages. Turn this on in **Settings → Features** or for a whole class of service.

### When an account is compromised

1. Set a **New password**.
2. Choose **Account → Sign out of all devices**. Signing out alone is not enough, because programs with a saved password sign in again.
3. In **Forwarding**, check that the account does not send mail to an unknown address.
4. In **Server and queue**, check whether many messages from the account are waiting.

### Closing and deleting an account

It is safer just to close the account with **Account → Close account**. The mailbox stays, the user cannot sign in and new mail is returned to the sender.

Only a closed account can be deleted:

1. Choose **Account → Delete account**.
2. Click **Download backup** and wait until it is saved.
3. Enter a reason and type the account address to confirm.
4. Click **Permanently delete account**.

**Deletion cannot be undone.** Messages, calendars, contacts and files disappear.

![Deleting an account](./help/img-en/14-zmazanie.png)

*Deleting an account*

### Bulk change

1. Tick the accounts in the list. A link also selects all filtered ones.
2. Click **Bulk change** and choose the quota, class of service or status.
3. Check what will happen to each account and confirm.

You can change at most 500 accounts at a time. If the program is not sure of a result, it stops. Each account can be undone separately.

![Bulk change before confirmation](./help/img-en/19-hromadna.png)

*Reviewing a bulk change*

### Importing accounts from a CSV file

1. Click **Import from CSV** and save the sample file.
2. Fill in the address, name, class and password columns in Excel. Only the address is required.
3. Save the file as CSV and choose it in the program.
4. See which rows will be skipped and why. Then confirm the import.
5. If the program generated passwords, click **Save passwords**.

**Save the passwords before you close the window.** They cannot be shown afterwards. The password file is not encrypted, so delete it after handing the passwords over.

![Result of a CSV import](./help/img-en/21-import-hotovo.png)

*Import result and saving passwords*

## Lists, rooms and forwarding

### Distribution lists

Click a list to see its members, owners, other addresses and who may write to it. A note next to a member shows that the address no longer exists or is outside the company.

- **Add members:** paste addresses one per line, from Excel, or load them from a file.
- **Restrict:** decide who may write to the list. The server enforces this only when the milter service is on. If it is off, the list details say so.
- **Add owner:** the owner changes members and settings of the list in webmail and can also delete it.
- **Automatic members:** when creating a list, choose a domain, class of service or department. Members then cannot be changed by hand.

If an account is in the list with several of its addresses, the server removes all of them when you remove one. The program lists them, but undo does not add them back.

![Distribution lists](./help/img-en/22-zoznamy.png)

*A distribution list and its members*

### Rooms and resources

Use **New resource** to create a room or equipment, for example a car. For bookings there are three options:

- **Accept if free, otherwise decline:** suitable for most rooms.
- **Always accept:** bookings may overlap.
- **A person decides:** also fill in the address that gets a copy of the invitation. Otherwise no one finds out about it.

If you no longer use a room, close it instead of deleting it. Deleting also removes its calendar with bookings.

![Editing a meeting room](./help/img-en/25-zdroj-upravit.png)

*Room settings*

### Forwarding

One place shows all forwarding on the server, including hidden forwarding and forwarding that users set with a filter. Regularly check forwarding that leads outside the company. An unknown external address may mean a compromised account.

![Forwarding on the server](./help/img-en/15-presmerovania.png)

*Forwarding overview*

## Server, queue and mail log

### Server status

**Server and queue** shows the services, disk usage, certificate validity, the number of messages in the last 24 hours and load graphs. Message data and graphs come from the logger service, so they may be delayed.

![Server status and mail queue](./help/img-en/5-server.png)

*Server and queue*

### Mail queue

All zeros are fine: nothing is waiting for delivery. A regular message passes through the queue in a fraction of a second.

| Queue | What is in it |
| --- | --- |
| Deferred | messages that could not be delivered; the server will try again |
| Incoming | messages the server has just received |
| Active | messages being delivered now |
| On hold | messages waiting for an administrator's decision |
| Corrupt | messages the server cannot read |

You can hold, requeue or delete selected messages, and release held ones. **Deliver all now** tries to send all deferred messages again. A deleted message is not delivered and the sender is not told.

### Mail log

The log answers whether a message arrived or left and what happened to it. It does not contain message content. It does show who writes to whom, so every load and export is recorded in the change log.

**From a file:** click **Open from file** and choose `zimbra.log`, which you downloaded from `/var/log` on the server. Older compressed files and several files at once can be opened too.

**Directly from the server** it has to be set up once:

1. Click **Set up reading from server**.
2. Check the address and SSH port and click **Prepare commands**.
3. Copy the commands and run them on the server as root. They create a user who may only read this log.
4. Click **Test connection**.
5. Compare the fingerprint with the lines printed by the commands on the server and confirm it.

Then just choose a period and click **Load from server**.

![Preparing to read over SSH](./help/img-en/38-ssh.png)

*Setting up reading from the server*

### Searching the log

Narrow the log by sender, recipient, time, direction and result. **Save as CSV** saves the rows currently filtered.

![Mail log with filters](./help/img-en/36-zaznam.png)

*Mail log*

| Result | What it means |
| --- | --- |
| Delivered | the target server accepted the message |
| Deferred | delivery failed, the server will try again |
| Returned | the target server refused it, the sender gets a notice |
| Blocked by filter | stopped by antispam or antivirus |
| Rejected | the server did not accept it |
| In queue | the log has no result yet |

Click a row to see the target server's reply and the full path of the message.

![Message details in the log](./help/img-en/37-zaznam-detail.png)

*Message details*

## Server settings

Changes here affect many people at once. Make them one at a time, outside peak hours, and read the warnings before confirming.

| Tab | What you set there |
| --- | --- |
| **Domains** | status, default class, number of accounts, webmail address, space |
| **Classes of service** | quotas, password rules, deleting old mail, features |
| **Whole server** | message size, blocked attachments, antispam |
| **Zimlets** | turning webmail add-ons on and off |
| **Certificates** | validity only, no changes |

![Domain settings](./help/img-en/41-domeny.png)

*Domains*

- **An account's own value takes precedence over the class.** If an account has its own quota, changing the class does not affect it.
- **Only an empty domain and a class no one uses can be deleted.**
- **A change to the whole server needs a reason.** It usually takes effect within a few minutes and the affected services may restart.

### Deleting old mail

In a class of service you set after how many days the server deletes messages in the trash and junk folders by itself.

**Be careful with All messages.** The server starts permanently deleting all older messages in every folder of every account with this class. Undoing the setting does not restore deleted messages.

![Warning when deleting old messages](./help/img-en/43-trieda-kontrola.png)

*Warning when deleting all old messages*

### Antispam

A lower number is stricter. **Mark as spam** moves a message to the Junk folder; **Discard** stops it completely and the recipient does not find out. Lower the discard threshold with care.

## Change log

The change log shows what was changed with the program, the previous value, when it happened and the result. It is stored only on this computer and contains no passwords. Changes made elsewhere, for example in the original Zimbra console, are not in it. The server keeps its own record in `/opt/zimbra/log/audit.log`.

![Change log](./help/img-en/10-dennik.png)

*Change log*

- **Undo** prepares the opposite change, which you still confirm.
- **Save as CSV** saves the log to a file for Excel.

A new password, creating and deleting, unlocking an account and signing out of devices cannot be undone. When a list is deleted, its members stay in the log, so it can be created again.

If the result of a change is **Uncertain**, the program did not get confirmation from the server. Do not repeat the change; check the actual state first.

## Diagnostics and troubleshooting

When something does not work, open **Diagnostics**, click **Copy** and send the text to whoever maintains the program. It contains no addresses, names or passwords. Do not send `zimbra.log` to anyone, because that file does contain them.

![Diagnostics and program version](./help/img-en/6-diagnostika.png)

*Diagnostics and program version*

### Help

Open this guide in the program with **Help** at the bottom left or with the F1 key. It opens in its own window, where you can search and print it.

### New version

Once a day the program checks GitHub for a new version. It sends nothing about Zimbra. In Diagnostics you can turn the check off or run it now.

1. When you see the notice about a new version at the bottom left, click **Update**.
2. Click **Download and install**. You can cancel the download.
3. The program verifies the file, closes, installs the new version and starts again.
4. Sign in once more.

Settings and the change log are kept. The installation does not start while a change is being made on the server. If the update fails, the program says so on the sign-in screen and you can download the new version from the release page.

### Common problems

| What happens | What to do |
| --- | --- |
| The program does not connect | Check that you are on the internal network and that port 7071 is reachable |
| The certificate is different from last time | If you did not change it, do not continue and find out why |
| The buttons for changes are missing | Turn on editing; it turns itself off after 30 minutes |
| The data was changed elsewhere in the meantime | Open the change again, nothing was saved |
| Graphs or disks are missing | Check that the logger service is running on the server |
| Message counts in a mailbox are wrong | **Mailbox → Repair mailbox → Recount messages** |
| Search does not find messages | **Mailbox → Repair mailbox → Build new index**, preferably outside working hours |
| Reading the mail log fails | Open **Connection**, run the commands on the server again and test the connection |

### What is done directly on the server

Restarting services, updating Zimbra, replacing the certificate, creating the DKIM key and installing zimlets.
