# RightPick: Kahoot AI Answer Assistant

<img src="docs/images/marquee.png" alt="RightPick's white checkmark on layered graphite cards" width="850">

Created by **Harry Lagto ([Hakkai](https://github.com/hakkai-asf))** · [MIT license](LICENSE) · [Privacy](PRIVACY.md) · [Release notes](RELEASE.md) · [Support](https://github.com/hakkai-asf/RightPick/issues)

RightPick uses an AI provider you choose to suggest answers for visible Kahoot player questions. By default, it highlights the suggestion for you to select or enter. The extension is open-source, requires no npm install or build, and supports unpacked installation in desktop Chrome and Brave. A pinned copy of Mozilla PDF.js is bundled for local PDF extraction; see [third-party notices](THIRD_PARTY.md).

## Install

Download the tested offline bundle from [GitHub Releases](https://github.com/hakkai-asf/RightPick/releases/latest), extract it, and follow the platform instructions below. Releases include launchers and a SHA-256 checksum. The source ZIP remains available for development.

Download and extract the [latest source ZIP](https://github.com/hakkai-asf/RightPick/archive/refs/heads/main.zip), or clone the project with Git. The launchers prepare a stable folder in your user account without administrator access. A current desktop Chrome or Brave is required. Android and iOS browsers do not run this desktop extension.

| Platform | From the extracted ZIP | Default extension folder |
| --- | --- | --- |
| Windows | Double-click **install.cmd** | `Desktop\RightPick` (uses your actual Desktop, including OneDrive) |
| macOS | Open Terminal in the extracted folder and run `sh install.sh` | `~/Library/Application Support/RightPick/extension` |
| Linux | Open a terminal in the extracted folder and run `sh install.sh` | `Desktop/RightPick` (uses your configured Desktop location) |

**Windows PowerShell — no Git required**

Paste these lines into PowerShell. They download the current source, extract it, and prepare `RightPick` on your Desktop.

```powershell
$rightpickTemp = Join-Path ([IO.Path]::GetTempPath()) ('RightPick-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $rightpickTemp -ErrorAction Stop | Out-Null
Invoke-WebRequest 'https://github.com/hakkai-asf/RightPick/archive/refs/heads/main.zip' -OutFile "$rightpickTemp\source.zip" -ErrorAction Stop
Expand-Archive -LiteralPath "$rightpickTemp\source.zip" -DestinationPath $rightpickTemp -ErrorAction Stop
& "$rightpickTemp\RightPick-main\install.cmd"
```

**Windows with Git**

```powershell
git clone https://github.com/hakkai-asf/RightPick.git
cd RightPick
.\install.cmd
```

**Linux — no Git required**

Requires `curl` and `unzip` (install them using your distribution's package manager if missing).

```sh
rightpick_tmp=$(mktemp -d) &&
curl -fL https://github.com/hakkai-asf/RightPick/archive/refs/heads/main.zip -o "$rightpick_tmp/source.zip" &&
unzip -q "$rightpick_tmp/source.zip" -d "$rightpick_tmp" &&
sh "$rightpick_tmp/RightPick-main/install.sh"
```

**macOS or Linux with Git**

```sh
git clone https://github.com/hakkai-asf/RightPick.git && sh RightPick/install.sh
```

Pass `brave` or `chrome` to select a browser, or use `--no-launch` to prepare the folder and open the browser yourself. On Linux, the Chrome option also looks for Chromium. For a manual install on any supported desktop, use the extracted folder that contains `manifest.json` and skip the launcher.

These commands copy the extension files and open browser settings. Complete **Load unpacked** below to enable it. Keep the Desktop folder in place afterward. Repeating the no-Git commands updates the managed folder without a clone-name conflict. For a previous installation in AppData or `.local/share`, set `RIGHTPICK_INSTALL_DIR` to that original folder before running the launcher to update it in place and preserve the loaded path.

### Load in the browser

1. Open `chrome://extensions/` in Chrome or Chromium, or `brave://extensions/` in Brave.
2. Turn on **Developer mode**, click **Load unpacked**, and choose the folder printed by the launcher. The Windows launcher copies the path when opening the browser.
3. Pin RightPick from the browser's Extensions menu and refresh any existing Kahoot player tab.

A managed browser may block Developer mode. Check with your device administrator if **Load unpacked** is unavailable. [Chrome's unpacked-install guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### Update or uninstall

For an unpacked update, run `git pull` or download the new ZIP. Rerun the launcher, then click **Reload** on RightPick's extension card. For a manual install, update the files in the original folder, then click **Reload**. Keep the same folder and browser profile to retain access to saved settings and encrypted keys. GitHub pushes do not update installed copies automatically.

To uninstall, select **Remove** on RightPick's extension card. You can then delete the copied extension folder if you no longer need it.

## Connect and use

1. Open **Settings**, choose Google Gemini, OpenAI, Anthropic, or OpenRouter, paste your own API key, and select **Save key**.
2. Use **Test key** to check the connection. Approve provider access if prompted. Save up to three model presets, then switch models from the dashboard.
3. On the Kahoot player screen, read the in-app data notice and select **Start**. RightPick highlights a suggestion as soon as it matches the visible choice. Select or enter the answer yourself. **Auto-submit** is currently unavailable. **Stop** cancels pending requests and clears highlights.

| Shortcut | Action |
| --- | --- |
| `Alt+K` | Rescan the current question while RightPick is running. |
| `Alt+S` | Hide or show the status pill and answer highlights. |

Provider key portals: [Google AI Studio](https://aistudio.google.com/apikey) · [OpenAI](https://platform.openai.com/api-keys) · [Anthropic](https://platform.claude.com/) · [OpenRouter](https://openrouter.ai/keys)

For Claude, choose **Anthropic** and use a Claude Platform API key with API credits. **Test key** requests browser access to `api.anthropic.com`. Some Anthropic organizations block browser requests even with a valid key; RightPick reports that restriction separately from an invalid key. [Claude API authentication](https://platform.claude.com/docs/en/manage-claude/authentication)

### Use your own study materials

Open **Settings → Your materials**, allow passage analysis, then attach your notes. The checkbox is saved and can be turned off later to stop sending passages without deleting your files. This works in the toolbar Settings and the embedded Kahoot Settings. Supported formats are PDF and UTF-8 TXT, Markdown, CSV, JSON and HTML. PDF text extraction runs locally using the bundled parser, with page-by-page progress. Password-protected PDFs need an unlocked copy. Scanned PDFs without selectable text need OCR first. Export Word documents and slides to PDF or text.

- RightPick stores extracted text only in this browser profile, without cloud file uploads or sync. Limits are **100 files**, **5 MB of extracted text per file**, and **50 MB total** (MB here means 1,048,576 bytes). Source files may be up to **50 MB**; PDFs may have up to **1,500 pages**. The original PDF bytes are never sent to an AI or stored in the library. Adding the same filename replaces its earlier version. Remove one file or all materials in Settings. Batch imports save each file separately; if a later file fails, the earlier imports remain and the status reports how many were saved. Keep Settings open until import finishes.
- For each question, RightPick ranks local passages using question terms, then sends up to three relevant passages of at most 1,000 characters each to your selected AI. Materials are its primary source, even if a course uses a convention different from general knowledge. It accepts a material-based result only when the response includes a supporting quote that exists in the selected passage. This checks the quote's existence, not whether the model's interpretation is correct. Retrieval is bounded and may miss synonyms or indirect references.
- If no relevant passages exist, or the model cannot support its answer from the passages, it uses the selected provider's web-search tool. With no attachments it starts with web search. Private reference passages are omitted from web-search requests. The question, choices and any enabled question image still go to the provider.
- The status identifies **your materials**, **web**, or **AI knowledge (unverified)**. Open the dashboard to inspect quotes or web links. If the selected model cannot search or search returns no sources, RightPick can provide a clearly labeled knowledge answer. It never labels that result as web-verified. Claude key tests check authentication and model access without generating an answer; they do not prove API billing or web-search availability.

Web search may add provider charges and latency. RightPick can analyze the question during the preview and reuse the result when it matches exactly one visible choice. Questions that need the choices skip early AI analysis. If a preview is slow, a request with choices may also be sent. It can reuse a recent sourced answer when the question, choices, and sources are the same. Web search gets the available choices when they are visible. If Gemini web search is rate limited, RightPick can try the same model without search and label the answer as unverified. The library uses a local word index and remains cached while the worker is alive, so larger PDFs are extracted once at import rather than on each question. The extension uses `unlimitedStorage` to exceed Chrome's normal local storage quota, while retaining its own 50-MB library limit. Available disk space and memory still matter. This uses your external AI provider to analyze relevant excerpts; it is not offline AI. Provider retention rules apply to those excerpts.

Search integrations: [Gemini grounding](https://ai.google.dev/gemini-api/docs/google-search), [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search), [Claude web search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool), [OpenRouter web search](https://openrouter.ai/docs/guides/features/server-tools/web-search).

### Screenshots

<a href="docs/images/dashboard.png"><img src="docs/images/dashboard.png" alt="RightPick dashboard with model selection, connection status, and session stats" width="420"></a>
<a href="docs/images/settings.png"><img src="docs/images/settings.png" alt="RightPick Settings with provider selection, API key controls, and saved models" width="420"></a>

The previews show the dashboard and Settings with sample state. The floating dashboard appears over ordinary websites when permitted. Browser-protected pages use the toolbar popup.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The launcher cannot find my browser | Open the browser's Extensions page manually and use the printed folder. |
| My key is saved, but Start is disabled | Open a `kahoot.it` player tab, select a model whose provider has a key, and acknowledge the data notice. |
| The provider returns a model, access, or quota error | Use **Test key**, confirm the model ID and permissions, and check your provider account's quotas and billing. |
| The game shows only shapes or colors | RightPick needs visible question text or an enabled question image it can access. Hosts control what appears on player devices. |
| I updated and still see the old interface | Click **Reload** on the existing RightPick card, then refresh the player page. |

## Privacy and distribution

Your API key is encrypted in your browser profile and sent only to its provider as authentication. When enabled, RightPick sends the visible question, choices and any enabled image to the selected provider over HTTPS. Provider plans, retention, audience eligibility and region rules vary. Read the [privacy notice](PRIVACY.md) and [permissions reference](docs/permissions.md).

RightPick is distributed as source for unpacked use. There is no Chrome Web Store listing or affiliation with Kahoot! AS. Kahoot prohibits live answer tools under its terms. The [distribution notes](docs/distribution.md) explain the Store review hold and document the packaging and artwork.

<a href="docs/images/promo.png"><img src="docs/images/promo.png" alt="RightPick promotional tile" width="220"></a>
<img src="icon128.png" alt="RightPick's 128-pixel extension icon" width="80">

## Develop and report problems

```sh
node --test checks/worker.test.mjs checks/install.test.mjs
python scripts/package.py
```

The tests use Node.js 22 or newer. Packaging uses Python 3. [Open an issue](https://github.com/hakkai-asf/RightPick/issues) with your OS, browser version, RightPick version, installation path used, and steps to reproduce. Keep API keys and private quiz content out of issue reports.
