# Email

RAGNA Studio has a built-in email client for connected mailboxes. Gmail and Outlook are supported. Users read, search, reply and organize mail. RAGNA sorts new mail into categories. An agent chosen by the user can write reply drafts. RAGNA never sends anything without the user's review.

Each user connects one mailbox. No other user in the workspace can see it.

On a self-hosted instance the mail connection needs Google or Microsoft OAuth and an `APP_KEY`.
See [Optional providers](/self-hosting/optional-providers).

## Mail lives in the private workspace

The mailbox, its drafts and attachments belong to the user's private workspace. The **Mail** page only works while that workspace is active. In any other workspace, the page shows **Mail lives in your private workspace** with a **Switch to your private workspace** button. RAGNA does not switch automatically.

Draft agents and attachments from the media library also come from the private workspace only. To use an agent or a file from a shared workspace, copy it to the private workspace first. See [Workspaces](/workspaces).

## Connect a mailbox

1. Open **Mail**.
2. Choose **Connect Gmail** or **Connect Outlook**.
3. Sign in at Google or Microsoft and grant the mail access. The account email must equal the sign-in email.
4. The browser returns to RAGNA Studio. It shows **Syncing your mailbox…** while it imports the most recent 50 inbox threads.

The mailbox uses a [connection](/integrations/connections) of its own. Signing in with Google or Microsoft asks for no mail permission.

An instance upgraded from a release where the mailbox used the sign-in account asks to connect the mailbox again. The old mailbox and its synced mail are removed during the upgrade.

Older mail is not imported up front. When an older thread is opened, RAGNA loads it from the mail provider.

## Disconnect a mailbox

Open **Settings** from the user menu, choose **General** under **Email** and choose **Disconnect mailbox**. Disconnecting:

- removes the synced mail, categories and drafts.
- revokes and deletes the connection of the mailbox.
- keeps the user signed in.

The same happens when an organization member is removed from the organization or leaves it.

### Access at Google and Microsoft

- **Gmail:** disconnecting also asks Google to revoke RAGNA Studio's access. Google then invalidates all tokens it issued to RAGNA Studio for the account.
- **Outlook:** Microsoft offers apps no way to revoke access, so only the stored tokens are deleted. To remove the access by hand:
  - Work or school account: open [My Apps](https://myapps.microsoft.com), choose RAGNA Studio, then **Manage your application** and **Revoke permissions**. If it isn't listed, ask the Microsoft administrator to remove it in Entra under **Enterprise applications**.
  - Personal account (outlook.com, hotmail): open [account.live.com/consent/Manage](https://account.live.com/consent/Manage) and remove RAGNA Studio.

RAGNA Studio appears at Google and Microsoft under the name the operator registered it with.

## Keep the connection alive

RAGNA checks the mailbox for changes every 5 minutes by default. Use **Sync now** (the refresh button at the bottom of the sidebar) to check right away. The sidebar shows the status: **Syncing...**, **Synced** with a time, or **Sync error**.

Sometimes the mail provider revokes access, for example after a password change. The status then reads **Reconnect needed**, and RAGNA shows a toast that the mailbox access expired. The connection shows **Needs reconnect** under [Connections](/integrations/connections). To fix it:

1. Open **Settings** from the user menu and choose **General** under **Email**.
2. Choose **Reconnect Gmail** or **Reconnect Outlook**.
3. Grant access again.

Syncing resumes. Categories and settings stay. If connecting fails on a self-hosted instance, see [Troubleshooting](/self-hosting/troubleshooting).

## Read and organize mail

The sidebar lists these folders: **Inbox**, **Starred**, **Sent**, **Archive**, **Trash** and **Drafts**. Below them are the user's **Categories** and the provider's **Labels**. Labels are read-only. They can be used as filters, but not edited.

Select a thread to read it. In the thread, a user can:

- **Star** it, toggle read or unread, **Archive** it, or **Move to trash**. In Trash, the same button reads **Restore from trash**.
- Download attachments with **Download**.

Changes made here are also made in the Gmail or Outlook mailbox.

### Search and filter

Type in **Search mail**. The search uses the provider's own syntax. For Gmail, try `from:name`, `is:unread` or `has:attachment`. For Outlook, try `from:name` or `hasattachments:true`. Click the help icon next to the field for a reminder.

Above the list, filters cover **Unread**, **Starred** and **Date range**.

### Move many threads to trash

Tick the checkbox on threads, or use **Select all** for every loaded thread. Then choose **Move to trash** and confirm. Up to 50 threads can be selected at once. They can be restored later from **Trash**.

## Write mail

Choose **Compose** for a new message. On a message, choose **Reply**, **Reply all** or **Forward**.

- Fields: **To**, **Subject**, and **Add Cc/Bcc** for **Cc** and **Bcc**.
- The editor supports rich text. Reply and forward include the quoted history below the new text.
- Attach files with **Attach files** or **Attach from library**. Attachments may total 25 MB at most.
- Choose **Send** when the message is ready.

A thread holds one unsent draft at a time. If a user starts a different kind of draft (for example a forward while a reply is open), RAGNA asks whether to discard the current one.

Drafts appear in the **Drafts** folder. The badge shows how many need attention. RAGNA saves them while the user types. Drafts live in RAGNA only. They do not appear in the Drafts folder of Gmail or Outlook.

## Categories

RAGNA sorts new incoming mail into categories with a small AI model. New accounts start with five categories: **To Respond**, **FYI**, **Newsletters**, **Marketing** and **Notifications**. Click a category in the sidebar to see its mail.

Only recent mail is classified. By default that means mail less than one day old, so a first sync does not label the whole inbox.

To manage categories, open **Settings** from the user menu and choose **Categories** under **Email**.

1. Give the category a name and a color.
2. Write a description of what belongs in it. The AI reads this text as written, so be specific.
3. Switch **Auto-draft** on if replies in this category should get a draft (see below).

Deleting a category keeps the history of messages in it, just without a category.

## Draft replies with an agent

An agent can write a reply. The result is a draft that the user reviews, edits and sends.

The agent drafts with its instructions, context and memory. It does not use its tools while drafting, because incoming mail can contain instructions from any sender. To look something up for a reply, ask the agent in a chat.

### Draft on demand

Open a thread, choose **Draft with AI**, pick an agent under **Choose an agent** and choose **Generate draft**. The agent is preselected from the draft agent set in the **Email** settings. While it works, the thread shows **Drafting a reply...**.

### Draft automatically

RAGNA drafts a reply on its own in two cases:

- The message falls into a category with **Auto-draft** on.
- The sender is on the auto-draft list. Open **Settings** from the user menu, choose **Senders** under **Email** and add the address. Mail from these senders gets a draft regardless of its category.

### Choose the draft agent

In **Settings**, under **Email** and **General**, set **Default draft agent**. It is used for automatic drafts and preselected for **Draft with AI**. The list shows agents of the private workspace. Automatic drafts need this agent. If none is picked, no draft is written, and the settings show "Pick an agent to enable auto-drafts". See [Agents](/agents) to create one.
