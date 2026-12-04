# RightPick 2.10.3 release

The source is published under the [MIT license](LICENSE) for unpacked installation. RightPick is independent of Kahoot and is not listed on the Chrome Web Store.

Version 2.10.2 shows the rounded glass dashboard on ordinary websites when users click the toolbar icon. Outside Kahoot, key setup and model changes stay in the browser-owned popup. Protected browser pages also use that popup for the dashboard.

Version 2.10.3 introduces a monochrome icon sized for the toolbar and updates Kahoot Settings with a slim rounded scroll track and a fixed header.

## Distribution decision

- Kahoot's [guidance on answer tools](https://support.kahoot.com/hc/en-us/articles/40016051967261-Can-I-cheat-on-Kahoot-Hacks-bots-and-how-hosts-keep-games-fair) expressly covers extensions that provide live answers. Its [acceptable use policy](https://trust.kahoot.com/acceptable-use-policy/) also restricts unauthorized software access. The source license covers RightPick's code only.
- The [Chrome Web Store agreement](https://developer.chrome.com/docs/webstore/program-policies/terms) prohibits knowingly violating third-party terms. A disclaimer or the absence of auto-submit does not resolve the live answering feature. Written authorization or a separate practice-only product would require reevaluation before a listing.
- The [Gemini API terms](https://ai.google.dev/gemini-api/terms) also restrict clients directed at or likely to be accessed by people under 18. A future classroom or practice edition needs its own review of provider eligibility as well as Store requirements.
- A public Store candidate would still need its own published privacy policy URL, data disclosures, support details, screenshots, browser verification, and review. See [Chrome Web Store submission requirements](https://developer.chrome.com/docs/webstore/publish).

## Audit and changes

| Finding | Change |
| --- | --- |
| The toolbar could receive the full stored provider profiles. | Both settings surfaces receive model and key-presence information. New keys go directly to the worker, existing keys are masked by omission, and removing an active key stops the assistant. |
| The embedded setup token was reusable by another extension frame in the same tab. | The first authorized setup request binds the token to its extension document. Another document must obtain a new token through the RightPick dashboard. |
| An existing installation could resume on upgrade without a prominent explanation of data transfer. | Versioned acknowledgment is required for Start. This upgrade starts paused. The question, options and optional images are described before starting. Images are off on new installs. |
| Broad browser access and unbounded provider replies increased exposure. | Removed `activeTab`, kept exact game and provider origins, made third-party AI hosts optional, bounded response bodies, disabled request caching, and replaced raw provider errors with actionable status messages. |
| Presets included deprecated models. | New presets use current model IDs. Existing saved model IDs persist. Gemini 2.5 Flash and Pro use the documented replacements. For OpenAI GPT-4.1 mini, select a current model before its [announced shutdown](https://developers.openai.com/api/docs/deprecations). |
| Browser profiles and older release files share the working directory. | Git is initialized only in the extension source directory. Runtime archives use an explicit file list. No real keys, profiles, game captures, or logs are required for tests or packaging. |

## Reproduce the release

From the repository root, use Node.js 22 or newer and Python 3:

```sh
node --test checks/worker.test.mjs
python scripts/package.py
```

The ZIP in `dist/` contains only runtime files and end-user documentation. Extract it before using **Load unpacked**. Use a full source checkout or apply the [README's install steps](README.md#install) if you want to use the launchers.
