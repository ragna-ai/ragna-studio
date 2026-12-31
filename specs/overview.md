---
type: reference
---

# Product overview

What ragna-studio actually does, grouped by product area, for fast
context-loading at the start of a session. Each entry is what the feature
does, not how it was built, with a link to its PRD for the how/why/schema.
For build status across all docs (proposed/in-progress/implemented/etc),
see [INDEX.md](./INDEX.md) instead, that's the generated, exhaustive list.

Keep this doc in sync by hand: when a PRD's `status` flips to `implemented`,
add or update its entry here.

## Core platform

### Workspaces

Every resource (chats, documents, datasets, tasks, media, agents) belongs
to exactly one workspace. The workspace is the container and the
permission boundary, there's no separate "board" or "project" entity
layered on top.

Every workspace has a visibility. A personal workspace belongs to one user
and nobody else opens it. An organization workspace is open to every org
member. A restricted workspace is open to its workspace members, plus org
owners and org admins. Workspace members are managers or editors. Managers
rename and delete the workspace and run its members.
→ [specs/api-standards/prd.md](./api-standards/prd.md), [specs/organizations/v3-prd.md](./organizations/v3-prd.md)

### Organizations

Every user gets a personal organization at sign-up. Organizations own
workspaces and credit accounts. Members reach all workspaces of their
organization. The owner and admins invite members by email, manage roles and
remove members in the org settings. The owner can delete the organization,
which is restorable for 30 days.
→ [specs/organizations/prd.md](./organizations/prd.md), [v2](./organizations/v2-prd.md)

### Navigation and settings

The app sidebar expands to labelled groups (Work, AI, Create) or collapses
to icons. The user menu holds the workspace switcher, the credit balance,
Settings, Help and sign out. All settings live in one settings area with its
own nav: account, organization, email and integrations, one address per
section.
→ [specs/settings/246-settings-area/prd.md](./settings/246-settings-area/prd.md)

Every page sits in an inset panel with a top bar: the sidebar toggle and one
breadcrumb that pages declare (section name by default). The sidebar opens
with the workspace row and ends with notifications and the user row. The
dashboard leads with what is due today: a summary line, then Tasks,
Workflows, Agents and Today cards on the home overview data.
→ [specs/home/312-studio-shell/prd.md](./home/312-studio-shell/prd.md)

### Auth

better-auth with a Drizzle adapter, Google OAuth, and an admin plugin.
Sign-in accounts are for sign-in only: one per provider, with the login
email, and no feature scopes. Feature tokens live in integration
connections (see Integrations).

Passkeys are an extra sign-in for existing users: added in the
Sign-in settings, bound to the app host, and subject to bans and the email
allowlist like OAuth.
→ [specs/auth/399-passkeys/prd.md](./auth/399-passkeys/prd.md)

### Language and transactional emails

A user's language (`en` or `de`) is stored on the account. A new account starts
in the language of the login page, then the browser's, then German. Settings >
Language changes it, and the app follows it on every device. Welcome,
invitation and passkey added emails are sent in the recipient's language. An
invitation uses the inviter's language. All emails render through one shared
layout in `@repo/mail`, styled in brand v2. The layout loads no images or web
fonts, and its footer names the recipient's address and why the email was sent.
→ [specs/email/413-email-language/prd.md](./email/413-email-language/prd.md),
[brand v2 design](./email/414-email-design/prd.md)

### Credits

Usage-based credit ledger for metered AI operations (chat, imagegen,
videogen). Implemented but inert in practice: waiting on pricing data to
be seeded and the `CREDITS_ENABLED` flag.
→ [specs/credits/prd.md](./credits/prd.md)

### API errors

Every API error is an RFC 9457 `application/problem+json` body with a
stable problem `type` (`about:blank` or `https://docs.ragna.io/errors/<slug>`).
The web maps each type to its own translation and never shows server text,
so error messages appear in the user's UI language. WebSocket and chat
stream errors use the same types. The old `code` and `error` fields stay
for one release (#297).
→ [specs/standards/api-errors/prd.md](./standards/api-errors/prd.md)

### Data prefetching

Every list row is one link. Resting the mouse on a row, or focusing it with
the keyboard, loads the record's detail query after 100 ms, so its page
opens with content. No prefetch on touch, under data saving, or while a save
of the record is in flight. Saves cancel running detail reads before they
write the cache.
→ [specs/standards/data-prefetching/prd.md](./standards/data-prefetching/prd.md)

## Chat & agents

### Chat

Core conversational interface with AI agents. Predates the PRD process,
so there's no single spec doc; the closest reference is the message
persistence design.
→ [specs/chat/chat-message-persistence.md](./chat/chat-message-persistence.md)

The chat follows the new shell design: its own top bar (History toggle, chat
title, search or the chat's agent), a 768 column for messages and composer,
one composer toolbar with an add menu, the agent's tools as icons with a
read-only tools panel, copy and branch as buttons, a one-line tool summary and
the approval card. History stays in the side panel.
→ [specs/chat/315-chat-redesign/prd.md](./chat/315-chat-redesign/prd.md)

A new chat moves to its own address (`/chat/<id>`) when it is created, without
interrupting the reply. The generated title shows in the top bar, tab and chat
list as soon as it is saved, and never replaces a title the user set.
→ [specs/chat/544-new-chat-url/prd.md](./chat/544-new-chat-url/prd.md)

A reply survives a dropped connection. Every chat run's frames are numbered
and kept in the API for 2 minutes after it ends, so a reconnect, a reload or a
second tab resumes where it stopped. When a run can't be recovered, the chat
shows its saved messages and offers a retry.
→ [specs/chat/581-stream-resume/prd.md](./chat/581-stream-resume/prd.md)

A stopped reply stays in the chat, marked "Stopped", without tool calls that had no result yet.
It is charged for what it used: finished steps with measured usage, the step cut off by the stop
with a tokenizer estimate recorded as `usage_source = 'estimated'`.
→ [specs/chat/582-stopped-reply/prd.md](./chat/582-stopped-reply/prd.md)

### Chat search

Live, debounced search across a workspace's chats by title and message
content. Substring and case-insensitive. Results show Google-style snippets
per chat.
→ [specs/chat/search-prd.md](./chat/search-prd.md)

### Chat branching

Split a conversation into a new chat at any message, preserving history
up to that point. Reachable via a hover-revealed menu on each message.
→ [specs/chat/branching.md](./chat/branching.md)

### Agent lock and approval

Users who can edit an agent lock its configuration as an immutable,
numbered version. Workspace managers and up approve a locked version for
unattended runs and take responsibility for it. Revoke keeps the lock,
unlock reopens the editor, and every step stays in the version history.
Task runs (#455) only start on an approved version.
→ [specs/agent/462-agent-lock/prd.md](./agent/462-agent-lock/prd.md)

### Agent selection

Every chat, email auto-draft and workflow node runs on an agent the user
picked; there is no default agent. A workspace without agents shows a
prompt in the chat with quick create from a template.
→ [specs/agent/remove-default-agent-prd.md](./agent/remove-default-agent-prd.md)

### Agent context & memory

Agents can be given free-text context and documents. Each agent's documents
live in its own knowledge base behind a replaceable knowledge engine. Up to
30,000 characters the full text goes into the chat. Above that the agent
searches with Search Knowledge (vector plus full-text, so exact terms like
clause numbers are found) and reads around a hit with Read Knowledge.
Passages carry their file and heading path for citations. Task runs search
only the approved version's files. Operators pick the embedding profile by
config; changing it re-indexes once on worker start while search keeps
working. Separately, agents have persistent memory and configurable default
settings.
→ [specs/agent/517-knowledge-bases/prd.md](./agent/517-knowledge-bases/prd.md),
[specs/agent/agent-context.md](./agent/agent-context.md),
[agent-context-documents.md](./agent/agent-context-documents.md),
[agent-memory.md](./agent/agent-memory.md),
[agent-default-and-settings.md](./agent/agent-default-and-settings.md)

### OAI-Compatible servers

Chat and agents can run on a model server that speaks the OpenAI API, such as
Ollama, LM Studio, vLLM or llama.cpp. The operator sets the server's URL and adds each
model as a row in `ai_models` with the model provider `local-llm`.
→ [specs/agent/700-local-llm-provider/prd.md](./agent/700-local-llm-provider/prd.md)

A model provider without its required settings never receives a request.
Startup logs which of chat titles, email sorting and document search are off.
→ [specs/agent/706-unconfigured-providers/prd.md](./agent/706-unconfigured-providers/prd.md)

### Agent tools

An agent's editor switches agent tools on per agent: built-in tools and
integration tools such as Google Drive. Each switched-on tool is a grant.
Integration tools carry an access level (`read` or `write`) that limits
which AI SDK tools the model gets. The chat input shows every granted tool.
Every AI SDK tool is a tool definition shared by chat, workflows and MCP, and
runs through one runner that logs failures and keeps internal error text out
of the model and the client. Each tool declares the shape of its output: the
runner fails a call whose output doesn't match, and MCP clients see the shape
in `tools/list`.
→ [specs/agent/301-tool-grants/design.md](./agent/301-tool-grants/design.md),
[specs/agent/305-tool-runner/design.md](./agent/305-tool-runner/design.md),
[specs/agent/440-tool-output-schemas/prd.md](./agent/440-tool-output-schemas/prd.md)

### Agent mark

An agent's mark is one of 28 icons on one of 8 tones, or an uploaded image
(PNG or JPEG, up to 2 MB). The worker scales the image to 80 × 80 (lossless WebP). The mark
is edited in the Persona section of the agent settings and shown wherever the
agent's name is.
→ [specs/agent/361-agent-mark/prd.md](./agent/361-agent-mark/prd.md)

### Live team chat

Realtime, WebSocket-based chat between human team members (distinct from
the AI chat above). Phase 1 (direct messaging) shipped; the multi-room
engine is a later phase.
→ [specs/team-chat/prd.md](./team-chat/prd.md)

### Notifications

In-app bell notifications, currently delivered by polling. A WebSocket
push upgrade is proposed but not built.
→ [specs/notifications/notifications.md](./notifications/notifications.md)

## Automation

### Workflows

A visual, node-based automation builder (own interpreter, not a
third-party framework like Mastra). Supports scheduled triggers and a
"team" node that delegates a step to another agent.
→ [specs/workflow/workflows.md](./workflow/workflows.md),
[workflows-scheduling.md](./workflow/workflows-scheduling.md),
[workflows-team-node.md](./workflow/workflows-team-node.md)

### Tasks / Kanban board

Linear-style kanban board, one per workspace. Humans manage it via
drag-and-drop; agents get CRUD tools and can be assigned to tasks.
→ [specs/tasks/prd.md](./tasks/prd.md)
Task comments: users discuss a task in markdown, up to 100 comments per task;
agent comments are a read-only record.
→ [specs/tasks/470-comments/prd.md](./tasks/470-comments/prd.md)
Agent tool `addTaskComment`: agents comment on a task from chat; one write path
and cap for every comment author.
→ [specs/tasks/473-comment-tool/prd.md](./tasks/473-comment-tool/prd.md)
Agent tool `readTaskAttachment`: the worker extracts a task attachment's text after
upload; agents list attachments in `readTask` and read the stored text.
→ [specs/tasks/471-read-attachments/prd.md](./tasks/471-read-attachments/prd.md)
Task runs: a user starts the assigned, approved agent on a task; it works in the
background, posts notes and its result as comments and hands the task back for review.
→ [specs/tasks/455-agent-runs/prd.md](./tasks/455-agent-runs/prd.md)

## Content & generation

### Documents

Markdown documents edited with the `@repo/editor` Tiptap kit, shared
between humans and agents within a workspace. Drive-style list with flat
folders you open by URL, folder actions in each row.
→ [specs/documents/prd.md](./documents/prd.md),
[263-folder-navigation/prd.md](./documents/263-folder-navigation/prd.md)

### Autosave

Documents, task titles and descriptions, workflows, email drafts and email category
descriptions save on their own through one shared `useAutosave`: 2 s after typing stops, at
least every 10 s, one save at a time with the newest content, retries on a weak connection,
one error toast, and saves on page leave or tab switch. Documents, tasks and social posts have a
version per text: a save based on an outdated text is stopped, and the user keeps their text or loads
the new one. For the other forms the last write wins (#723).
→ [540-autosave/prd.md](./editor/540-autosave/prd.md),
[542-autosave-conflicts/prd.md](./editor/542-autosave-conflicts/prd.md)

### Rich text editor

One shared editor for documents, task descriptions and the email composer. Markdown-only
feature set (CommonMark + GFM), Linear-style inline controls: bubble menu with a block type
dropdown, table menu, `/` command menu.
→ [specs/editor/prd.md](./editor/prd.md)

Agent instructions, agent context and the workflow agent and team node prompts use the same
editor with a prompt profile. Text is saved exactly as typed (tags, `{{input}}`, `*` and quotes
stay unchanged), a Formatted/Raw switch shows the stored markdown, and a live counter shows
the 30,000 character limit.
→ [specs/editor/284-prompt-editor/prd.md](./editor/284-prompt-editor/prd.md)

### Datasets

Structured, spreadsheet-like state shared between humans and agents,
supporting concurrent agent writes, manual row reordering, and export.
→ [specs/datasets/datasets.md](./datasets/datasets.md)

The grid is a spreadsheet-style sheet: one active cell with keyboard editing, sort, filter,
show/hide and resize columns (per browser), and add row/column from the sheet's edges.
→ [specs/datasets/248-sheet-view/prd.md](./datasets/248-sheet-view/prd.md)

### Media library

Central store for generated and uploaded images, videos, and documents,
shared across chat attachments, image generation, and video generation.
→ [specs/media-library/prd.md](./media-library/prd.md),
[unified-media-prd.md](./media-library/unified-media-prd.md)

### Image generation

Text-to-image generation with FLUX 3, Gemini, and OpenAI, with advanced
provider inputs, run as pending-row background jobs through the worker.
→ [specs/imagegen/prd.md](./imagegen/prd.md),
[worker-execution-prd.md](./imagegen/worker-execution-prd.md),
[flux-3-prd.md](./imagegen/flux-3-prd.md)

### Video generation

Text-to-video via BFL FLUX 3, with draft and enhance modes.
→ [specs/videogen/prd-v2.md](./videogen/prd-v2.md)

### AI content labeling

Automatically tags AI-generated media with a provenance badge, best-effort
(doesn't block generation if labeling fails). The badge is applied by its own retried worker job
before the output is shown; the image tools live in `@repo/media-transform`, outside the api.
→ [specs/ai-labeling/prd.md](./ai-labeling/prd.md),
[394-watermark-job/prd.md](./ai-labeling/394-watermark-job/prd.md)

### Email client

Gmail-backed email client (`/mail`): three-pane UI, AI auto-categorization
into user-defined categories, AI reply drafts via a configurable agent
(auto-triggered per category/sender or manual), Gmail-backed local-first
drafts, bulk trash of selected threads, and HTML content shown in a
sandboxed iframe (markdown only for the LLM). Remote images are blocked until
the user loads them for that message. Polling sync with manual
"Sync now". Drafts run without agent tools (inbound mail is untrusted).
Drafts keep the attachments they have in the mailbox: a save adds or removes
only what the user changed.
The mailbox uses its own integration connection. Disconnect and offboarding
revoke that connection at the provider.
→ [specs/email/prd.md](./email/prd.md),
[gmail-client-decision.md](./email/gmail-client-decision.md),
[drafts](./email/drafts-change-request.md),
[draft attachments](./email/716-draft-attachments/prd.md),
[bulk trash](./email/mass-deletion-change-request.md),
[HTML content](./email/html-content-change-request.md),
[remote images](./email/708-email-images/prd.md),
[OAuth and MCP hardening](./security/oauth-mcp-hardening-prd.md)

## Integrations

### Integration connections

Feature credentials separate from sign-in. A user connects their own Google,
Microsoft or LinkedIn account per integration (mail, LinkedIn posting); the
scopes are requested at connect time and accumulate on one connection per
account. Tokens are encrypted with `APP_KEY` (`@repo/crypto`), refreshed under
a Postgres lock and never sent to the browser. Organization policy, shared
workspace connections and agent tools are later phases.
→ [prd.md](./integrations/224-connections/prd.md),
[design.md](./integrations/224-connections/design.md),
[slices.md](./integrations/224-connections/slices.md)

### Cloud drive

Agents search, list and read the run user's own Google Drive files, and with read and
write access create and update plain text files. Files stay in the drive. One connection serves
several integrations, so Drive turns on and off without touching Gmail. Writes need approval in
chat. OneDrive follows in its own PR.
→ [prd.md](./integrations/265-cloud-drive/prd.md),
[design.md](./integrations/265-cloud-drive/design.md),
[slices.md](./integrations/265-cloud-drive/slices.md)

### LinkedIn publishing

Social posts publish to the user's LinkedIn profile through the shared connection layer
(`@repo/integrations/social`). Publishing checks that LinkedIn posting is turned on for the
connection, retries rate limits without posting twice, and flags the connection for reconnect when
LinkedIn rejects the access. Drafting needs no connection.
→ [prd.md](./integrations/404-linkedin-publisher/prd.md),
[design.md](./integrations/404-linkedin-publisher/design.md),
[linkedin-strategy.md](./integrations/linkedin-strategy.md)

### MCP server

Remote MCP server in `apps/api` that lets Claude Desktop read and write
RAGNA Studio resources. Datasets are first, the tool layer is generic.
→ [specs/mcp/prd.md](./mcp/prd.md), [slices.md](./mcp/slices.md)

## Supporting services

### Web browser service

Standalone scraping/browser-automation service (`apps/webbrowser`, port
3011). SSRF hardening deferred since it's internal-only for now. Chromium is
closed after 5 min idle; `tini` reaps its orphaned helper processes.
→ [specs/webbrowser/prd.md](./webbrowser/prd.md),
[zombie-reaping-prd.md](./webbrowser/zombie-reaping-prd.md)

### Runtime images

Every service image runs on Bun. migrate, backend, frontend and worker use
Bun's distroless image (no shell, no package manager); webbrowser stays on
Debian for Chromium. The worker ships its own minimal ffmpeg build. CI builds
and smoke-tests each affected image on every pull request.
→ [specs/docker-deploy/392-bun-runtime/prd.md](./docker-deploy/392-bun-runtime/prd.md),
[design.md](./docker-deploy/392-bun-runtime/design.md)

### Cloud server example

`deploy/` is an example to copy and adapt, not a supported platform. OpenTofu
creates one server with a firewall on Hetzner, AWS or Azure. One Ansible
playbook installs and upgrades RAGNA Studio with `scripts/install.sh` and
dumps the database before each run. Everything runs on that one server.
→ [prd.md](./self-hosting/679-deploy-tofu-ansible/prd.md),
[deploy/README.md](../deploy/README.md)
