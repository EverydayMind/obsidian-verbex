# Verbex

[한국어](README.ko.md)

Verbex is an AI agent for document work that uses your vault as its workspace. It answers from your notes, data files and documents, and when it changes a file it shows the change as a diff and applies it only after you approve.

Desktop only. The interface and the agent follow the app language: Korean when Obsidian is set to Korean, English otherwise.

## What it does

- **Chat grounded in the vault.** Ask in plain language. The agent searches and reads notes, frontmatter properties, tasks, links, Bases and CSV files, and cites the notes it used.
- **Edits with approval.** Creating, rewriting, moving, renaming and deleting notes go through a diff review. Every applied change gets a checkpoint, so you can restore the previous state.
- **Counts, totals and dates.** Ask how many notes match, the sum, average or median of a number property, the days between two dates, or which links are broken. Amounts are calculated in decimal numbers, right to the last digit.
- **Task lists as notes.** Ask for all overdue or open tasks in a note, and the agent saves the complete list in one step: the number of tasks in each folder and, for every task, the note it is in, its due date and how many days it is late.
- **Tables compared for you.** When the agent reads a large table from two different files in one question, Verbex compares them cell by cell and hands the agent the differences: the rows that are in only one of them and the values that are not the same.
- **Script calculations.** When a question needs a rule on every row, such as exchanging each expense and dropping the fractions, finding the day a running total passes a limit, or comparing two files, the agent writes a short script. The script reads tables in CSV files directly, in `.xlsx` files through Excel Hands, and in `.hwp`, `.hwpx`, `.pdf` and `.docx` files through KorDoc Transform. It runs in a sandbox on your computer (see [Disclosures](#disclosures)), and the chat shows the script and the files it read.
- **Obsidian core plugins.** The agent reads Bases through Obsidian's own Bases engine, so formulas, grouping and `this` give the same rows you see. It also works with Daily notes, Templates, Bookmarks, Canvas, Note composer and Obsidian search syntax, and can open the graph view or a search for you. See [Working with core plugins](#working-with-core-plugins).
- **Charts from your data.** With Chart Hands, the agent builds checked Plotly charts from CSV files, tables in notes and counts of your notes, compares charts with their data and redraws them when the data changes. See [Charts and data with Chart Hands](#charts-and-data-with-chart-hands).
- **Hangul documents with HWP Hands.** The agent can make several edits to an HWP/HWPX document as one plan — text, table cells, form fields, checkboxes, pictures, renumbering and table-of-contents page numbers — that you approve once in a window showing every change. It can also fill a copy of a scoring sheet from the documents you give it, with grades you confirm, and polish a long document in batches you review.
- **Vault conventions.** The agent learns how your vault is organized — which folder holds which kind of note, which properties notes in a folder use, the values each folder uses, file-name patterns and templates — by counting your notes' metadata, and you can add what things mean (folder roles, property and tag meanings, rules) in **Settings → Chat → Vault conventions** or by asking in chat. New notes then go to the right folder with the folder's properties.
- **Drafts compared with their sources.** When a Skill asks for it, Verbex has a new note the agent has just written compared with what the agent read in the same request, by the AI model of the chat, and hands the agent the lines that do not seem to fit: something a rule in your vault says must not be told outside, a matter written as decided that is still open, a question left without an answer, or a comparison the figures do not support. The default Skills for replies to inquiries and for reports use it. Smaller models can still miss a point, so read a reply before you send it.
- **Checked plugin syntax in chat.** When an answer shows syntax for a plugin whose Bridge offers a check (Meta Bind with Verbex Meta Bind Bridge 0.2.0), the plugin's own parser checks it; Verbex asks the model once to fix declarations that would not work and otherwise notes them at the end of the answer.
- **Skills and Workflows.** Reusable instructions (`.verbex/Skills/<name>/SKILL.md`) and multi-step workflows (`.verbex/Workflows/*.workflow.yaml`) live in your vault as plain files. The Skill layout is compatible with Claude Code skills, and Obsidian's official agent skills can be copied in. At the top of a Skill, `check-draft: [internal, undecided, unanswered, comparison]` turns on the comparison above with the kinds you name, and `first-step: "…"` names a step that models tend to skip: when Verbex adds excerpts from your notes to a request, it repeats that sentence right before the request. See [Working with Obsidian Connectors](#working-with-obsidian-connectors).
- **Search.** Keyword (BM25) search works out of the box. Embedding search is optional and can use a provider you configure. CSV, TSV and TXT files up to 1 MB are searched too once you allow it. Before Verbex indexes the whole vault for embedding search, it tells you what will be read, where the content goes and how long it may take, and waits for your approval.
- **Tools from other plugins.** Companion plugins expose their tools to the agent after you approve them (see below). MCP servers are supported too.
- **Text for other plugins.** A plugin that supports it, such as Vocab Duet, can ask the model that your chat uses for one piece of text. Before sending it, Verbex shows the plugin named in the request, the model, where the text goes (this computer, an external service or unknown) and the exact text. It sends the text only if you agree, and asks again each time.
- **Inline writing.** Continue writing at the cursor or rewrite the selection from the command palette.
- **Note links as you write.** Press Alt+/ (Ctrl+/ on macOS), or pause typing to get the optional automatic list, to see notes whose title, keywords or meaning match the words you just typed. Choose one with Alt+↓/↑ and press Enter to turn the words into a link. Change the keys or turn on the automatic list in **Settings → Search → Inline note link suggestions**.
- **Folder check.** Right-click a folder and choose **Check folder** to see notes missing a property most of the folder's notes have, property values that differ only in case, spaces or hyphens, and broken links. It runs without a model.
- **Collect tasks.** Right-click a folder and choose **Collect tasks** to see its checkboxes grouped by note, owner or due date. Filter by status or text and click a row to open its line. It runs without a model.
- **Compare two notes.** Select two Markdown notes and choose **Compare two notes**, or right-click one note and choose **Compare with another note…**. See blocks in both notes, blocks found on one side, and property values that differ. It runs without a model.
- **Article outline.** Right-click a Markdown note and choose **Article outline** to see article and chapter boundaries with their line ranges. Choose a format or filter the outline by title. It runs without a model.

## Working with core plugins

Tools that rely on a core plugin's settings or commands (Daily notes, Templates, Bookmarks, Note composer, opening views) are offered only while that plugin is on in **Settings → Core plugins**. Bases and Canvas files can be read and edited even when those plugins are off; with Bases off, bases are read by a simpler evaluator without formulas or `this`.

| Core plugin | Ask, for example |
| --- | --- |
| Bases | "How many policies are in each status in the Policy tasks base?" · "Using the Related notes base, which notes are closest to this note?" · "Create a base of open policies sorted by date and tell me how many rows it shows." |
| Daily notes | "Summarize my daily note for 2026-09-01." · "Create today's daily note and add 'Review the press release' to the tasks." |
| Templates | "Create a meeting note from the meeting template for 2 Dec, 10:00." |
| Bookmarks | "What have I bookmarked? One line on each." |
| Canvas | "What is on the supply chain canvas?" · "Add a card 'Rare earth stockpile' to that canvas and connect it to the Eunha Minerals node." |
| Note composer | "Merge these two memos." · "Split the Background section into its own note and leave a link." |
| Search | "Show the notes for `path:"Meetings" tag:#audit`." (`path:`, `file:`, `tag:`, `-` exclusion, quotes and `OR` are supported) |
| Backlinks, Outline, Word count | "How many notes link to this note, and of which type?" · "Give me the outline and the body character count of this report." |
| Graph view, Search, Outline panes | "Open the graph view." · "Open a search for `tag:#audit`." |

Notes:

- New or changed `.base` and `.canvas` files are checked before they are proposed, and they are applied only as a whole. After a `.base` is saved, the agent reports how many rows each view shows.
- Verbex adds a view type named "Verbex AI reader" to Bases. It is what the agent uses to read a base; if you pick it in a base, switch the view back to a table.
- File recovery snapshots are not readable by plugins. To go back to an older version of a note, use **File recovery** in Obsidian; changes made by Verbex can be restored from Verbex checkpoints.

## Charts and data with Chart Hands

With the [Chart Hands](https://github.com/EverydayMind/obsidian-chart-hands) plugin, the agent turns CSV files, tables in notes and counts of your notes into Plotly charts in your notes. Every chart built from data records its source, and charts are checked before they are proposed.

| You want to | Ask, for example |
| --- | --- |
| A chart from a CSV or a table in a note | "From the capital investment CSV, make a stacked bar chart of memory, foundry and materials by year and save it as a note." · "Using the table in this note, chart the change from 2025 to 2026 below the table." |
| Shares, grids and key figures | "Export shares by country for January to October 2026 as a donut." · "A heatmap of inventory days by item and week." · "The average localization rate as a gauge with a 30% target." |
| Check or update a chart already in a note | "Do the numbers in this chart match the CSV?" · "Do the figures in this document match the CSV?" · "I added November to the CSV; redraw this chart." · "Make the first chart report style with a 150 target line." · "This chart doesn't show; fix it." |
| Charts of your notes | "Count the policy notes by status and chart them." · "Meetings per month and kind as stacked bars." |
| A chart that updates by itself | "Make a chart of policies by status that updates when the notes change." (needs Dataview with JavaScript queries on) |
| Advice only | "Suggest three charts for this CSV for a report; don't make them yet." |

Notes:

- Charts of your notes can count two keys together, such as month × kind, for stacked bars.
- Edits to notes with Windows line endings (CRLF) now work: text the agent quotes with LF line breaks is matched against CRLF lines.
- For a note you will export to HWPX, say so. The agent inserts the static version of the chart that HWPX Exporter can render.
- Chart Hands 0.12.0 or later is recommended (0.15.0 or later to put charts into HWPX documents, with HWPX Exporter 0.9.36 or later; 0.16.0 or later to check the figures of a document; 0.18.0 or later to leave codes for "no answer" out of survey averages); Verbex shows a notice when an older version is installed.

## Working with Obsidian Connectors

[Obsidian Connectors](https://obsidian.md/help/connectors) are Obsidian's official skills for AI agents such as Claude Code, Codex and Antigravity ([obsidianmd/obsidian-skills](https://github.com/obsidianmd/obsidian-skills)). Verbex works with them in two directions.

**Their skills in Verbex.** Copy the folder of a format skill (`obsidian-markdown`, `json-canvas` or `obsidian-bases`) into `.verbex/Skills/` and use it like any Verbex Skill. When a Skill is active, Verbex lists the other files in its folder, such as `references/*.md`, with their vault paths, so the model can open the reference it needs. Give the `obsidian-bases` copy another folder name, because Verbex's default Bases Skill already uses that folder. The skills that run shell commands (`obsidian-cli`, `obsidian-headless`, `defuddle`, `knap`) do not work inside Verbex.

**Verbex search for those agents.** Turn on **Settings → Search → Allow keyword search through Obsidian CLI** (off by default). An agent that uses the Obsidian CLI can then search Verbex's keyword index:

```
obsidian verbex:search query="rare earth stockpile" limit=5 folder="Projects" format=json
```

It returns vault paths, titles and snippets. It needs Obsidian 1.12.2 or later on desktop with the [command line interface](https://help.obsidian.md/cli) turned on. It only reads, uses only the keyword index (no embedding provider is called), and leaves out AI-private notes, hidden folders and folders excluded from the index.

## Getting started

Installing from Community plugins gives you keyword (BM25) search. Semantic search needs the offline pack from the release page or an embedding provider.

1. Install **Verbex** from Community plugins and enable it.
2. Open **Settings → Verbex**, and in the Providers section add a model provider and pick or create its API key (the key is kept in Obsidian's keychain). Supported: OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama, LM Studio and any OpenAI-compatible endpoint. If you have a ChatGPT plan, you can [sign in with ChatGPT](#using-your-chatgpt-plan) instead of using an API key.
3. Add a chat model for that provider and select it.
4. Run **Open chat** from the command palette and ask something about your vault, for example: `Which meeting notes from October still have unchecked action items?`

Verbex was developed and tested mostly with open-weight models with tool calling (Gemma 4 31B). Gemma 4 was tested mostly on OpenRouter with Inworld as the provider. Larger models work as well. On OpenRouter, the upstream provider that serves an open-weight model affects how reliably it calls tools; if a model often announces a tool call and stops, restrict the upstream providers in your OpenRouter account's routing settings.

**A context window of 262,144 tokens or more is recommended.** Verbex is tuned for Gemma 4 31B (262,144 tokens) and was also tested with Qwen4 35B A3B (500,000 to 1,048,576 tokens, depending on the provider). With all companion plugins on, the first request holds 30,000 to 35,000 tokens of tool descriptions, instructions and conversation, and a request in a task over several documents can pass 70,000. The smaller the window, the less material fits into one request; at 32,000 tokens the tool descriptions and instructions alone nearly fill it.

### Manual installation

Copy `main.js`, `manifest.json` and `styles.css` from a release into `.obsidian/plugins/verbex/` and enable the plugin.

### Offline pack (Windows x64, optional)

Each release also has `verbex-<version>-offline-windows-x64.zip`. It contains the same plugin plus the files the plugin otherwise downloads on demand (database runtime, tokenizer table) and a local embedding runtime (Node.js, ONNX Runtime and the `multilingual-e5-small` model). Extract it into `.obsidian/plugins/verbex/` if the computer has no internet access or if you want embeddings computed locally.

## Using your ChatGPT plan

With a ChatGPT account you can use OpenAI models through the usage included in your plan, without an API key.

1. In **Settings → Verbex**, choose **Continue with ChatGPT** on the **ChatGPT plan** card and finish signing in in your browser. Allow plan usage when asked.
2. Choose **Add models**, pick the models you want and select one in the chat.

- Usage counts toward your ChatGPT plan. **Manage usage** opens the ChatGPT settings page where you can set a limit for Verbex. When a limit is reached, Verbex stops and says so; it does not switch to another provider.
- It works for chat models only. Embedding search needs another provider or the offline pack.
- Your plan, account type, workspace or region may not allow use in apps. OpenAI offers this as a preview and may change it.
- You can register more than one account and switch between them. **Sign out** deletes the sign-in tokens on this device and asks OpenAI to revoke them.
- Claude subscriptions cannot be used this way, because Anthropic does not allow other apps to use them. Use an Anthropic API key for Claude models.

## Companion plugins

These are separate community plugins. Verbex works without them; install the ones you need and approve their tools in the Tools section of **Settings → Verbex**.

| Plugin | Adds |
| --- | --- |
| Chart Hands | CSV analysis and Plotly charts in notes |
| KorDoc Transform | Reading HWP, HWPX, PDF and Office files. Scanned PDF files need 4.25.82 or later and its OCR add-on (Windows x64) |
| HWP Hands | Opening and editing Hangul HWP/HWPX documents |
| HWPX Exporter | Exporting notes to HWPX and reusing an existing document's formatting |

A tool from another plugin is not visible to the model until you approve that plugin, and tools that save files need a separate permission. HWP Hands exposes only reading tools by default: turn on **Allow AI agent editing tools** (and, to save, **Allow AI agent save tool**) in the HWP Hands settings, reload HWP Hands, then approve it again in Verbex.

## Safety

- Files in your vault change only through permission check → approval → checkpoint → apply. Delete and move always ask, even in auto mode.
- Applied changes can be restored from checkpoints.
- Provider API keys are stored in Obsidian's keychain (Settings → Keychain), not in the plugin's settings file, and are redacted from run records and logs. Each device needs its own keys.
- ChatGPT sign-in tokens are kept in the same keychain and are never written to the settings file, run records or logs. Each device signs in separately.

## Disclosures

- **Network use.** Your request and the note content the agent selects are sent to the model provider you configure, together with a short overview of your vault: the number of notes, the top-level folders, the main tags, the most linked notes and the names of the community plugins that are turned on. If you configure a remote embedding provider, the text and names of the notes being indexed (and the text of CSV, TSV and TXT files, only if you turn that on for this provider) and the text you search with (the related notes text search and the note link suggestion command) are sent to it; the automatic link suggestion list uses local embeddings only. When another plugin asks for text and you agree, the text shown in the dialog is sent to the provider of the chat model; Verbex adds no notes, no chat and no vault overview to it. Nothing is sent anywhere else by default, and there is no telemetry.
- **ChatGPT plan (only if you sign in).** Signing in stores your email, account identifier and sign-in tokens in Obsidian's keychain on this device. Requests and the note content the agent selects go directly from this computer to `api.openai.com`; signing in, renewing and signing out use `auth.openai.com`. While you sign in, Verbex listens on a local address (`127.0.0.1`) for the browser's answer. Verbex is not made or endorsed by OpenAI.
- **Script calculations.** The agent can write a short JavaScript program for a calculation. It runs in a JavaScript engine of its own (QuickJS as WebAssembly, inside a worker), not in Obsidian. The script gets the text of the CSV, TSV, TXT, Markdown and JSON files and the tables of the `.xlsx`, `.hwp`, `.hwpx`, `.pdf` and `.docx` files that the call names and that the agent may read. If the call names a folder, the script gets the names of the readable text files in it and, within a size limit, their text. Excel Hands or KorDoc Transform reads those tables on your computer before the script starts (25 seconds at most), only while the plugin and its reading tool are on and approved. The script gets nothing else: no network, no writing, no access to Obsidian or other files, and 5 seconds at most for the script itself. What it returns and logs goes to your model provider like any other tool result, sometimes with a few lines of the files it read. You can turn it off in the Tools section of **Settings → Verbex**.
- **On-demand downloads.** If the files are not present in the plugin folder, Verbex downloads the PGlite database runtime from `unpkg.com` (the first time the embedding database is opened) and a tokenizer table from `tiktoken.pages.dev` (when it first counts tokens). The offline pack includes both.
- **YouTube.** If you put a YouTube link in a message, the transcript is fetched from `youtube.com`.
- **MCP servers.** If you configure MCP servers, Verbex starts the commands you entered and exchanges data with them.
- **Obsidian CLI (off by default).** If you turn on keyword search through Obsidian CLI, programs on this computer that run `obsidian verbex:search` receive vault paths, titles and snippets from the keyword index.
- **Local embedding (offline pack only).** Starts the bundled Node.js runtime as a child process on your computer. No data leaves the machine.
- **Files outside the vault.** None. Verbex stores its data in the vault: `.verbex/` (Skills, Workflows, checkpoints, run records, indexes) and `.verbex_json_db/` (chat history).
- **Account or payment.** None for Verbex itself. Model providers may require an account and charge for usage.

## Building from source

Windows, Node.js 24.

```powershell
npm.cmd ci
npm.cmd run build   # writes main.js and dist/verbex-agent/
npm.cmd run lint
```

`vendor/` holds the local embedding runtime and model and is large (about 350 MB).

## License and credits

MIT. Verbex began as a fork of [Smart Composer](https://github.com/glowingjade/obsidian-smart-composer) (MIT, Heesu Suh) and was redeveloped from there. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.
