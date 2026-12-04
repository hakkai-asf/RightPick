# RightPick privacy notice

RightPick is an independent browser extension created by Harry Lagto (Hakkai). It is not affiliated with or endorsed by Kahoot! AS or any of the AI providers it supports.

Last updated December 4, 2026.

## What RightPick uses

- When you acknowledge the data notice and start RightPick, it reads visible question text and answer choices on the Kahoot player page. If question images are enabled, it can also fetch a question image from the Kahoot image CDN.
- It sends the question, choices, and optional image over HTTPS to the selected AI service. An early question and its later version with choices may result in two requests. The **Test key** button sends a short test prompt, with no quiz content.
- The key is sent only to its provider as request authentication. RightPick encrypts saved provider keys using AES-GCM. A non-exportable encryption key stays in the extension's IndexedDB, and encrypted credentials, model selections, preferences and data-notice acknowledgment stay in local extension storage. Protection is tied to the browser profile. Use a dedicated API key and limit its quota where your provider allows.
- Answer counts and timings are held in session storage. RightPick does not persist quiz questions or answers, collect analytics, use a relay run by the developer, or forward your key to other providers. There is no account or sync service run by RightPick.
- On other websites, clicking RightPick gives it temporary access to display the glass dashboard in that tab. The panel does not read or send the website's content. Provider keys can be entered in the browser-owned popup outside Kahoot.

## Sharing and retention

RightPick uses the quiz content and API credential to generate suggestions or test the selected provider connection. The extension sends them directly to the selected provider over HTTPS. When images are enabled, it may retrieve the question image from Kahoot's image CDN before forwarding the image to the provider. RightPick does not sell data or use it for advertising, profiling, or tracking.

Local settings and saved credentials stay in the browser profile until you remove them or uninstall the extension. The extension encrypts keys from earlier builds after updating. Encryption is not an operating-system credential vault and does not protect a compromised browser profile or old backups. Session counters are cleared when the browser session ends. RightPick keeps quiz content and generated answers only temporarily to display suggestions. Providers may retain requests under their own terms and account settings.

## Providers

Your provider handles requests under its own privacy and retention terms. OpenRouter can route a request to another model provider. Check the policy and data controls for the account you use before sending data.

Avoid sending student names, identifiers, or other personal information in questions or images. Gemini's API terms restrict clients likely to be accessed by minors.

[Google Gemini API terms](https://ai.google.dev/gemini-api/terms) · [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data) · [Anthropic privacy center](https://privacy.claude.com/) · [OpenRouter data collection](https://openrouter.ai/docs/guides/privacy/data-collection)

## Your controls

**Stop** cancels pending extension requests and keeps RightPick from sending new quiz requests. It cannot retract a request a provider already received. Turn off **Include question images** to send text only. Use **Remove key** beside the selected provider to delete the local key or remove RightPick to clear all its locally stored settings. To invalidate a key itself, revoke it in your provider account. **Reset** clears the session counters.

For privacy questions, contact the maintainer through [RightPick on GitHub](https://github.com/hakkai-asf/RightPick/issues). Issues are public. Keep API keys and private quiz content out of reports.
