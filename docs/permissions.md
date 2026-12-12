# RightPick permissions and data flow

RightPick helps the user identify a possible answer from a visible player question. It passes question data to the AI provider selected in the extension. Use [RightPick's privacy notice](../PRIVACY.md) for retention, sharing and key removal information.

| Access | Purpose |
| --- | --- |
| `storage` | Saves encrypted provider keys, settings, model choices, locally extracted material text, and the data-notice acknowledgment. Holds counters and short-lived setup authorization in session storage. |
| `unlimitedStorage` | Lets the local materials library exceed Chrome's default quota. RightPick still caps its library at 100 files / 50 MB of extracted text; this does not grant access to websites or arbitrary disk files. |
| `scripting` | Mounts the dashboard after a toolbar click and reconnects RightPick to already-open player tabs after extension startup or reload. |
| `activeTab` | Temporarily gives RightPick access to the selected tab after an explicit toolbar click. On other sites the floating dashboard does not read or transmit site content. |
| `https://kahoot.it/*` | Displays the dashboard and reads visible player question text and choices while RightPick is running. |
| `https://images-cdn.kahoot.it/*` | Retrieves a visible question image when the user enables image support. |
| `https://generativelanguage.googleapis.com/*` | Sends test prompts and enabled quiz requests directly to Gemini using the user's API key. |
| Optional OpenAI, Anthropic and OpenRouter hosts | Requested when the corresponding service is used. Only the selected provider receives a request. OpenRouter may route it onward under its own terms. |

All executable extension code ships in the source. The worker parses AI responses as data. It does not execute provider output as code. The project does not operate a relay or receive analytics.

Materials use the same trusted local storage as settings, with no added permissions. Only the extension-owned toolbar popup or token-bound setup frame can import, list or remove materials. The player script cannot read the library. Relevant passages go to the selected AI for analysis. Native provider search tools perform the web fallback; no broad search-engine host permissions or scraping are added. Material passages are excluded from those web-search requests. Returned web links are restricted to HTTP(S); Gemini suggestions are rendered in a sandbox without scripts.

Legacy credentials are encrypted on update. The browser profile retains a non-exportable AES-GCM key in IndexedDB. Copying only the extension files or settings does not transfer usable credentials to a different browser profile.
