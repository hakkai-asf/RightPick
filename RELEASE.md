# RightPick releases

The source is published under the [MIT license](LICENSE) for unpacked installation. RightPick is independent of Kahoot and is not listed on the Chrome Web Store.

## 2.12.1

- Shows the suggested answer as soon as it matches a visible choice, including a result from the question preview. Auto-submit is marked unavailable, and saved auto-click settings stay off.
- Saves the PDF passage analysis setting across Settings sessions. Turning it off keeps the imported files and stops sending excerpts to the provider.
- Sends up to three short excerpts per question while retaining supporting quote checks. Exact repeats can reuse a recent sourced result.
- Distinguishes Gemini search limits from generation limits when Google provides enough detail. When only search is blocked, RightPick can try without search and labels the result as unverified.
- Accepts valid, formatted answer choices and leaves ambiguous suggestions unhighlighted.

## 2.12.0

- Imports selectable-text PDFs locally using bundled Mozilla PDF.js 6.5.438, with page progress and clear password, scanned-document and size errors. PDF bytes never go to AI file-upload APIs. No npm install or remote parser is required.
- Raises the library limit to 100 files / 50 MB of extracted text, with 5 MB per text document and 50 MB per source upload. PDFs may have up to 1,500 pages. Adds unlimitedStorage to support the larger local library; imports save one document per message.
- Caches local materials in the worker and uses an inverted word index to avoid rereading and rescanning large libraries for each question. Earlier material libraries carry over in the same browser profile.
- Includes the response, Claude and release improvements from 2.11.1. Scanned PDFs still require OCR outside RightPick.
- Completes the OneDrive Desktop installer correction while retaining junction and symlink rejection.

## 2.11.1

- Adds downloadable GitHub Releases with offline installer ZIPs, versioned notes and SHA-256 checksums. Tagged releases publish only after Windows, Linux and macOS checks succeed.
- Fixes Claude's default model spending a tiny response budget on thinking, and validates Claude keys through model access instead of a generated test digit. Distinguishes invalid credentials, API billing and browser-policy errors.
- Shares transient web research between question previews and choices when the question does not depend on the options. Maps exact labels, structured answers and citation-marked responses locally before requesting further inference.
- Retries a temporary provider failure once while the same question remains visible. Authentication and billing errors do not trigger automatic retries. When web search supplies no evidence or the model does not support search, any successful knowledge answer is explicitly labeled unverified.

## 2.11.0

- Adds a local study-materials library to toolbar and embedded Settings. Imports UTF-8 TXT, Markdown, CSV, JSON and HTML with file-size limits, replacement, removal and explicit passage-sharing consent.
- Retrieves local passages first, asks the AI to answer from the supplied material, and verifies supporting quote text before labeling an answer as material-based.
- Uses native provider web search when materials are absent or unsupported by the retrieved evidence. Displays source quotes or web citations and reports missing search support instead of claiming an ungrounded answer is searched.
- Keeps material text in trusted browser storage and excludes it from web-search requests. Refreshes the first-run data notice for this changed data flow.

## 2.10.7

- Sends Claude's required browser-access header for key tests and answers, and distinguishes account-policy restrictions from invalid keys.
- Windows and Linux installers place the extension in a visible Desktop/RightPick folder, respecting redirected and localized Desktops. Existing explicit install paths still work.
- Adds Windows and Linux terminal instructions that download and extract the source without Git. Browser confirmation through Load unpacked is required.

## 2.10.6

- Analyzes the question-only screen separately, then carries the prediction through the transition to the choices. A clear local match highlights the answer without another provider request. If the prediction is missing or ambiguous, the assistant can use the visible choices.
- Accepts short numeric, quoted, and fenced preview responses. Equivalent decimal spellings match exactly, while different numbers are never treated as spelling variations.

## 2.10.5

- Credits creator Harry Lagto (Hakkai) and adds a public gallery, platform-specific install steps, and a troubleshooting guide.
- Encrypts provider API keys with AES-GCM and migrates existing saved keys on update. The encryption key stays in the original browser profile. Keep using the same unpacked extension folder and profile to preserve access.
- Stages installer files before updating the managed folder and rejects linked targets, linked files, invalid file names and unmanaged folders. Updates replace file entries rather than writing through existing hard links.

## Earlier releases

Version 2.10.2 shows the rounded glass dashboard on ordinary websites when users click the toolbar icon. Outside Kahoot, key setup and model changes stay in the browser-owned popup. Protected browser pages also use that popup for the dashboard.

Version 2.10.3 introduces a monochrome icon sized for the toolbar and updates Kahoot Settings with a slim rounded scroll track and a fixed header.

Version 2.10.4 adds transparent padding to the 128-pixel listing icon, clarifies the privacy notice, and adds a Store-format packaging option for review. The extension's quiz and provider behavior is unchanged.

## Distribution decision

- Kahoot's [guidance on answer tools](https://support.kahoot.com/hc/en-us/articles/40016051967261-Can-I-cheat-on-Kahoot-Hacks-bots-and-how-hosts-keep-games-fair) expressly covers extensions that provide live answers. Its [acceptable use policy](https://trust.kahoot.com/acceptable-use-policy/) also restricts unauthorized software access. The source license covers RightPick's code only.
- The [Chrome Web Store agreement](https://developer.chrome.com/docs/webstore/program-policies/terms) prohibits knowingly violating third-party terms. A disclaimer or the absence of auto-submit does not resolve the live answering feature. Written authorization or a separate practice-only product would require reevaluation before a listing.
- The [Gemini API terms](https://ai.google.dev/gemini-api/terms) also restrict clients directed at or likely to be accessed by people under 18. A future classroom or practice edition needs its own review of provider eligibility as well as Store requirements.
- A public Store candidate still needs an authorized review setup and verified provider data practices. The repository hosts the [privacy notice](PRIVACY.md) and a [distribution summary](docs/distribution.md). See [Chrome Web Store submission requirements](https://developer.chrome.com/docs/webstore/publish).

## Audit and changes

| Finding | Change |
| --- | --- |
| The toolbar could receive the full stored provider profiles. | Both settings surfaces receive model and key-presence information. New keys go directly to the worker, existing keys are masked by omission, and removing an active key stops the assistant. |
| The embedded setup token was reusable by another extension frame in the same tab. | The first authorized setup request binds the token to its extension document. Another document must obtain a new token through the RightPick dashboard. |
| An existing installation could resume on upgrade without a prominent explanation of data transfer. | Versioned acknowledgment is required for Start. This upgrade starts paused. The question, options and optional images are described before starting. Images are off on new installs. |
| Broad browser access and unbounded provider replies increased exposure. | Fixed origins cover the game and selected providers. `activeTab` grants temporary access after a toolbar click to show the dashboard. Third-party AI hosts are optional. Provider replies are bounded, request caching is disabled, and displayed errors omit raw provider responses. |
| Presets included deprecated models. | New presets use current model IDs. Existing saved model IDs persist. Gemini 2.5 Flash and Pro use the documented replacements. For OpenAI GPT-4.1 mini, select a current model before its [announced shutdown](https://developers.openai.com/api/docs/deprecations). |
| Browser profiles and older release files share the working directory. | Git is initialized only in the extension source directory. Runtime archives use an explicit file list. No real keys, profiles, game captures, or logs are required for tests or packaging. |

## Reproduce the release

From the repository root, use Node.js 22 or newer and Python 3:

```sh
node --test checks/worker.test.mjs checks/install.test.mjs
python scripts/package.py
python scripts/package.py --store
```

The unpacked ZIP in `dist/` contains only runtime files and end-user documentation. Extract it before using **Load unpacked**. Use a full source checkout or apply the [README's install steps](README.md#install) if you want to use the launchers. The `--store` ZIP contains runtime files and the license. See the distribution decision above before submitting any build.
