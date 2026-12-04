"use strict";

(() => {
  if (globalThis.rightPickPageGlass) return;
  globalThis.rightPickPageGlass = true;

  const hostId = "rightpick-glass-" + chrome.runtime.id;
  let host;

  async function send(type) {
    const response = await chrome.runtime.sendMessage({ type });
    if (!response?.ok) throw new Error(response?.error || "RightPick did not respond.");
    return response;
  }

  function close() {
    host?.remove();
    host = undefined;
  }

  function togglePanel({ markup, css, icon }) {
    if (host?.isConnected) {
      close();
      return;
    }
    // This HTML and CSS come from the extension package, never the active website.
    const template = new DOMParser().parseFromString(markup, "text/html");
    const surface = document.createElement("section");
    surface.className = "surface over-page";
    surface.style.setProperty("--rightpick-mark", 'url("data:image/png;base64,' + icon + '")');
    surface.setAttribute("aria-label", "RightPick dashboard");
    const main = template.querySelector("main");
    template.getElementById("settingsForm").remove();
    surface.append(document.importNode(template.querySelector(".header"), true), document.importNode(main, true));

    const $ = id => surface.querySelector("#" + id);
    const settingsButton = $("openSettings");
    settingsButton.removeAttribute("aria-controls");
    settingsButton.removeAttribute("aria-expanded");
    $("closeSettings").remove();
    $("dataNotice").remove();
    const model = document.createElement("button");
    model.className = "active-model model-shortcut";
    model.type = "button";
    model.disabled = true;
    model.setAttribute("aria-label", "Open saved AI models");
    $("overviewModel").replaceWith(model);
    $("pageTitle").textContent = "Outside Kahoot";
    $("pageStatus").textContent = "Open a kahoot.it player tab to connect.";

    const power = $("toggleSolver");
    const reset = $("reset");
    const feedback = $("feedback");
    power.hidden = true;
    $("openKahoot").hidden = false;

    function renderStatus(settings) {
      const badge = $("solverStatus");
      badge.textContent = settings.enabled ? "Running" : settings.hasKey ? "Stopped" : "API key required";
      badge.dataset.level = settings.enabled ? "success" : "";
      $("powerLabel").textContent = "Stop";
      power.dataset.running = "true";
      power.hidden = !settings.enabled;
      power.disabled = !settings.enabled;
      $("openKahoot").hidden = settings.enabled;
    }

    function renderStats(stats) {
      $("solved").textContent = stats.solved;
      $("latency").textContent = stats.latency === null ? "—" : stats.latency + " ms";
      reset.disabled = false;
    }

    const showError = error => {
      feedback.textContent = error.message;
      feedback.dataset.level = "error";
    };

    function buttonAction(button, action) {
      button.addEventListener("click", async event => {
        if (!event.isTrusted || button.disabled) return;
        button.disabled = true;
        feedback.textContent = "";
        try {
          await action();
        } catch (error) {
          showError(error);
        } finally {
          button.disabled = false;
        }
      });
    }

    buttonAction(settingsButton, async () => {
      await send("PAGE_GLASS_SETTINGS");
      close();
    });
    buttonAction(model, async () => {
      await send("PAGE_GLASS_MODELS");
      close();
    });
    buttonAction(power, async () => renderStatus((await send("PAGE_GLASS_STOP")).status));
    buttonAction(reset, async () => renderStats((await send("PAGE_GLASS_RESET")).stats));
    $("closePopup").addEventListener("click", event => { if (event.isTrusted) close(); });
    surface.addEventListener("keydown", event => {
      if (event.isTrusted && event.key === "Escape") close();
    });

    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.getElementById(hostId)?.remove();
    host = document.createElement("div");
    host.id = hostId;
    host.style.cssText = "all:initial!important;position:fixed!important;" +
      "inset:8px clamp(12px,calc(35vw - 220px),224px) auto auto!important;" +
      "display:block!important;z-index:2147483647!important;pointer-events:none!important;";
    const root = host.attachShadow({ mode: "closed" });
    root.adoptedStyleSheets = [sheet];
    root.append(surface);
    document.documentElement.append(host);
    settingsButton.focus({ preventScroll: true });

    void send("PAGE_GLASS_READ").then(({ status, stats, modelLabel }) => {
      model.textContent = model.title = modelLabel;
      model.disabled = false;
      renderStatus(status);
      renderStats(stats);
    }, showError);
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== "RIGHTPICK_PAGE_GLASS" || sender.id !== chrome.runtime.id || sender.tab) return;
    togglePanel(message);
    respond({ handled: true });
  });
})();
