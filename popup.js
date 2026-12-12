"use strict";

const $ = id => document.getElementById(id);
const fields = $("settingsFields");
const form = $("settingsForm");
const providerInput = $("provider");
const modelInput = $("model");
const keyInput = $("apiKey");
const keyStatus = $("keyStatus");
const feedback = $("feedback");
const power = $("toggleSolver");
const openSettings = $("openSettings");
const closeSettings = $("closeSettings");
const openKahoot = $("openKahoot");
const overviewModel = $("overviewModel");
const removeKey = $("removeKey");
const dataNotice = $("dataNotice");
const acceptDataNotice = $("acceptDataNotice");
const switches = ["autoClickSingle", "highlight", "vision", "stealth"];
const inline = window.top !== window;
const startsInSettings = inline || new URLSearchParams(location.search).get("view") === "settings";
const setupToken = inline ? location.hash.slice(1) : "";
if (inline) document.documentElement.classList.add("inline-setup");

let providers;
let profiles;
let savedModels = [];
let activeModel;
let provider;
let enabled = false;
let onKahoot = null;
let needsConsent = true;
let dirty = false;
let busy = false;
let testing = false;
let connectionVersion = 0;
let checkingTab = false;

function send(type, data = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...data, ...(inline && { token: setupToken }) }, response => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else if (!response?.ok) reject(new Error(response?.error || "RightPick’s service worker did not respond."));
      else resolve(response);
    });
  });
}

function show(element, message, level = "") {
  if (element.textContent !== message) element.textContent = message;
  element.dataset.level = level;
}

function materialRequest(type, data = {}) {
  return send(inline ? "INLINE_MATERIALS_" + type : type, data);
}

function renderMaterials(library) {
  $("allowMaterialExcerpts").checked = library.acceptsExcerpts === true;
  const total = library.files.reduce((sum, file) => sum + file.bytes, 0);
  $("materialsCount").textContent = library.files.length + "/100 · " + (total / 1048576).toFixed(1) + " MB";
  $("clearMaterials").hidden = !library.files.length;
  $("clearMaterials").textContent = "Remove all materials";
  delete $("clearMaterials").dataset.confirm;
  $("materialList").replaceChildren(...library.files.map(file => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = file.name + " · " + Math.ceil(file.bytes / 1000) + " KB";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove " + file.name);
    remove.addEventListener("click", () => changeMaterials("REMOVE_MATERIAL", { id: file.id }));
    row.append(label, remove);
    return row;
  }));
}

let materialBusy = false;
let materialImporting = false;
$("allowMaterialExcerpts").addEventListener("change", async event => {
  const checkbox = event.target;
  const allowed = checkbox.checked;
  checkbox.disabled = $("materialFiles").disabled = true;
  try {
    const { library } = await materialRequest("SET_MATERIAL_CONSENT", { acceptsExcerpts: allowed });
    renderMaterials(library);
    show($("materialStatus"), allowed ? "Passage analysis enabled · materials first" : "Passage analysis disabled · materials remain stored", "success");
  } catch (error) {
    checkbox.checked = !allowed;
    show($("materialStatus"), error.message, "error");
  } finally {
    checkbox.disabled = $("materialFiles").disabled = false;
  }
});
async function changeMaterials(type, data) {
  if (materialBusy || materialImporting) return;
  materialBusy = true;
  $("materialFiles").disabled = $("clearMaterials").disabled = true;
  show($("materialStatus"), "Saving materials…");
  try {
    const { library } = await materialRequest(type, data);
    renderMaterials(library);
    show($("materialStatus"), library.files.length ? "Saved locally · materials first, web if needed" : "No materials · web search will be used", "success");
  } catch (error) { show($("materialStatus"), error.message, "error"); }
  finally {
    materialBusy = false;
    $("materialFiles").disabled = $("clearMaterials").disabled = false;
    $("materialFiles").value = "";
  }
}

$("materialFiles").addEventListener("change", async event => {
  const chosen = [...event.target.files];
  if (!chosen.length || materialBusy || materialImporting) return;
  materialImporting = true;
  $("materialFiles").disabled = $("clearMaterials").disabled = true;
  let imported = 0;
  try {
    if (!$("allowMaterialExcerpts").checked) throw new Error("Allow passage analysis before attaching materials.");
    if (chosen.length > 100 || chosen.some(file => file.size > 50 * 1024 * 1024)) throw new Error("Select up to 100 files, each under 50 MB before text extraction.");
    for (const file of chosen) {
      show($("materialStatus"), "Reading " + file.name + "…");
      let text = /\.pdf$/i.test(file.name) ? await extractPdfMaterial(file, message => show($("materialStatus"), message)) :
        new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (/\.html?$/i.test(file.name)) {
        // Detached parser: do not insert imported markup into a live document.
        const template = document.createElement("template");
        template.innerHTML = text;
        const doc = template.content;
        doc.querySelectorAll("script,style,noscript,iframe,object,embed,svg,head").forEach(node => node.remove());
        doc.querySelectorAll("p,div,br,li,tr,h1,h2,h3,section").forEach(node => node.append(document.createTextNode("\n")));
        text = doc.textContent;
      }
      if (new TextEncoder().encode(text).length > 5 * 1024 * 1024) throw new Error(file.name + " exceeds 5 MB of extracted text.");
      // Save one extracted file per message: never transmit a 50-MB batch through runtime messaging.
      const { library } = await materialRequest("ADD_MATERIALS", { files: [{ name: file.name, text }], acceptsExcerpts: $("allowMaterialExcerpts").checked });
      renderMaterials(library);
      imported++;
    }
    show($("materialStatus"), imported + " document(s) saved locally · materials first", "success");
  } catch (error) {
    show($("materialStatus"), (imported ? imported + " document(s) saved. " : "") + error.message, "error");
  } finally {
    materialImporting = false;
    $("materialFiles").disabled = $("clearMaterials").disabled = false;
    event.target.value = "";
  }
});

$("clearMaterials").addEventListener("click", () => {
  if (!$("clearMaterials").dataset.confirm) {
    $("clearMaterials").dataset.confirm = "true";
    $("clearMaterials").textContent = "Confirm remove all";
    return;
  }
  void changeMaterials("CLEAR_MATERIALS", {});
});

async function loadMaterials() {
  try { renderMaterials((await materialRequest("GET_MATERIALS")).library); }
  catch (error) { show($("materialStatus"), error.message, "error"); }
}

async function updatePageStatus() {
  if (checkingTab || document.hidden || $("dashboard").hidden) return;
  checkingTab = true;
  try {
    const { page } = await send("GET_TAB_STATUS");
    onKahoot = page.onKahoot;
    show($("pageTitle"), page.onKahoot ? "You’re on Kahoot" : "Outside Kahoot", page.onKahoot ? "success" : "");
    show($("pageStatus"), page.status, page.level);
    show($("roundTiming"), page.timing || "");
  } catch (error) {
    onKahoot = null;
    show($("pageTitle"), "Kahoot status unavailable", "error");
    show($("pageStatus"), error.message, "error");
    show($("roundTiming"), "");
  } finally {
    checkingTab = false;
    renderPower();
  }
}

function renderPower() {
  const hasKey = Boolean(profiles?.[activeModel?.provider]?.hasKey);
  const canStart = onKahoot === true && hasKey && (!needsConsent || acceptDataNotice.checked);
  dataNotice.hidden = onKahoot !== true || !hasKey || !needsConsent;
  const showSiteLink = onKahoot === false && !enabled;
  power.hidden = showSiteLink;
  openKahoot.hidden = !showSiteLink;
  $("powerLabel").textContent = enabled ? "Stop" : "Start";
  power.dataset.running = String(enabled);
  power.disabled = !profiles || busy || (!enabled && !canStart);
  show($("solverStatus"), enabled ? "Running" : hasKey ? "Stopped" : "API key required", enabled ? "success" : "");
}

function showSettings(open, { focus = true } = {}) {
  $("dashboard").hidden = open;
  form.hidden = !open;
  openSettings.hidden = open;
  openSettings.setAttribute("aria-expanded", String(open));
  closeSettings.hidden = !open;
  show(feedback, "");
  if (!open) setKeyVisible(false);
  if (focus) (open ? closeSettings : openSettings).focus();
  document.documentElement.scrollTop = 0;
  if (!open) void updatePageStatus();
}

if (startsInSettings) showSettings(true, { focus: false });
openSettings.addEventListener("click", () => showSettings(true));
closeSettings.addEventListener("click", () => showSettings(false));
$("closePopup").addEventListener("click", () => window.close());

function setKeyVisible(visible) {
  keyInput.type = visible ? "text" : "password";
  $("toggleKey").textContent = visible ? "Hide" : "Show";
  $("toggleKey").setAttribute("aria-pressed", String(visible));
}

function resetKeyStatus() {
  connectionVersion += 1;
  const hasKey = Boolean(profiles[provider]?.hasKey);
  show(keyStatus, keyInput.value.trim() ? "Unsaved key" : hasKey ? "Key saved" : "No key");
  removeKey.hidden = !hasKey;
  removeKey.textContent = "Remove key";
  delete removeKey.dataset.confirm;
}

function renderProfile() {
  providerInput.value = provider;
  keyInput.value = "";
  keyInput.placeholder = profiles[provider].hasKey ? "Leave blank to keep saved key" : "Paste your API key";
  modelInput.value = profiles[provider].model;
  renderModelPresets();
  setKeyVisible(false);
  resetKeyStatus();
}

function renderModelPresets() {
  const presets = providers[provider].presets.map(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.label = label;
    return option;
  });
  $("modelPresets").replaceChildren(...presets);
}

function renderSettings(settings) {
  const connectionChanged = provider !== settings.provider ||
    profiles?.[settings.provider]?.hasKey !== settings.profiles[settings.provider].hasKey ||
    modelInput.value.trim() !== settings.profiles[settings.provider].model;
  profiles = settings.profiles;
  provider = settings.provider;
  enabled = settings.enabled;
  needsConsent = settings.needsConsent;
  renderSavedModels(settings.savedModels, { provider, model: profiles[provider].model });
  if (connectionChanged) renderProfile();
  const autoSubmit = $("autoClickSingle");
  autoSubmit.disabled = settings.autoSubmitAvailable !== true;
  $("autoClickLabel").textContent = autoSubmit.disabled ? "Auto-submit unavailable" : "Auto-click single-answer questions";
  for (const id of switches) $(id).checked = !$(id).disabled && settings[id] === true;
  renderPower();
}

function renderStats(stats) {
  $("solved").textContent = stats.solved;
  $("latency").textContent = stats.latency === null ? "—" : stats.latency + " ms";
}

function slotValue(slot) {
  return slot.provider + "|" + slot.model;
}

function renderSavedModels(slots, active) {
  savedModels = slots;
  activeModel = active;
  $("savedModelsCount").textContent = slots.length + " / 3";
  $("savedModelList").replaceChildren(...slots.map(slot => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = slot.model + " · " + providers[slot.provider].name;
    const action = document.createElement("button");
    action.type = "button";
    action.disabled = slotValue(slot) === slotValue(active);
    action.textContent = action.disabled ? "Active" : "Remove";
    if (!action.disabled) {
      action.setAttribute("aria-label", "Remove " + label.textContent);
      action.addEventListener("click", async () => {
        if (busy) return;
        busy = fields.disabled = true;
        try {
          const type = inline ? "REMOVE_INLINE_SAVED_MODEL" : "REMOVE_SAVED_MODEL";
          const result = await send(type, { slot });
          renderSavedModels(result.savedModels, activeModel);
          show(feedback, "Model removed", "success");
          modelInput.focus();
        } catch (error) {
          show(feedback, error.message, "error");
        } finally {
          busy = fields.disabled = false;
        }
      });
    }
    row.append(label, action);
    return row;
  }));
  if (inline) return;
  overviewModel.replaceChildren(...slots.map(slot => new Option(
    slot.model + " · " + providers[slot.provider].name, slotValue(slot)
  )), new Option("Manage saved models…", "manage"));
  overviewModel.value = slotValue(active);
  overviewModel.disabled = !slots.length;
}

overviewModel.addEventListener("change", async () => {
  if (busy) return;
  if (overviewModel.value === "manage") {
    overviewModel.value = slotValue(activeModel);
    showSettings(true);
    return;
  }
  const slot = savedModels.find(model => slotValue(model) === overviewModel.value);
  if (!slot) return;
  busy = overviewModel.disabled = true;
  renderPower();
  try {
    const { settings } = await send("SWITCH_SAVED_MODEL", { slot });
    dirty = false;
    renderSettings(settings);
    show(feedback, "Model switched", "success");
  } catch (error) {
    overviewModel.value = slotValue(activeModel);
    show(feedback, error.message, "error");
  } finally {
    busy = false;
    overviewModel.disabled = !savedModels.length;
    renderPower();
  }
});

async function allowProvider(id) {
  if (id === "gemini") return;
  const connection = providers[id];
  const allowed = await chrome.permissions.request({ origins: [connection.origin + "/*"] });
  if (!allowed) throw new Error("Allow access to " + connection.name + " to use this provider.");
}

$("toggleKey").addEventListener("click", () => setKeyVisible(keyInput.type === "password"));

providerInput.addEventListener("change", () => {
  $("providerAccess").hidden = true;
  provider = providerInput.value;
  dirty = true;
  renderProfile();
  show(feedback, "");
});

form.addEventListener("input", event => {
  dirty = true;
  show(feedback, "");
  if (event.target === keyInput || event.target === modelInput) resetKeyStatus();
});

$("providerAccess").addEventListener("click", event => {
  if (inline && event.isTrusted) {
    window.parent.postMessage({ rightpick: "setup-permission" }, "https://kahoot.it");
  }
});

$("saveKey").addEventListener("click", async event => {
  if (!event.isTrusted || busy || testing || !profiles) return;
  const apiKey = keyInput.value.trim();
  if (!apiKey) {
    show(keyStatus, "Paste an API key first", "error");
    keyInput.focus();
    return;
  }
  busy = fields.disabled = true;
  try {
    await persistProviderKey(provider, apiKey);
    show(keyStatus, "Key saved", "success");
  } catch (error) {
    show(keyStatus, error.message, "error");
  } finally {
    busy = fields.disabled = false;
    if (!inline) renderPower();
  }
});

removeKey.addEventListener("click", async event => {
  if (!event.isTrusted || busy || testing || !profiles?.[provider]?.hasKey) return;
  if (!removeKey.dataset.confirm) {
    removeKey.dataset.confirm = "true";
    removeKey.textContent = "Confirm remove";
    return;
  }
  busy = fields.disabled = true;
  try {
    const result = await send(inline ? "REMOVE_INLINE_KEY" : "REMOVE_PROVIDER_KEY", { provider });
    applyKeyState(result);
    show(keyStatus, "Key removed", "success");
  } catch (error) {
    show(keyStatus, error.message, "error");
  } finally {
    busy = fields.disabled = false;
    if (!inline) renderPower();
  }
});

$("testKey").addEventListener("click", async () => {
  if (testing || busy || !profiles) return;
  const { apiKey, model } = readConnection();
  const providerId = provider;
  const version = connectionVersion;
  if (!apiKey && !profiles[providerId].hasKey) {
    show(keyStatus, "Paste an API key first", "error");
    return;
  }
  testing = true;
  $("testKey").disabled = true;
  show(keyStatus, "Testing…");
  try {
    try {
      await allowProvider(providerId);
    } catch (error) {
      if (inline && providerId === provider) $("providerAccess").hidden = false;
      throw error;
    }
    const { latency, details } = await send(inline ? "TEST_INLINE_KEY" : "TEST_KEY", { provider: providerId, apiKey, model });
    if (version === connectionVersion) {
      show(keyStatus, "Connected · " + latency + " ms", "success");
      keyStatus.title = details || "Provider connection verified";
    }
  } catch (error) {
    if (version === connectionVersion) show(keyStatus, error.message, "error");
  } finally {
    testing = false;
    $("testKey").disabled = false;
  }
});

async function saveSetup() {
  if (busy || testing || !profiles) return;
  const { model, apiKey } = readConnection();
  const slot = { provider, model };
  busy = true;
  fields.disabled = true;
  let keySaved = false;
  try {
    if (apiKey) {
      await persistProviderKey(provider, apiKey);
      keySaved = true;
    }
    if (inline) {
      const result = await send("SAVE_INLINE_SETUP", slot);
      profiles = result.profiles;
      renderSavedModels(result.savedModels, { provider: result.provider, model: profiles[result.provider].model });
      renderProfile();
    } else {
      const preferences = Object.fromEntries(switches.filter(id => !$(id).disabled).map(id => [id, $(id).checked]));
      const { settings } = await send("SAVE_SETTINGS", { slot, preferences });
      renderSettings(settings);
    }
    dirty = false;
    const savedLabel = inline ? "model" : "settings";
    show(feedback, keySaved ? "Key and " + savedLabel + " saved" :
      (inline ? "Model saved" : "Settings saved"), "success");
  } catch (error) {
    show(feedback, (keySaved ? "Key saved. " : "") + error.message, "error");
  } finally {
    busy = false;
    fields.disabled = false;
    void loadMaterials();
    if (!inline) renderPower();
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  void saveSetup();
});

acceptDataNotice.addEventListener("change", renderPower);
power.addEventListener("click", async () => {
  if (busy || !profiles || power.disabled) return;
  busy = true;
  renderPower();
  try {
    if (!enabled) await allowProvider(activeModel.provider);
    const { settings } = await send(enabled ? "STOP_SOLVER" : "START_SOLVER", {
      acceptsDataNotice: acceptDataNotice.checked
    });
    renderSettings(settings);
    show(feedback, "");
    void updatePageStatus();
  } catch (error) {
    show(feedback, error.message, "error");
  } finally {
    busy = false;
    renderPower();
  }
});

$("reset").addEventListener("click", async () => {
  $("reset").disabled = true;
  try {
    const { stats } = await send("RESET_STATS");
    renderStats(stats);
  } catch (error) {
    show(feedback, error.message, "error");
  } finally {
    $("reset").disabled = false;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (inline) return;
  if (area === "session" && changes.stats?.newValue) renderStats(changes.stats.newValue);
  if (area === "local" && Object.hasOwn(changes, "settings") && profiles && !dirty && !busy) {
    void send("GET_POPUP").then(({ settings }) => {
      if (!dirty && !busy) renderSettings(settings);
    }, () => {});
  }
});

function readConnection() {
  return { apiKey: keyInput.value.trim(), model: modelInput.value.trim() };
}

function applyKeyState(result) {
  profiles = inline ? result.profiles : result.settings.profiles;
  if (!inline) {
    enabled = result.settings.enabled;
    needsConsent = result.settings.needsConsent;
  }
  keyInput.value = "";
  keyInput.placeholder = profiles[provider].hasKey ? "Leave blank to keep saved key" : "Paste your API key";
  setKeyVisible(false);
  resetKeyStatus();
}

async function persistProviderKey(id, apiKey) {
  const type = inline ? "SAVE_INLINE_KEY" : "SAVE_PROVIDER_KEY";
  const result = await send(type, { provider: id, apiKey });
  applyKeyState(result);
}

if (inline) {
  $("connectionTitle").textContent = "AI setup";
  $("save").textContent = "Save model and AI setup";
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      window.parent.postMessage({ rightpick: "setup-back" }, "https://kahoot.it");
    }
  });
  send("GET_INLINE_SETUP").then(result => {
    ({ providers, profiles, provider } = result);
    renderSavedModels(result.savedModels, { provider, model: profiles[provider].model });
    renderProfile();
    fields.disabled = false;
    void loadMaterials();
    window.parent.postMessage({ rightpick: "setup-ready" }, "https://kahoot.it");
    const resize = new ResizeObserver(() => {
      const height = Math.ceil(document.body.getBoundingClientRect().height) + 2;
      window.parent.postMessage({ rightpick: "setup-height", height }, "https://kahoot.it");
    });
    resize.observe(document.body);
  }, error => show(feedback, error.message, "error"));
} else send("GET_POPUP").then(result => {
  providers = result.providers;
  renderSettings(result.settings);
  renderStats(result.stats);
  fields.disabled = false;
  void loadMaterials();
  $("reset").disabled = false;
  void updatePageStatus();
  setInterval(updatePageStatus, 900);
}, error => show(feedback, error.message, "error"));
