(() => {
  "use strict";

  const release = chrome.runtime.getManifest().version;
  if (globalThis.rightPickDashboard?.release === release &&
      globalThis.rightPickDashboard.runtime === chrome.runtime) return;
  globalThis.rightPickDashboard = { release, runtime: chrome.runtime };

  const attribute = "data-functional-selector";
  const selector = name => "[" + attribute + '="' + name + '"]';
  const introSelector = selector("question-block-title");
  const questionSelector = selector("block-title") + "," + introSelector;
  const textSelector = selector("text-answer-input");
  const multiSelector = selector("multi-select-submit-button");
  const isQuestionIntro = () => /^\/getready\/?$/.test(location.pathname);
  const isAnswerScreen = () => /^\/gameblock\/?$/.test(location.pathname);
  const clickableChoiceSelector = "button, input[type=button], input[type=submit], [role=button], [role=radio]";
  const buttonSelector = clickableChoiceSelector + ", [role=checkbox]";
  const clickConfirmationMs = 1200;
  const answerSelector = [0, 1, 2, 3].map(index => selector("answer-" + index)).join(",");
  const headingSelector = "h1,h2,h3,h4,h5,h6,[role=heading]";
  const keyMissing = "API key required · open Settings → AI setup";
  const outline = "5px solid #00ff00";
  const outlines = new Map();

  let settings;
  let current;
  let handledChoice;
  let wasQuestionIntro = false;
  let preparedPrompt;
  let previewStage;
  let missingSince = null;
  let scanScheduled = false;
  let initializedByBroadcast = false;
  let toggling = false;
  let status = "Loading settings…";
  let statusLevel = "normal";
  let waitingFor;
  let lastTiming = "";

  const hud = document.createElement("div");
  const owner = crypto.randomUUID();
  document.documentElement.dataset.rightpickStatusOwner = owner;
  const shadow = hud.attachShadow({ mode: "closed" });
  function ui(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  const panel = ui("section", "panel glass");
  const panelBody = ui("div", "panel-body");
  const pill = ui("span", "status-pill glass");
  const dashboard = ui("div");
  const settingsView = ui("div", "settings-view");
  const preferences = ui("form", "preferences");
  const preferenceFields = ui("fieldset", "tile preference-fields");
  const panelTitle = ui("h2", "", "RightPick");
  const panelHeader = ui("header", "header");
  const panelBrand = ui("div", "brand");
  const panelMark = ui("img", "mark");
  panelMark.src = chrome.runtime.getURL("icon48.png");
  panelMark.alt = "";
  const panelName = ui("div");
  const panelSubtitle = ui("p", "subtitle", "Kahoot AI Answer Assistant");
  const panelActions = ui("div", "actions");
  const panelSite = ui("h3", "site", "You’re on Kahoot");
  const panelConnection = ui("section", "tile connection");
  const panelStatus = ui("p", "status");
  const panelTiming = ui("p", "timing");
  const panelSources = ui("details", "sources");
  panelSources.hidden = true;
  function renderSources(source) {
    panelSources.replaceChildren();
    panelSources.hidden = !source;
    panelSources.open = source?.kind === "web";
    if (panelSources.hidden) return;
    panelSources.append(ui("summary", "", source.kind === "materials" ? "From your materials" : source.kind === "model" ? "AI knowledge · not web-verified" : "Web sources"));
    if (source.note) panelSources.append(ui("p", "", source.note));
    for (const item of source.items) {
      if (source.kind === "materials") {
        panelSources.append(ui("p", "", item.title + " — “" + item.quote + "”"));
      } else {
        try {
          const url = new URL(item.url);
          if (!/^https?:$/.test(url.protocol)) continue;
          const link = ui("a", "", item.title);
          link.href = url.href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          panelSources.append(link, ui("br"));
        } catch { /* Ignore malformed citations. */ }
      }
    }
    if (source.searchSuggestions) {
      const suggestions = ui("iframe");
      suggestions.title = "Google Search suggestions";
      suggestions.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
      suggestions.style.cssText = "width:100%;height:110px;border:0";
      suggestions.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https:; base-uri \'none\'; form-action \'none\'">' + source.searchSuggestions;
      panelSources.append(suggestions);
    }
  }
  const panelHelp = ui("p", "help");
  const panelClose = ui("button", "close", "×");
  const panelSettings = ui("button", "", "Settings");
  const panelPower = ui("button", "power");
  const panelConsent = ui("label", "data-notice");
  const acceptDataNotice = ui("input");
  const panelHero = ui("section", "tile hero");
  const panelHeroHeader = ui("div", "hero-header");
  const panelPhase = ui("span", "phase", "Loading");
  const panelModel = ui("select", "glass-select active-model");
  const assistantTitle = ui("h3", "assistant-title", "Answer assistant");
  const lens = ui("div", "lens");
  const sessionHeader = ui("div", "session-header");
  const panelReset = ui("button", "reset", "Reset");
  const panelStats = ui("dl", "stats");
  const solvedCard = ui("div", "tile metric");
  const latencyCard = ui("div", "tile metric");
  const panelSolved = ui("dd", "", "—");
  const panelLatency = ui("dd", "", "—");
  const preferenceTitle = ui("h3", "", "Answer settings");
  const preferenceFeedback = ui("p", "feedback");
  const savePreferences = ui("button", "power", "Save preferences");
  const setupView = ui("section", "setup-view");
  const setupNote = ui("p", "help", "Loading AI setup…");
  const setupFallback = ui("button", "", "Open setup below toolbar");
  let setupFrame;
  let setupTimer;
  let setupVisit = 0;
  const extensionOrigin = chrome.runtime.getURL("").slice(0, -1);
  const switchLabels = [
    ["autoClickSingle", "Auto-submit unavailable"],
    ["highlight", "Highlight answers"],
    ["vision", "Include question images"],
    ["stealth", "Hide status pill and highlights"]
  ];
  const switches = Object.fromEntries(switchLabels.map(([key, text]) => {
    const field = ui("label", "switch-field", text);
    const input = ui("input");
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.disabled = key === "autoClickSingle";
    field.append(input);
    return [key, { field, input }];
  }));
  let settingPower = false;
  let switchingModel = false;
  let displayedSlots = "";
  let savingPreferences = false;
  let preferenceVisit = 0;
  let statsTimer;
  let statsPending = false;
  let statsRevision = 0;
  let priorFocus;

  panel.hidden = true;
  pill.setAttribute("role", "status");
  panelTitle.id = "rightpick-title";
  panel.setAttribute("aria-labelledby", panelTitle.id);
  panelMark.setAttribute("aria-hidden", "true");
  lens.setAttribute("aria-hidden", "true");
  panelStatus.setAttribute("role", "status");
  panelHelp.setAttribute("role", "status");
  acceptDataNotice.type = "checkbox";
  panelConsent.hidden = true;
  panelConsent.append(acceptDataNotice, ui("span", "",
    "Send questions, choices, enabled images and relevant material passages to your AI. If materials cannot support an answer, use provider web search (may cost extra)."));
  panelClose.type = panelSettings.type = panelPower.type = panelReset.type = "button";
  panelClose.setAttribute("aria-label", "Close RightPick dashboard");
  panelReset.setAttribute("aria-label", "Reset session stats");
  settingsView.id = "rightpick-settings";
  settingsView.hidden = true;
  panelSettings.setAttribute("aria-controls", settingsView.id);
  panelSettings.setAttribute("aria-expanded", "false");
  panelModel.setAttribute("aria-label", "Active AI model");
  preferenceFeedback.setAttribute("role", "status");
  savePreferences.type = "submit";
  setupFallback.type = "button";
  setupFallback.hidden = setupView.hidden = true;
  setupNote.setAttribute("role", "status");
  setupView.append(setupNote, setupFallback);
  preferenceFields.append(preferenceTitle, ...Object.values(switches).map(({ field }) => field));
  preferences.append(preferenceFields, savePreferences, preferenceFeedback);
  settingsView.append(setupView, preferences);
  panelName.append(panelTitle, panelSubtitle);
  panelBrand.append(panelMark, panelName);
  panelActions.append(panelSettings, panelClose);
  panelHeader.append(panelBrand, panelActions);
  panelHeroHeader.append(panelPhase, panelModel);
  panelHero.append(panelHeroHeader, assistantTitle, lens, panelConsent, panelPower);
  panelConnection.append(panelSite, panelStatus, panelTiming, panelSources);
  sessionHeader.append(ui("h3", "", "Session"), panelReset);
  solvedCard.append(ui("dt", "", "Questions solved"), panelSolved);
  latencyCard.append(ui("dt", "", "Last latency"), panelLatency);
  panelStats.append(solvedCard, latencyCard);
  dashboard.append(panelHero, panelHelp, panelConnection, sessionHeader, panelStats);
  panelBody.append(dashboard, settingsView);
  panel.append(panelHeader, panelBody);
  shadow.append(panel, pill);
  hud.style.cssText = "all:initial;position:fixed;inset:8px clamp(12px, calc(35vw - 220px), 224px) auto auto;z-index:2147483647;pointer-events:none;";
  const glassStyles = new CSSStyleSheet();
  glassStyles.replaceSync(`
    *, *::before { box-sizing: border-box; }
    [hidden], p:empty { display: none !important; }
    .glass {
      color: #151515;
      font: 600 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      background: linear-gradient(153deg, #ffffff30, transparent 50%, #ffffff13), #ffffff79;
      border: 1px solid #ffffff91;
      border-top-color: #ffffffe6;
      backdrop-filter: blur(12px) saturate(147%) brightness(1.14);
      box-shadow: inset 0 1px 2px #fffffff0, inset 0 -2px 4px #ffffff64, 0 9px 28px #0003;
      pointer-events: auto;
      overflow-wrap: anywhere;
    }
    .status-pill { position: fixed; inset: auto 14px 14px auto; max-width: min(390px, calc(100vw - 28px));
      padding: 8px 13px; border-radius: 999px; font-size: 12px; pointer-events: none; }
    .panel { display: flex; flex-direction: column; width: min(364px, calc(100vw - 24px));
      max-height: calc(100dvh - 20px); overflow: hidden; border-radius: 28px; padding: 15px; }
    .panel-body { min-height: 0; overflow: auto; overscroll-behavior-y: contain; scroll-padding-block: 8px; }
    .panel-body:focus-visible { outline: 2px solid #134997; outline-offset: -2px; border-radius: 16px; }
    .panel[data-view="settings"] .panel-body { margin-inline-end: -8px; padding-inline-end: 3px; }
    @media (forced-colors: none) {
      .panel-body::-webkit-scrollbar { width: 10px; height: 10px; }
      .panel-body::-webkit-scrollbar-track { background: #ffffff26; border: 2px solid transparent;
        background-clip: content-box; border-radius: 999px; }
      .panel-body::-webkit-scrollbar-thumb { background: #3b3b3bb8; border: 2px solid transparent;
        background-clip: content-box; border-radius: 999px; }
      .panel-body::-webkit-scrollbar-thumb:hover, .panel-body::-webkit-scrollbar-thumb:active {
        background-color: #242424e8;
      }
      .panel-body::-webkit-scrollbar-button { display: none; }
    }
    .header, .brand, .actions, .hero-header, .session-header {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .header { flex: none; margin-bottom: 13px; }
    .brand { min-width: 0; }
    .mark { display: block; width: 38px; height: 38px; flex: 0 0 38px; }
    h2, h3, p, dl, dd { margin: 0; }
    h2 { font-size: 23px; letter-spacing: -.045em; line-height: 1; }
    h3 { font-size: 13px; letter-spacing: -.015em; }
    .subtitle { color: #373737; font-size: 10px; line-height: 1.2; margin-top: 4px; }
    .actions { flex-shrink: 0; }
    .actions button { font-size: 11px; }
    .actions .close { padding: 0; min-width: 31px; min-height: 31px; font-size: 17px; line-height: 1; }
    .tile { border: 1px solid #ffffff94; border-top-color: #ffffffe8; border-radius: 19px;
      background: linear-gradient(150deg, #ffffff4a, #ffffff16 68%, #ffffff2b);
      box-shadow: inset 0 1px 2px #ffffff70, 0 3px 9px #0000000e; }
    .hero { overflow: hidden; position: relative; isolation: isolate; padding: 13px; border-radius: 22px; }
    .phase { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px;
      border: 1px solid #fff9; border-radius: 999px; background: #fff5; font-size: 11px; }
    .phase::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #646464; }
    .phase[data-running="true"]::before { background: #00854e; }
    .assistant-title { position: relative; font-size: 29px; line-height: .98; letter-spacing: -.055em;
      margin: 16px 0 17px; max-width: 6em; }
    .lens { position: absolute; z-index: -1; right: 9px; top: 43px; width: 44%; height: 97px;
      transform: rotate(-22deg); border-radius: 50%; border: 1px solid #fffe;
      background: radial-gradient(ellipse, #ffffff08 49%, #ffffff91 76%, #ffffffea 100%);
      box-shadow: inset 0 2px 13px #ffffffcc, inset 0 -3px 10px #ffffff65, 0 9px 18px #00000020; }
    .lens::before { content: ""; position: absolute; inset: 13px 15px; border-radius: inherit;
      box-shadow: inset 0 3px 10px #0000002d, 0 1px 2px #ffffffa0; }
    .connection { margin-top: 10px; padding: 10px 12px; }
    .site { display: inline-flex; align-items: center; gap: 6px; color: #03422a; font-size: 12px; }
    .site::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #00854e; }
    .status, .timing { margin-top: 2px; font-size: 11px; color: #303030; }
    .help { margin-top: 8px; font-size: 11px; }
    .session-header { margin: 10px 2px 6px; }
    .session-header .reset { min-height: 27px; font-size: 11px; padding-block: 2px; }
    .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-variant-numeric: tabular-nums; }
    .metric { display: flex; flex-direction: column-reverse; gap: 2px; padding: 9px 11px; border-radius: 15px; }
    .metric dt { color: #373737; font-size: 11px; }
    .metric dd { font-size: 23px; line-height: 1.1; letter-spacing: -.045em; }
    .settings-view, .preferences { display: grid; gap: 9px; }
    .preference-fields { display: grid; gap: 8px; margin: 0; min-width: 0; padding: 12px; }
    .glass-select { width: 100%; min-width: 0; min-height: 35px; padding: 4px 9px;
      border: 1px solid #fffb; border-radius: 10px; color: #171717; background: #fff8;
      font: inherit; cursor: pointer; }
    .active-model { width: min(69%, 230px); min-height: 28px; font-size: 11px; }
    .glass-select:focus-visible, input:focus-visible { outline: 2px solid #134997; outline-offset: 2px; }
    @supports (appearance: base-select) {
      .glass-select, .glass-select::picker(select) { appearance: base-select; }
      .glass-select::picker(select) { margin-block: 4px; padding: 3px; border: 1px solid #fffe; border-radius: 11px;
        background: #fffffff0; color: #171717; box-shadow: 0 5px 15px #0003; backdrop-filter: blur(16px); }
      .glass-select option { padding: 6px 8px; border-radius: 7px; }
      .glass-select option:checked, .glass-select option:hover { background: #1554a51b; }
    }
    .switch-field { display: flex; align-items: center; justify-content: space-between; gap: 9px; }
    .switch-field { min-height: 27px; font-size: 12px; cursor: pointer; }
    .switch-field + .switch-field { border-top: 1px solid #ffffff75; }
    .switch-field input { appearance: none; position: relative; margin: 0; width: 31px; height: 17px;
      flex: 0 0 31px; border: 1px solid #0005; border-radius: 999px; background: #2525253a; cursor: pointer; }
    .switch-field input::before { content: ""; position: absolute; top: 1px; left: 1px; width: 13px; height: 13px;
      border-radius: 50%; background: #fff; box-shadow: 0 1px 3px #0005; }
    .switch-field input:checked { background: #1554a5; }
    .switch-field input:checked::before { transform: translateX(14px); }
    .switch-field:has(input:disabled) { opacity: .66; cursor: default; }
    .feedback { margin-inline: 3px; font-size: 11px; }
    .setup-view { display: grid; gap: 8px; }
    .setup-view iframe { display: block; width: 100%; height: 376px; border: 0; border-radius: 17px; background: transparent; }
    [data-level="success"] { color: #06432c; }
    [data-level="error"] { color: #6e1724; }
    button { background: linear-gradient(#ffffff90, #ffffff45); color: #191919; font: inherit;
      border: 1px solid #ffffffa6; box-shadow: inset 0 1px #fff8; padding: 5px 11px;
      border-radius: 999px; min-width: 33px; min-height: 33px; cursor: pointer; }
    button:hover:not(:disabled) { filter: brightness(1.07); }
    button:disabled { opacity: .68; cursor: default; }
    button:focus-visible { outline: 2px solid #134997; outline-offset: 2px; }
    .power { width: 100%; min-height: 41px; color: #fff; text-shadow: 0 1px #0003;
      background: linear-gradient(#2c74d4, #1452a5); }
    .power[data-running="true"] { background: linear-gradient(#ac3d48, #832632); }
    .data-notice { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 10px; padding: 8px 9px;
      border: 1px solid #fffb; border-radius: 12px; background: #fff6; font-size: 11px; }
    .data-notice input { flex: none; margin: 2px 0 0; accent-color: #1554a5; }
    @media (prefers-reduced-transparency: reduce) {
      .glass { background: #f3f3f3; backdrop-filter: none; }
    }
    @media (forced-colors: active) {
      .switch-field input { appearance: auto; }
      .switch-field input::before { display: none; }
    }
    @media (max-width: 380px) {
      .mark { display: none; }
      .assistant-title { font-size: 25px; }
    }
  `);
  shadow.adoptedStyleSheets = [glassStyles];

  function fillPreferences(source) {
    if (!source) return;
    for (const [key, { field, input }] of Object.entries(switches)) {
      if (key === "autoClickSingle") {
        input.disabled = source.autoSubmitAvailable !== true;
        field.firstChild.nodeValue = input.disabled ? "Auto-submit unavailable" : "Auto-click single-answer questions";
      }
      input.checked = !input.disabled && source[key] === true;
    }
  }

  function showPreferences(open, { focus = true } = {}) {
    hideSetup();
    preferenceVisit += 1;
    panel.dataset.view = open ? "settings" : "dashboard";
    panelBody.tabIndex = open ? 0 : -1;
    if (open) {
      panelBody.setAttribute("role", "region");
      panelBody.setAttribute("aria-label", "RightPick settings");
    } else {
      panelBody.removeAttribute("role");
      panelBody.removeAttribute("aria-label");
    }
    settingsView.hidden = !open;
    dashboard.hidden = open;
    panelSettings.textContent = open ? "Back" : "Settings";
    panelSettings.setAttribute("aria-expanded", String(open));
    preferenceFeedback.textContent = "";
    if (open) {
      fillPreferences(settings);
      void openSetup();
    }
    preferenceFields.disabled = savePreferences.disabled = !settings || savingPreferences;
    panelBody.scrollTop = 0;
    if (focus) panelSettings.focus({ preventScroll: true });
  }

  function hideSetup() {
    setupVisit += 1;
    clearTimeout(setupTimer);
    setupView.hidden = true;
    setupFrame?.remove();
    setupFrame = undefined;
  }

  function showSetupFallback(message) {
    setupNote.textContent = message;
    setupNote.hidden = false;
    setupFallback.hidden = false;
  }

  async function openSetup() {
    const visit = ++setupVisit;
    setupNote.textContent = "Loading AI setup…";
    setupNote.hidden = false;
    setupFallback.hidden = true;
    setupView.hidden = false;
    try {
      const { token } = await send("CREATE_INLINE_SETUP");
      if (visit !== setupVisit) return;
      setupFrame = ui("iframe");
      setupFrame.title = "RightPick AI setup";
      setupFrame.referrerPolicy = "no-referrer";
      setupFrame.src = chrome.runtime.getURL("popup.html") + "#" + token;
      setupView.append(setupFrame);
      setupTimer = setTimeout(() => {
        setupFrame?.remove();
        setupFrame = undefined;
        showSetupFallback("This page blocked embedded setup. Open the toolbar setup without leaving this tab.");
      }, 2800);
    } catch (error) {
      if (visit === setupVisit) showSetupFallback(error.message);
    }
  }

  window.addEventListener("message", event => {
    if (!setupFrame || event.origin !== extensionOrigin || event.source !== setupFrame.contentWindow) return;
    if (event.data?.rightpick === "setup-ready") {
      clearTimeout(setupTimer);
      setupNote.hidden = true;
    } else if (event.data?.rightpick === "setup-permission") {
      void send("OPEN_NATIVE_SETUP").catch(error => showSetupFallback(error.message));
    } else if (event.data?.rightpick === "setup-back") {
      showPreferences(false);
    } else if (event.data?.rightpick === "setup-height" && Number.isInteger(event.data.height)) {
      setupFrame.style.height = Math.max(1, Math.min(4096, event.data.height)) + "px";
    }
  });

  function closePanel(restoreFocus = true) {
    panel.hidden = true;
    showPreferences(false, { focus: false });
    clearInterval(statsTimer);
    renderHud();
    if (restoreFocus && priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
  }

  function renderPanelStats({ solved, latency }) {
    panelSolved.textContent = String(solved);
    panelLatency.textContent = latency === null ? "—" : latency + " ms";
  }

  async function updatePanelStats() {
    if (panel.hidden || !settingsView.hidden || document.hidden || statsPending || panelReset.disabled) return;
    const revision = statsRevision;
    statsPending = true;
    try {
      const stats = await send("GET_PANEL_STATS");
      if (revision === statsRevision) renderPanelStats(stats);
    } catch {
      // The status and controls still work while session stats are unavailable.
    } finally {
      statsPending = false;
    }
  }

  panelClose.addEventListener("click", () => closePanel());
  window.addEventListener("pointerdown", event => {
    if (event.isTrusted && !panel.hidden && !event.composedPath().includes(hud)) closePanel(false);
  }, { capture: true, passive: true });
  panelSettings.addEventListener("click", event => {
    if (!event.isTrusted) return;
    showPreferences(settingsView.hidden);
  });
  panelModel.addEventListener("change", async event => {
    if (!event.isTrusted || switchingModel || !settings) return;
    if (panelModel.value === "manage") {
      renderModelSwitch();
      showPreferences(true);
      return;
    }
    const slot = settings.savedModels.find(model => modelValue(model) === panelModel.value);
    if (!slot) return;
    switchingModel = panelModel.disabled = true;
    panelHelp.textContent = "";
    try {
      const response = await send("SWITCH_SAVED_MODEL", { slot });
      if (modelValue(response.settings) !== modelValue(settings)) applySettings(response.settings, true);
    } catch (error) {
      panelHelp.textContent = error.message;
    } finally {
      switchingModel = false;
      renderHud();
    }
  });
  setupFallback.addEventListener("click", event => {
    if (!event.isTrusted) return;
    void send("OPEN_NATIVE_SETUP").catch(error => showSetupFallback(error.message));
  });
  preferences.addEventListener("input", () => {
    preferenceFeedback.textContent = "";
  });
  preferences.addEventListener("submit", async event => {
    event.preventDefault();
    if (!event.isTrusted || !settings || savingPreferences) return;
    const visit = preferenceVisit;
    const draft = Object.fromEntries(Object.entries(switches)
      .filter(([, { input }]) => !input.disabled)
      .map(([key, { input }]) => [key, input.checked]));
    savingPreferences = preferenceFields.disabled = savePreferences.disabled = true;
    try {
      const { settings: saved } = await send("SAVE_PANEL_PREFERENCES", { preferences: draft });
      if (visit === preferenceVisit) {
        fillPreferences(saved);
        preferenceFeedback.dataset.level = "success";
        preferenceFeedback.textContent = "Preferences saved.";
      }
    } catch (error) {
      if (visit === preferenceVisit) {
        preferenceFeedback.dataset.level = "error";
        preferenceFeedback.textContent = error.message;
      }
    } finally {
      savingPreferences = preferenceFields.disabled = savePreferences.disabled = false;
    }
  });
  panel.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (settingsView.hidden) closePanel();
    else showPreferences(false);
  });
  panelReset.addEventListener("click", async event => {
    if (!event.isTrusted || panelReset.disabled) return;
    statsRevision += 1;
    panelReset.disabled = true;
    try {
      renderPanelStats(await send("RESET_PANEL_STATS"));
    } catch (error) {
      panelHelp.textContent = error.message;
    } finally {
      panelReset.disabled = false;
    }
  });
  acceptDataNotice.addEventListener("change", renderHud);
  panelPower.addEventListener("click", async event => {
    if (!event.isTrusted || panelPower.disabled) return;
    settingPower = true;
    panelPower.disabled = true;
    panelHelp.textContent = "";
    try {
      const response = await send("SET_PANEL_RUNNING", {
        enabled: !settings.enabled,
        acceptsDataNotice: acceptDataNotice.checked
      });
      if (settings.enabled !== response.settings.enabled) applySettings(response.settings);
    } catch (error) {
      panelHelp.textContent = error.message;
    } finally {
      settingPower = false;
      renderHud();
    }
  });

  function modelValue({ provider, model }) {
    return provider + "|" + model;
  }

  function renderModelSwitch() {
    const slots = settings?.savedModels || [];
    const signature = slots.map(modelValue).join(" ");
    if (displayedSlots !== signature) {
      displayedSlots = signature;
      panelModel.replaceChildren(...slots.map(slot => new Option(
        slot.model + " · " + slot.provider, modelValue(slot)
      )), new Option("Manage saved models…", "manage"));
    }
    if (settings) panelModel.value = modelValue(settings);
    panelModel.disabled = !slots.length || switchingModel;
  }

  function renderHud() {
    if (document.documentElement.dataset.rightpickStatusOwner !== owner) return;
    pill.hidden = !settings || !panel.hidden || settings.stealth;
    if (panel.hidden && pill.hidden) {
      hud.remove();
      return;
    }
    if (!hud.isConnected) document.body.append(hud);
    const message = "RightPick: " + status;
    if (pill.textContent !== message) pill.textContent = message;
    if (pill.dataset.level !== statusLevel) pill.dataset.level = statusLevel;
    if (panel.hidden) return;
    const phase = settings ? (settings.enabled ? "Running" : "Stopped") : "Loading";
    if (panelPhase.textContent !== phase) panelPhase.textContent = phase;
    panelPhase.dataset.running = String(Boolean(settings?.enabled));
    renderModelSwitch();
    if (panelStatus.textContent !== status) panelStatus.textContent = status;
    if (panelStatus.dataset.level !== statusLevel) panelStatus.dataset.level = statusLevel;
    if (panelTiming.textContent !== lastTiming) panelTiming.textContent = lastTiming;
    const label = settings?.enabled ? "Stop" : "Start";
    if (panelPower.textContent !== label) panelPower.textContent = label;
    panelPower.dataset.running = String(Boolean(settings?.enabled));
    panelConsent.hidden = !settings?.hasKey || !settings.needsConsent;
    panelPower.disabled = !settings?.hasKey || settingPower ||
      (settings.needsConsent && !acceptDataNotice.checked);
  }

  function setStatus(message, level = "normal") {
    status = message;
    statusLevel = level;
    renderHud();
  }

  function send(type, data = {}) {
    return new Promise((resolve, reject) => {
      if (!chrome.runtime?.id) {
        reject(new Error("Extension reloaded. Refresh the Kahoot tab."));
        return;
      }
      chrome.runtime.sendMessage({ type, ...data }, response => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else if (!response?.ok) {
          const failure = new Error(response?.error || "Extension service worker did not respond.");
          failure.retryable = response?.retryable === true || /timed out|Failed to fetch|network|did not respond/i.test(failure.message);
          reject(failure);
        }
        else resolve(response);
      });
    });
  }

  function visible(element) {
    if (!element?.isConnected || !element.getClientRects().length ||
        element.closest("[hidden], [aria-hidden=true], [inert]")) return false;
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.visibility !== "collapse";
  }

  function findVisible(scope, query) {
    return [...scope.querySelectorAll(query)].find(visible);
  }

  function textOf(element) {
    return (element?.innerText || element?.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  }

  function accessibleLabel(element) {
    const ids = element.getAttribute("aria-labelledby")?.trim().split(/\s+/) || [];
    const labelledBy = ids.map(id => document.getElementById(id)?.textContent || "").join(" ").trim();
    return (labelledBy || element.getAttribute("aria-label") || textOf(element)).replace(/\s+/g, " ").trim();
  }

  function displayedChoice(option) {
    const caption = /^[A-F][.)]\s+\S/i;
    const visibleText = textOf(option.button);
    if (caption.test(visibleText)) return visibleText;
    const label = accessibleLabel(option.button);
    return caption.test(label) ? label : option.text;
  }

  function buttonFrom(marker) {
    return marker?.closest(buttonSelector) || marker?.querySelector(buttonSelector) || marker;
  }

  function readOptions() {
    const options = [0, 1, 2, 3].flatMap(index => {
      for (const marker of document.querySelectorAll(selector("answer-" + index))) {
        const button = buttonFrom(marker);
        if (!visible(button)) continue;
        const label = accessibleLabel(button).replace(/^[A-D][.)](?:\s+|$)/i, "");
        const text = label || textOf(marker).replace(/^[A-D][.)](?:\s+|$)/i, "") ||
          findVisible(marker, "img[alt]")?.alt.trim() || "";
        return [{ index, text, button }];
      }
      return [];
    });
    if (options.length >= 2 && options.every(option => option.text)) return options;

    const main = findVisible(document, "main,[role=main]");
    if (!main || !isAnswerScreen()) return options;
    const labeled = new Map();
    for (const button of main.querySelectorAll(buttonSelector)) {
      if (!visible(button)) continue;
      const match = /^([A-D])[.)]\s+(\S.*)$/i.exec(accessibleLabel(button));
      if (!match) continue;
      const index = match[1].toUpperCase().charCodeAt(0) - 65;
      if (labeled.has(index)) return options;
      labeled.set(index, { index, text: match[2], button });
    }
    if (labeled.size < Math.max(2, options.length) || !labeled.has(0) || !labeled.has(1)) return options;
    return Array.from(labeled.values()).sort((left, right) => left.index - right.index);
  }

  function isQuestionHeading(heading) {
    return visible(heading) && Boolean(textOf(heading)) &&
      !heading.closest(answerSelector + ",header,nav") &&
      !/^(?:get ready[.!…]*|question\s+\d+(?:\s+of\s+\d+)?|quiz(?:,\s*\d+\s+of\s+\d+)?|true or false|type answer)$/i.test(textOf(heading));
  }

  function findHeading(controls, onIntro) {
    if (onIntro) {
      const intro = [...document.querySelectorAll(introSelector)].find(element =>
        element.textContent.trim() && !element.closest("[hidden], [aria-hidden=true], [inert]"));
      if (intro) return intro;
    }
    const specified = findVisible(document, questionSelector);
    if (specified) return specified;

    if (!controls.length && (onIntro || isAnswerScreen())) {
      const main = findVisible(document, "main,[role=main]");
      const headings = [...(main || document.body).querySelectorAll(headingSelector)].filter(isQuestionHeading);
      return headings.findLast(heading => /^(?:\d+[.)]\s+)|[?？]$/.test(textOf(heading))) ||
        (main && headings.at(-1));
    }
    for (let scope = controls[0]?.parentElement; scope; scope = scope.parentElement) {
      if (!controls.every(control => scope.contains(control))) continue;
      const fallback = [...scope.querySelectorAll(headingSelector)].findLast(heading =>
        isQuestionHeading(heading) &&
        Boolean(heading.compareDocumentPosition(controls[0]) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
      if (fallback) return fallback;
    }
    return null;
  }

  function cdnImage(image) {
    if (!image || !visible(image) || image.closest(answerSelector)) return undefined;
    try {
      const url = new URL(image.currentSrc || image.src);
      return url.origin === "https://images-cdn.kahoot.it" ? url.href : undefined;
    } catch {
      return undefined;
    }
  }

  function findImage(heading, controls) {
    if (!settings.vision) return undefined;
    const obvious = [...document.querySelectorAll(
      "img[data-functional-selector*=question-image], [data-functional-selector*=question-image] img," +
      "img[data-functional-selector*=block-image], [data-functional-selector*=block-image] img"
    )].map(cdnImage).find(Boolean);
    if (obvious) return obvious;

    const anchor = heading || controls[0]?.parentElement;
    for (let area = anchor; area && area !== document.body; area = area.parentElement) {
      const urls = [...new Set([...area.querySelectorAll("img")].map(cdnImage).filter(Boolean))];
      if (urls.length === 1) return urls[0];
      if (urls.length > 1 || (heading && controls.length && controls.every(control => area.contains(control)))) break;
    }
    return undefined;
  }

  function readPrompt(controls = []) {
    const onIntro = isQuestionIntro();
    if (!onIntro && !isAnswerScreen()) return null;
    const heading = findHeading(controls, onIntro);
    const tabQuestion = /^(\d+[.)]\s+\S.*?)\s+[-–—]\s+Kahoot!?$/i.exec(document.title)?.[1];
    const introText = heading?.matches(introSelector) ? heading.textContent.replace(/\s+/g, " ").trim() : "";
    const question = textOf(heading) || introText || tabQuestion || "";
    const imageUrl = question || controls.length ? findImage(heading, controls) : undefined;
    if (!question && !imageUrl) return null;
    const numbered = /^(\d+)[.)]\s+/.exec(question);
    const key = question.replace(/^\d+[.)]\s+/, "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
    const imageKey = imageUrl ? new URL(imageUrl).pathname : "";
    const roundRoot = heading?.closest("[data-question-id],[data-block-id]") ||
      controls[0]?.closest("[data-question-id],[data-block-id]");
    const roundId = roundRoot?.dataset.questionId || roundRoot?.dataset.blockId || "";
    return { question, key, imageUrl, imageKey, number: numbered?.[1], roundId };
  }

  function readRound() {
    waitingFor = undefined;
    if (!isAnswerScreen()) return null;
    const textMarker = findVisible(document, textSelector);
    const input = textMarker?.matches("input,textarea") ? textMarker :
      textMarker && findVisible(textMarker, "input,textarea");
    const options = input ? [] : readOptions();
    if (!input && (options.length < 2 || options.some(option => !option.text))) {
      if (options.length >= 2) waitingFor = "Answer text is hidden. The host can show questions and answers on player devices.";
      else waitingFor = "Waiting for answer buttons…";
      return null;
    }

    const multi = !input && (findVisible(document, multiSelector) ||
      options.some(option => option.button.matches("[role=checkbox], input[type=checkbox]")));
    const kind = input ? "text" : multi ? "multi" : "choice";
    const controls = input ? [input] : options.map(option => option.button);
    const prompt = readPrompt(controls);
    if (!prompt) {
      waitingFor = "Waiting for the question to appear on this device.";
      return null;
    }

    const choices = options.map(({ index, text }) => ({ index, text }));
    const signature = JSON.stringify([prompt.roundId, kind, prompt.question, choices, prompt.imageKey]);
    return { signature, kind, prompt, choices, options, input };
  }

  function clearOutlines(keep = []) {
    for (const [element, previous] of outlines) {
      if (keep.includes(element)) continue;
      if (element.style.getPropertyPriority("outline") === "important" &&
          element.style.outlineColor === "rgb(0, 255, 0)" &&
          element.style.outlineWidth === "5px" && element.style.outlineStyle === "solid") {
        element.style.removeProperty("outline");
        for (const [property, value, priority] of previous) element.style.setProperty(property, value, priority);
      }
      outlines.delete(element);
    }
  }

  function paintAnswer(snapshot, answer) {
    const targets = settings.highlight && !settings.stealth && answer ?
      snapshot.input ? [snapshot.input] :
        snapshot.options.filter(option => answer.indices?.includes(option.index)).map(option => option.button) : [];
    clearOutlines(targets);
    for (const element of targets) {
      if (outlines.has(element)) continue;
      const previous = ["outline-width", "outline-style", "outline-color"].map(property =>
        [property, element.style.getPropertyValue(property), element.style.getPropertyPriority(property)]
      ).filter(([, value]) => value);
      element.style.setProperty("outline", outline, "important");
      outlines.set(element, previous);
    }
  }

  function verifyRound(round) {
    if (!settings.enabled || current !== round) return null;
    const snapshot = readRound();
    return snapshot?.signature === round.signature ? snapshot : null;
  }

  function visiblePoint(button) {
    const bounds = button.getBoundingClientRect();
    const left = Math.max(0, bounds.left);
    const right = Math.min(innerWidth, bounds.right);
    const top = Math.max(0, bounds.top);
    const bottom = Math.min(innerHeight, bounds.bottom);
    if (left >= right || top >= bottom) return null;
    for (const x of [0.5, 0.2, 0.8]) {
      for (const y of [0.5, 0.2, 0.8]) {
        const clientX = left + (right - left) * x;
        const clientY = top + (bottom - top) * y;
        if (button.contains(document.elementFromPoint(clientX, clientY))) return { clientX, clientY };
      }
    }
    return null;
  }

  function sendChoiceGesture(button, point) {
    const mouse = { ...point, view: window, bubbles: true, composed: true, cancelable: true, button: 0, detail: 1 };
    const pointer = { ...mouse, pointerId: 1, pointerType: "mouse", isPrimary: true };
    const canContinue = () => isAnswerScreen() && visible(button) &&
      !button.closest(":disabled, [aria-disabled=true], [inert]");
    const send = (type, EventClass, options, buttons) =>
      canContinue() && button.dispatchEvent(new EventClass(type, { ...options, buttons }));

    // Some controls track the press and release before handling activation.
    // A canceled pointer press suppresses the compatibility mouse events.
    const mouseEvents = send("pointerdown", PointerEvent, pointer, 1);
    if (mouseEvents) send("mousedown", MouseEvent, mouse, 1);
    send("pointerup", PointerEvent, pointer, 0);
    if (mouseEvents) send("mouseup", MouseEvent, mouse, 0);
    send("click", PointerEvent, pointer, 0);
  }

  function clickSuggestedChoice(snapshot, answer) {
    if (settings.autoSubmitAvailable !== true || snapshot.kind !== "choice" || answer.indices?.length !== 1) return "";
    if (!settings.autoClickSingle) return "Auto-click off";
    if (settingPower) return "Auto-click paused";
    if (document.visibilityState !== "visible") return "Auto-click skipped: tab hidden";
    if (handledChoice === snapshot.signature) return "Answer already clicked";

    const button = snapshot.options.find(option => option.index === answer.indices[0])?.button;
    if (!visible(button) || !button.matches(clickableChoiceSelector) ||
        button.closest(":disabled, [aria-disabled=true], [inert]")) return "Auto-click skipped: choice unavailable";

    const point = visiblePoint(button);
    if (!point) return "Auto-click skipped: choice covered or off-screen";
    handledChoice = snapshot.signature;
    sendChoiceGesture(button, point);
    return null;
  }

  document.addEventListener("click", event => {
    if (!event.isTrusted || !settings?.enabled || !isAnswerScreen()) return;
    const snapshot = readRound();
    if (snapshot?.kind === "choice" && snapshot.options.some(option => option.button.contains(event.target))) {
      handledChoice = snapshot.signature;
    }
  }, true);

  function samePrompt(earlier, later) {
    if (!earlier || !later || earlier.key !== later.key || earlier.imageKey !== later.imageKey) return false;
    if (earlier.number && later.number) return earlier.number === later.number;
    return !earlier.roundId || !later.roundId || earlier.roundId === later.roundId;
  }

  function preparePreview(prompt) {
    preparedPrompt = prompt;
    // These prompts depend on the choices. Prepare references and images locally.
    if (!prompt.question || /\b(?:which of (?:the following|these)|select all|(?:all|none) of the above|except)\b/i.test(prompt.question)) {
      void send("PREPARE_QUESTION", { question: prompt.question, imageUrl: prompt.imageUrl }).catch(() => {});
      return;
    }
    const stage = { prompt, settled: false };
    previewStage = stage;
    stage.result = send("SOLVE_QUESTION", {
      kind: "preview", question: prompt.question, options: [], imageUrl: prompt.imageUrl
    }).catch(() => null).then(result => {
      stage.settled = true;
      return result;
    });
  }

  function matchPreview(snapshot, result) {
    if (!result?.answer?.text) return null;
    const key = text => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
    const labels = new Set((result.answer.alternatives || [result.answer.text]).map(key));
    const matches = snapshot.choices.filter(choice => labels.has(key(choice.text)));
    if (matches.length !== 1) return null;
    return { ...result, answer: { indices: [matches[0].index] }, previewMatch: true };
  }

  async function resolveRound(snapshot, force) {
    const solveWithChoices = () => send("SOLVE_QUESTION", {
      kind: snapshot.kind, question: snapshot.prompt.question, options: snapshot.choices,
      imageUrl: snapshot.prompt.imageUrl, fresh: force
    });
    const stage = previewStage;
    if (force || snapshot.kind !== "choice" || !samePrompt(stage?.prompt, snapshot.prompt)) return solveWithChoices();

    const match = stage.result.then(result => matchPreview(snapshot, result));
    let timer;
    const early = stage.settled ? await match : await Promise.race([
      match, new Promise(resolve => { timer = setTimeout(() => resolve(null), 1000); })
    ]);
    clearTimeout(timer);
    if (early) return early;
    if (stage.settled) return solveWithChoices();

    // A slow preview can still win while the request with choices is in flight.
    const lateMatch = match.then(result => {
      if (!result) throw new Error("Preview needs the answer choices.");
      return result;
    });
    try {
      return await Promise.any([solveWithChoices(), lateMatch]);
    } catch (error) {
      throw error.errors[0];
    }
  }

  async function solve(round, snapshot, force) {
    round.pending = true;
    round.attempts = (round.attempts || 0) + 1;
    round.retryAt = null;
    setStatus("Solving…");
    try {
      const result = await resolveRound(snapshot, force);
      const live = verifyRound(round);
      if (!live) return;
      const elapsed = Math.round(performance.now() - round.choicesAt);
      lastTiming = (result.previewMatch ? "Preview matched " : "") + elapsed + " ms after answer controls appeared";
      if (!result.answer) {
        setStatus("No supported answer found");
        return;
      }
      round.answer = result.answer;
      paintAnswer(live, round.answer);
      const label = result.answer.indices?.map(index => displayedChoice(
        live.options.find(option => option.index === index)
      )).join(", ");
      if (!round.counted) {
        round.counted = true;
        void send("RECORD_SOLVED_ANSWER", { epoch: result.epoch, latency: result.latency }).catch(() => {});
      }
      renderSources(result.source);
      round.suggestion = label || result.answer.text;
      const clickNote = round.clickSentAt === undefined ? clickSuggestedChoice(live, round.answer) : null;
      if (clickNote === null) {
        round.clickSentAt ??= performance.now();
        setStatus("Click sent: " + round.suggestion + " · waiting for Kahoot");
      } else {
        const source = result.source?.kind === "materials" ? "your materials" :
          result.source?.kind === "model" ? "AI knowledge (unverified)" : "web";
        setStatus("Suggested answer: " + round.suggestion + " · " + source + (clickNote ? " · " + clickNote : ""), "success");
      }
    } catch (error) {
      if (verifyRound(round)) {
        if (error.retryable && round.attempts < 2) {
          round.retryAt = performance.now() + 600;
          setStatus("Temporary provider error · retrying…");
        } else setStatus(error.message, "error");
      }
    } finally {
      round.pending = false;
    }
  }

  function scan(force = false) {
    if (!settings?.enabled || !settings.hasKey) return;

    const onIntro = isQuestionIntro();
    if (onIntro && !wasQuestionIntro) {
      handledChoice = undefined;
      current = undefined;
      preparedPrompt = undefined;
      previewStage = undefined;
      lastTiming = "";
      renderSources(null);
      clearOutlines();
    }
    wasQuestionIntro = onIntro;

    const snapshot = readRound();
    if (!snapshot) {
      missingSince ??= performance.now();
      if (location.pathname === "/answer/sent" && current &&
          !current.submitted && current.answer) {
        current.submitted = true;
        clearOutlines();
        setStatus("Kahoot confirmed the answer", "success");
      }
      const preview = readPrompt();
      const sameQuestion = current && preview && samePrompt(current.prompt, preview);
      if (preview && !sameQuestion && !samePrompt(preparedPrompt, preview) &&
          !waitingFor?.startsWith("Answer text is hidden")) preparePreview(preview);
      if (performance.now() - missingSince >= 250 && current && !sameQuestion) {
        current = undefined;
        clearOutlines();
        if (status !== "Kahoot confirmed the answer") setStatus("Ready");
      }
      if (preview?.question && !sameQuestion &&
          !waitingFor) setStatus(previewStage && !previewStage.settled ? "Analyzing question preview…" : "Waiting for answer controls…");
      else if (waitingFor && status !== waitingFor) setStatus(waitingFor);
      else if (force && !waitingFor) setStatus("No supported question is visible.");
      else if (!waitingFor && /^(Analyzing question preview|Waiting for|Answer text is hidden)/.test(status)) setStatus("Ready");
      return;
    }

    missingSince = null;
    if (snapshot.signature !== current?.signature) {
      renderSources(null);
      clearOutlines();
      current = { signature: snapshot.signature, prompt: snapshot.prompt, choicesAt: performance.now(),
        pending: false, submitted: false, answer: null };
    } else if (current.pending || !force) {
      if (current.clickSentAt !== undefined && !current.clickUnconfirmed &&
          performance.now() - current.clickSentAt >= clickConfirmationMs) {
        current.clickUnconfirmed = true;
        setStatus("Click unconfirmed · select manually: " + current.suggestion);
      }
      if (current.answer && !current.submitted) paintAnswer(snapshot, current.answer);
      if (current.pending || current.answer || !current.retryAt || performance.now() < current.retryAt) return;
    }
    void solve(current, snapshot, force);
  }

  function scheduleScan() {
    if (scanScheduled || !settings?.enabled) return;
    scanScheduled = true;
    queueMicrotask(() => {
      scanScheduled = false;
      scan();
    });
  }

  function applySettings(next, connectionChanged = false) {
    const previous = settings;
    settings = next;
    if (!previous && !settingsView.hidden) {
      fillPreferences(settings);
      preferenceFields.disabled = savePreferences.disabled = false;
    }
    if (!next.enabled || !next.hasKey || connectionChanged) {
      preparedPrompt = undefined;
      previewStage = undefined;
      renderSources(null);
      if (!current?.submitted) current = undefined;
      else current.answer = null;
      clearOutlines();
    }
    if (next.stealth || !next.highlight) clearOutlines();
    if (!next.hasKey) setStatus(keyMissing);
    else if (!next.enabled) setStatus("Stopped");
    else if (!previous?.hasKey || !previous.enabled || connectionChanged) setStatus("Ready");
    else renderHud();
    scheduleScan();
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === "RIGHTPICK_DASHBOARD" && message.release === release &&
        document.documentElement.dataset.rightpickStatusOwner === owner) {
      if (panel.hidden) {
        priorFocus = document.activeElement;
        panel.hidden = false;
        panelHelp.textContent = "";
        renderHud();
        panelClose.focus({ preventScroll: true });
        void updatePanelStats();
        statsTimer = setInterval(updatePanelStats, 1800);
      } else {
        closePanel();
      }
      respond({ handled: true });
      return;
    }
    if (message?.type === "RIGHTPICK_STATUS" && message.release === release &&
        document.documentElement.dataset.rightpickStatusOwner === owner) {
      respond({ status: status === "Ready" ? "Ready · waiting for the next question" : status,
        level: statusLevel, timing: lastTiming });
      return;
    }
    if (message?.type !== "SETTINGS_CHANGED") return;
    initializedByBroadcast = true;
    applySettings(message.settings, message.connectionChanged);
  });
  send("GET_SETTINGS").then(
    response => { if (!initializedByBroadcast) applySettings(response.settings); },
    error => { if (!settings) setStatus(error.message, "error"); }
  );

  function hideLegacyHud() {
    for (const node of document.body.querySelectorAll(":scope > div[style*='2147483647']")) {
      if (node === hud) continue;
      const root = chrome.dom?.openOrClosedShadowRoot(node);
      const badge = root?.firstElementChild;
      const legacyBadge = badge?.matches("span[role=status]") && /^(RightPick|Roundlight): /.test(badge.textContent);
      const rightPickPanel = root?.querySelector('section[aria-labelledby="rightpick-title"] #rightpick-title');
      if (legacyBadge || rightPickPanel?.textContent === "RightPick") {
        node.style.setProperty("display", "none", "important");
      }
    }
  }

  hideLegacyHud();
  const observer = new MutationObserver(records => {
    if (records.some(record => record.target === document.body && record.addedNodes.length)) hideLegacyHud();
    scheduleScan();
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [attribute, "hidden", "aria-hidden", "aria-label", "aria-labelledby",
      "disabled", "aria-disabled", "src", "srcset"]
  });
  observer.observe(document.head, { subtree: true, childList: true, characterData: true });
  const poll = setInterval(() => {
    if (!chrome.runtime?.id || document.documentElement.dataset.rightpickStatusOwner !== owner) {
      observer.disconnect();
      clearInterval(poll);
      clearInterval(statsTimer);
      clearOutlines();
      hud.remove();
    } else {
      scan();
    }
  }, 250);

  window.addEventListener("keydown", event => {
    if (!event.isTrusted || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.repeat || !["KeyK", "KeyS"].includes(event.code)) return;
    event.preventDefault();
    if (event.code === "KeyK") {
      if (settings && !settings.hasKey) setStatus(keyMissing);
      else if (settings && !settings.enabled) setStatus("Stopped · use Start in the RightPick dashboard");
      else scan(true);
      return;
    }
    if (toggling) return;
    toggling = true;
    send("TOGGLE_SETTING", { key: "stealth" }).then(
      response => {
        applySettings(response.settings);
        if (!current && settings.enabled && settings.hasKey) {
          setStatus("Ready");
        }
      },
      error => setStatus(error.message, "error")
    ).finally(() => { toggling = false; });
  }, true);
})();
