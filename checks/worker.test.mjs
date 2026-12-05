import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const origin = "chrome-extension://rightpick-fixture";
const popup = { id: "fixture", url: origin + "/popup.html" };
const player = { id: "fixture", url: "https://kahoot.it/gameblock", tab: { id: 9, url: "https://kahoot.it/gameblock" }, frameId: 0 };
const dummyKey = "fixture-value-not-a-real-key";
const question = {
  type: "SOLVE_QUESTION",
  kind: "choice",
  question: "Which planet is red?",
  options: [{ index: 0, text: "Mars" }, { index: 1, text: "Earth" }]
};

function boot({ settings, allowHosts = true, response, keyStore = new Map() } = {}) {
  const calls = [];
  const trust = [];
  const storage = initial => {
    const data = structuredClone(initial);
    return {
      async setAccessLevel(options) { trust.push(options.accessLevel); },
      async get(keys) {
        if (typeof keys === "string") return { [keys]: structuredClone(data[keys]) };
        return Object.fromEntries(Object.entries(keys).map(([key, value]) =>
          [key, structuredClone(data[key] ?? value)]));
      },
      async set(values) { Object.assign(data, structuredClone(values)); },
      async remove(key) { delete data[key]; }
    };
  };
  const local = storage({ settings });
  const session = storage({});
  const indexedDB = {
    open() {
      const openRequest = {};
      queueMicrotask(() => {
        openRequest.result = {
          close() {},
          transaction() {
            const transaction = {
              objectStore: () => ({
                get(id) {
                  const request = {};
                  queueMicrotask(() => {
                    request.result = keyStore.get(id);
                    request.onsuccess();
                    transaction.oncomplete();
                  });
                  return request;
                },
                add(key, id) { keyStore.set(id, structuredClone(key)); }
              })
            };
            return transaction;
          }
        };
        openRequest.onsuccess();
      });
      return openRequest;
    }
  };
  const event = { addListener() {} };
  let handler;
  const chrome = {
    runtime: {
      id: "fixture",
      getManifest: () => ({ version: "2.10.0" }),
      getURL: path => origin + "/" + path,
      onInstalled: event, onStartup: event,
      onMessage: { addListener(callback) { handler = callback; } }
    },
    tabs: { onUpdated: event, onRemoved: event, query: async () => [] },
    action: { onClicked: event },
    storage: { local, session },
    permissions: { contains: async () => allowHosts }
  };
  const context = vm.createContext({
    URL, AbortController, TextDecoder, TextEncoder, clearTimeout, setTimeout,
    crypto, performance, atob, btoa, chrome, indexedDB,
    importScripts(...files) {
      for (const file of files) vm.runInContext(source(file), context, { filename: file });
    },
    async fetch(url, options) {
      calls.push({ url: String(url), options });
      return response?.() ?? Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: "0" }] } }]
      });
    }
  });
  vm.runInContext(source("background.js"), context, { filename: "background.js" });
  const send = (message, sender = popup) => new Promise(resolve => {
    if (!handler(message, sender, result => resolve(structuredClone(result)))) resolve(undefined);
  });
  return { send, calls, trust, local };
}

test("upgrades stay stopped until the user accepts the data notice", async () => {
  const { send, calls } = boot({ settings: { apiKey: dummyKey, enabled: true, model: "gemini-2.5-flash" } });
  const before = await send({ type: "GET_POPUP" });
  assert.equal(before.settings.enabled, false);
  assert.equal(before.settings.needsConsent, true);
  assert.equal(before.settings.model, "gemini-2.5-flash");
  assert.equal((await send({ type: "START_SOLVER" })).ok, false);
  assert.equal((await send(question, player)).ok, false);
  assert.equal(calls.length, 0);
  assert.equal((await send({ type: "START_SOLVER", acceptsDataNotice: true })).settings.enabled, true);
  assert.deepEqual((await send(question, player)).answer.indices, [0]);
  assert.match(calls[0].url, /gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(calls[0].options.cache, "no-store");
});

test("setup messages never send a saved key back and removing it stops solving", async () => {
  const { send, trust, local } = boot();
  const saved = await send({ type: "SAVE_PROVIDER_KEY", provider: "gemini", apiKey: dummyKey });
  assert.equal(saved.settings.profiles.gemini.hasKey, true);
  assert.equal(JSON.stringify(saved).includes(dummyKey), false);
  assert.equal(JSON.stringify(await send({ type: "GET_POPUP" })).includes(dummyKey), false);
  const stored = (await local.get("settings")).settings;
  assert.equal(JSON.stringify(stored).includes(dummyKey), false);
  assert.equal(stored.profiles.gemini.credential.version, 1);
  assert.deepEqual(trust, ["TRUSTED_CONTEXTS"]);
  assert.equal((await send({ type: "START_SOLVER", acceptsDataNotice: true })).ok, true);
  const removed = await send({ type: "REMOVE_PROVIDER_KEY", provider: "gemini" });
  assert.equal(removed.settings.enabled, false);
  assert.equal(removed.settings.profiles.gemini.hasKey, false);
  assert.equal((await local.get("settings")).settings.profiles.gemini.credential, undefined);
  assert.equal((await send({ type: "START_SOLVER" })).ok, false);
});

test("legacy API keys migrate and stay usable after the service worker restarts", async () => {
  const keyStore = new Map();
  const old = { profiles: { gemini: { apiKey: dummyKey, model: "gemini-3.5-flash-lite" } } };
  const first = boot({ settings: old, keyStore });
  const opened = await first.send({ type: "GET_POPUP" });
  assert.equal(opened.settings.hasKey, true);
  const encrypted = (await first.local.get("settings")).settings;
  assert.equal(JSON.stringify(encrypted).includes(dummyKey), false);
  assert.equal(keyStore.get("provider-storage").extractable, false);

  const restarted = boot({ settings: encrypted, keyStore });
  const status = await restarted.send({ type: "TEST_KEY", provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "" });
  assert.equal(status.ok, false);
  assert.match(status.error, /unexpected test response/);
  assert.equal(restarted.calls[0].options.headers["x-goog-api-key"], dummyKey);

  const foreign = boot({ settings: encrypted });
  const locked = await foreign.send({ type: "GET_POPUP" });
  assert.equal(locked.ok, false);
  assert.match(locked.error, /could not unlock/);
  assert.deepEqual((await foreign.local.get("settings")).settings, encrypted);
});

test("the off-site panel can read its display state without access to credentials or solving", async () => {
  const { send, calls } = boot({ settings: { apiKey: dummyKey } });
  const page = { id: "fixture", url: "https://example.com/", tab: { id: 10 }, frameId: 0 };
  const response = await send({ type: "PAGE_GLASS_READ" }, page);
  assert.deepEqual(response.status, { enabled: false, hasKey: true });
  assert.equal(JSON.stringify(response).includes(dummyKey), false);
  assert.equal(await send({ type: "GET_POPUP" }, page), undefined);
  assert.equal(await send({ type: "SAVE_PROVIDER_KEY", provider: "gemini", apiKey: dummyKey }, page), undefined);
  assert.equal(await send(question, page), undefined);
  assert.equal(await send({ type: "PAGE_GLASS_READ" }, { ...page, frameId: 1 }), undefined);
  assert.equal(calls.length, 0);
});

test("inline setup tokens are scoped to the authorized document", async () => {
  const { send } = boot();
  const { token } = await send({ type: "CREATE_INLINE_SETUP" }, player);
  const frame = { id: "fixture", tab: player.tab, url: origin + "/popup.html#" + token, frameId: 2, documentId: "setup-one" };
  const save = { type: "SAVE_INLINE_KEY", token, provider: "gemini", apiKey: dummyKey };
  assert.equal((await send(save, frame)).ok, false);
  assert.equal((await send({ type: "GET_INLINE_SETUP", token }, frame)).ok, true);
  const saved = await send(save, frame);
  assert.equal(saved.profiles.gemini.hasKey, true);
  assert.equal(JSON.stringify(saved).includes(dummyKey), false);
  assert.equal((await send({ type: "GET_INLINE_SETUP", token }, { ...frame, documentId: "setup-two" })).ok, false);
  assert.equal(await send(save, { ...player, id: "another-extension" }), undefined);
});

test("model settings and optional-host denial do not overwrite existing credentials", async () => {
  const { send, calls } = boot({ allowHosts: false });
  await send({ type: "SAVE_PROVIDER_KEY", provider: "openai", apiKey: dummyKey });
  const saved = await send({
    type: "SAVE_SETTINGS", slot: { provider: "openai", model: "gpt-6-luna" },
    preferences: { highlight: true, vision: false, stealth: false }
  });
  assert.equal(saved.settings.profiles.openai.hasKey, true);
  assert.equal(saved.settings.savedModels.length, 2);
  const result = await send({ type: "TEST_KEY", provider: "openai", model: "gpt-6-luna", apiKey: "" });
  assert.equal(result.ok, false);
  assert.match(result.error, /allow access/);
  assert.equal(calls.length, 0);
});

test("provider errors never relay raw response text", async () => {
  const { send } = boot({ settings: { apiKey: dummyKey },
    response: () => Response.json({ error: { message: "private-reply " + dummyKey } }, { status: 401 }) });
  const result = await send({ type: "TEST_KEY", provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "" });
  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 401/);
  assert.doesNotMatch(result.error, /private-reply|fixture-value/);
});

test("preview accepts short provider answers in numeric, quoted, array and fenced formats", async () => {
  const preview = { ...question, kind: "preview", options: [] };
  const cases = [
    ["96", { text: "96", alternatives: ["96"] }],
    ["96.", { text: "96", alternatives: ["96"] }],
    ["Answer: 96", { text: "96", alternatives: ["96"] }],
    ["9007199254740993", { text: "9007199254740993", alternatives: ["9007199254740993"] }],
    ["```json\n[96, \"96.0\"]\n```", { text: "96", alternatives: ["96", "96.0"] }],
    ["\"Mars\"", { text: "Mars", alternatives: ["Mars"] }],
    ["Mercury", { text: "Mercury", alternatives: ["Mercury"] }],
    ["true", { text: "true", alternatives: ["true"] }],
    ["96\nExplanation: multiply 12 by 8.", null],
    ["I cannot determine the answer", null],
    ["null", null],
    ["[\"96\"", null]
  ];
  for (const [text, answer] of cases) {
    const { send } = boot({
      settings: { apiKey: dummyKey, enabled: true, consentVersion: 1 },
      response: () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] })
    });
    const result = await send(preview, player);
    assert.equal(result.ok, true, text);
    assert.deepEqual(result.answer, answer, text);
  }
});

test("Claude saved keys survive restart and authenticate both tests and answers from the worker", async () => {
  const keyStore = new Map();
  const first = boot({ keyStore });
  const saved = await first.send({ type: "SAVE_PROVIDER_KEY", provider: "anthropic", apiKey: dummyKey });
  assert.equal(saved.settings.profiles.anthropic.hasKey, true);
  const stored = (await first.local.get("settings")).settings;
  assert.equal(JSON.stringify(stored).includes(dummyKey), false);
  let reply = "1";
  const worker = boot({ settings: stored, keyStore, response: () => Response.json({
    content: [{ type: "text", text: reply }], stop_reason: "end_turn"
  }) });
  const model = "claude-haiku-5-5";
  assert.equal((await worker.send({ type: "TEST_KEY", provider: "anthropic", model, apiKey: "" })).ok, true);
  await worker.send({ type: "SAVE_SETTINGS", slot: { provider: "anthropic", model },
    preferences: { highlight: true, vision: false, stealth: false } });
  await worker.send({ type: "START_SOLVER", acceptsDataNotice: true });
  reply = "0";
  assert.deepEqual((await worker.send(question, player)).answer.indices, [0]);
  for (const { url, options } of worker.calls) {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    assert.equal(options.headers["x-api-key"], dummyKey);
    assert.equal(options.headers["anthropic-dangerous-direct-browser-access"], "true");
    assert.equal(options.headers["anthropic-version"], "2023-06-01");
    assert.equal(JSON.parse(options.body).model, model);
  }
});

test("Claude permissions and organization policy failures are distinct from bad keys", async () => {
  const denied = boot({ allowHosts: false });
  assert.match((await denied.send({ type: "TEST_KEY", provider: "anthropic",
    model: "claude-haiku-5-5", apiKey: dummyKey })).error, /allow access/);
  assert.equal(denied.calls.length, 0);
  const blocked = boot({ response: () => Response.json({ error: {
    type: "authentication_error", message: "CORS requests are not allowed for this Organization " + dummyKey
  } }, { status: 401 }) });
  const result = await blocked.send({ type: "TEST_KEY", provider: "anthropic", model: "claude-haiku-5-5", apiKey: dummyKey });
  assert.match(result.error, /account policy blocks browser/);
  assert.equal(result.error.includes(dummyKey), false);
});

test("the worker rejects oversized provider replies", async () => {
  const { send } = boot({ settings: { apiKey: dummyKey },
    response: () => new Response("A".repeat(256 * 1024 + 1)) });
  const result = await send({ type: "TEST_KEY", provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "" });
  assert.equal(result.ok, false);
  assert.match(result.error, /oversized response/);
});
