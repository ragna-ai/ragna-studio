# Create an agent

An agent is an AI assistant with its own instructions, model, knowledge, memory and tools. Users chat with it, and workflows can run it too. Agents belong to a workspace, so every user with access to that workspace sees them.

## Create an agent

1. Open **AI agents** from the sidebar.
2. Choose **Create AI agent**.
3. Fill in the sections below. Only the name and the model are required.
4. Choose **Save** in the top right corner.

The page header shows the agent's name and description, with **Cancel** and **Save** on the right. The agent has five sections: **Persona**, **Model**, **Tools**, **Context** and **Memory**.

Some sections need a saved agent first. **Context** documents and **Memory** show "Save the agent first" until the agent is saved once. Open the agent again afterwards to use them.

To change an agent later, open its row actions in the list and choose **Edit**. **Delete** is in the same menu. The list also has a **Chat** button per agent. Type in **Search agents** to find agents by name or description. Every word must match.

## Persona

- **Icon:** the agent's mark, shown in the agent picker, the chat, the lists and the dashboard. The field is at the top of **Persona**, on the create page and on saved agents.
- **Name:** at least 4 characters.
- **Description:** shown in the agent picker and on the dashboard.
- **Instructions:** tells the agent who it is, how it should answer and which rules to follow. New agents start with "You are a helpful assistant."

Put behavior and rules here. Put background facts in [Knowledge](/agents/knowledge).

The instructions field is a formatted editor by default. Headings, lists, quotes, code and tables are available through the `/` menu and the selection toolbar. The field stores the text as markdown.

The text reaches the model exactly as written. Tags such as `<rules>`, placeholders such as `{{user_name}}` and symbols such as `*` or `_` are not changed or escaped. One effect: markdown that is typed as plain text, such as `*word*`, shows as italics when the agent is opened again.

Switch the tabs above the field from **Markdown** to **Raw text** to see and edit the stored text directly. Switch back to **Markdown** for the formatted view. RAGNA Studio remembers the choice for every prompt field.

For more room, press **Expand** in the bottom right corner of the field. It opens the field in a wide side panel. Edits there go straight into the field. Press **Save** on the page to keep them. Close the panel with Esc, the close button or a click outside it.

The instructions are limited to 30,000 characters. A counter in the bottom right corner of the field shows the length, for example **12 / 30,000**. It turns red above the limit, and the agent cannot be saved until the text is shorter. Nothing is cut off while typing or pasting. Agents saved with longer instructions before the limit existed keep working in chat. Saving them in the editor needs the text to be shortened first.

### Icon

The mark is an icon on a colour, or an uploaded image. A new agent starts with a robot icon on a random colour. Agents created before the mark existed show a colour picked from their id.

1. Open the agent, or start a new one, and choose **Change** next to the mark.
2. On the **Icon** tab, pick one of 8 colours and one of 28 icons. Hover an icon to see its name.
3. Or open the **Image** tab and drop an image, or click to browse. PNG and JPG are accepted, up to 2 MB.
4. Choose **Save** on the page.

The choice is part of the page, like the other fields. Leaving without **Save** keeps the old mark. An image replaces the icon. Picking a colour or an icon afterwards removes the image. **Remove image** brings back the icon.

Images are cropped to a square from the centre and scaled to 80 × 80 pixels, and stored as a lossless WebP. For a good result, upload a square image. A short moment after the upload, RAGNA Studio replaces the original with the small version. Removing the image, or deleting the agent, deletes the stored file.

## Model

Pick the model the agent uses. The selector lists text models only.

Below it, a closed **Advanced** section holds **Reasoning**, **Temperature** and **Max output tokens**. It opens by itself when one of its fields has an error.

| Setting               | What it does                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reasoning**         | Lets the model think before it answers: **Default**, **Off**, **Low**, **Medium** or **High**.                                                                      |
| **Temperature**       | Controls how varied the answers are. The slider runs from 0 to 1. At 0 it shows **Disabled**: RAGNA Studio sends no temperature and the model uses its own default. |
| **Max output tokens** | Caps the length of one answer. Leave it empty to use the model's default. The maximum is 64,000.                                                                    |

Reasoning only has an effect on models that support it. Other models ignore it. **Default** leaves the choice to the model. **Off** switches reasoning off explicitly, which matters for models that reason by default.

## Lock and approve

Locking freezes the agent's configuration as a numbered version. Approving that version lets the agent work without a user watching.

| Action                                  | What it does                                                                                   | Who can do it                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Lock**                                | Freezes the current configuration as the next version.                                         | Workspace editors and above.                                 |
| **Approve for unattended runs**         | Locks the agent if needed and approves the locked version. The approver is responsible for it. | Workspace managers and above.                                |
| **Revoke approval for unattended runs** | Removes the approval and keeps the lock. The agent's active task runs stop.                    | The approver, or a user of the same rank or above.           |
| **Unlock**                              | Opens the configuration for edits again.                                                       | The user who locked it, or a user of the same rank or above. |

An approved version can only be unlocked by a user who may also revoke the approval. The lock actions are in the lock menu in the top bar, behind the lock icon. Hovering the icon shows the lock state. **Versions** is in the **⋯** menu next to it. The lock menu items only show when the signed-in user may use them.

While an agent is locked, a banner names who locked it. An approved agent is always locked too, so approving also locks it. RAGNA Studio then shows it as approved, not as locked: the banner names who approved it. The mark, the banner and the lock menu button show a cloud with a sparkle instead of a lock. The model, instructions, context, tools, default dataset, settings and knowledge files are read-only. Nothing can be changed while the agent is locked, not even the name, description, mark or memory. The agent still adds to its own memory. Chatting works as usual. A locked agent can't be deleted: unlock it first.

An agent can only be locked when all its knowledge files are ready. A file that is still processing, or failed, blocks the lock.

Before approving, a dialog lists the tools the agent can use, with the access level of tools that have one. Knowledge files and data the agent reads can change without a new approval. The approver is responsible for the agent's actions in unattended runs.

Before unlocking, a dialog shows how many workflows use the agent and how many open tasks are assigned to it. For an agent approved for unattended runs, the dialog warns that unlocking also revokes the approval. Before revoking an approval, a dialog says that the agent's active task runs stop. Work the agent already did stays.

Locking again after an unlock creates a new version that is not approved. Approving again after a revoke creates a new version with the same configuration. **Versions** opens the full history, newest first: who locked, approved, revoked and unlocked each version, and when.

## Next steps

- Add background material in [Knowledge](/agents/knowledge).
- Let the agent remember things in [Memory](/agents/memory).
- Give it abilities in [Tools](/agents/tools).
- Start talking in [Chat](/agents/chat).
