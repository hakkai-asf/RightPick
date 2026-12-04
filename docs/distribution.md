# Distribution and release assets

RightPick was created by Harry Lagto (Hakkai). The public repository provides the MIT-licensed source, browser-extension icons, documentation and unpacked installation launchers for Windows, macOS and Linux.

## Chrome Web Store status

RightPick is not listed in the Chrome Web Store. Kahoot expressly covers live answer-suggestion extensions in its prohibition, and Chrome's Developer Agreement bars knowingly violating another service's terms. Private and unlisted Store entries follow the same review rules. [Kahoot guidance](https://support.kahoot.com/hc/en-us/articles/40016051967261-Can-I-cheat-on-Kahoot-Hacks-bots-and-how-hosts-keep-games-fair) · [Chrome Developer Agreement](https://developer.chrome.com/docs/webstore/program-policies/terms) · [Store visibility](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)

Any future Store build would need a permitted product scope, accurate listing and privacy declarations, and a reviewer-accessible test setup. Each supported AI provider's terms must match the audience, regions and data handling of the final build. [Gemini API terms](https://aistudio.google.com/docs/terms) · [Publishing guide](https://developer.chrome.com/docs/webstore/publish)

## Build and artwork

| File | Description |
| --- | --- |
| [Dashboard](images/dashboard.png) | 1280×800 preview rendered from the popup UI with sample state. |
| [Settings](images/settings.png) | 1280×800 preview rendered from the popup UI with a blank key. |
| [Small promotional tile](images/promo.png) | 440×280 PNG. |
| [Marquee artwork](images/marquee.png) | 1400×560 PNG. |
| [Extension icon](../icon128.png) | 128×128 PNG with transparent padding. |

`python scripts/package.py` builds the unpacked ZIP. The `--store` option creates a runtime-only package for review. Package formatting alone does not establish eligibility for a listing. [Privacy notice](../PRIVACY.md) · [Permissions](permissions.md) · [Release notes](../RELEASE.md)
