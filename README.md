# RightPick: Kahoot AI Answer Assistant

By Hakkai · [MIT license](LICENSE). This independent project is available as source for unpacked installation. See the [privacy notice](PRIVACY.md) and [release notes](RELEASE.md).

RightPick prepares and highlights answers to questions shown on the Kahoot player screen. Set up a provider in **Settings**, then select **Start**. **Stop** cancels pending solver requests and clears highlights. Select or enter the suggested answer yourself.

RightPick stays stopped until the selected provider has a saved API key. Switching to a provider without a key stops the assistant and clears its answer highlights.

## Install

RightPick supports current versions of Brave and Chrome. The launchers copy the extension to a stable folder in your user account and open the browser's Extensions page. When one supported browser is running, the launcher tries that one first. The launchers use built-in system commands and run without administrator access.

### Windows

Download and extract the [source ZIP](https://github.com/hakkai-asf/RightPick/archive/refs/heads/main.zip), then double-click **install.cmd**. Or run these commands with Git installed:

```powershell
git clone https://github.com/hakkai-asf/RightPick.git
cd RightPick
.\install.cmd
```

### macOS and Linux

```sh
git clone https://github.com/hakkai-asf/RightPick.git && sh RightPick/install.sh
```

To explicitly select a browser, pass `brave` or `chrome` to the launcher. Use `--no-launch` to only copy the files.

### Finish in your browser

1. On `brave://extensions/` or `chrome://extensions/`, turn on **Developer mode**.
2. Click **Load unpacked** and select the folder printed by the installer. On Windows, the installer also copies the folder path to the clipboard. For a manual installation, select the extracted source folder containing `manifest.json`.
3. Pin **RightPick** from the Extensions menu if you want it in your toolbar.

Chrome and Brave require you to complete **Load unpacked** yourself. The launchers use your existing browser and do not change its profile or installation policy. To update, rerun the launcher from the newer source and click **Reload** on RightPick's extension card. This preserves settings when you keep using the same installed folder.

## Connect a provider

1. Open RightPick and choose **Settings**. Select **Google Gemini**, **OpenAI**, **Anthropic**, or **OpenRouter**, paste your own key, and click **Save key**.
2. Click **Test key** to check the connection and approve provider access if prompted. Use **Save model and AI setup** to add a model. Leave the key field blank to keep a saved key.
3. Open the dashboard, read and acknowledge the data notice, and select **Start**.

Clicking the toolbar icon on `kahoot.it` opens or closes the glass dashboard just below the browser toolbar. Save up to three provider/model combinations in **Settings** and switch between them from the dashboard dropdown. Models from the same provider share its key. To free a slot, remove an inactive model from the saved list. RightPick uses the toolbar popup for setup outside Kahoot or when the embedded panel cannot load.

Existing keys, models, and answer preferences carry over. The 2.10 upgrade starts stopped until you acknowledge the data notice. Keys stay in local extension storage and can be removed in Settings. Each additional provider's host permission is requested when you first connect to it. Available models, image support, quotas, and charges depend on the provider and account.

**Alt+K** rescans the question while running. The bottom-right pill shows live status while the dashboard is closed. **Alt+S** hides or restores the pill and answer highlights.

When Kahoot displays a question before the choices, RightPick asks the provider for a short answer in advance and tries to match it locally. If that request is still pending when choices appear, RightPick immediately starts a choice-aware request and shows the first usable result. This can use two requests for a question. Fresh answers still depend on provider speed.

[Google AI Studio keys](https://aistudio.google.com/apikey) · [OpenAI API keys](https://platform.openai.com/api-keys) · [Anthropic Console](https://platform.claude.com/) · [OpenRouter keys](https://openrouter.ai/keys)
