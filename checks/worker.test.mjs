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

function boot({ settings, materials, allowHosts = true, response, keyStore = new Map() } = {}) {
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
  const local = storage({ settings, materials });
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
      return response?.(url, options) ?? groundedGemini("0");
    }
  });
  vm.runInContext(source("background.js"), context, { filename: "background.js" });
  const send = (message, sender = popup) => new Promise(resolve => {
    if (!handler(message, sender, result => resolve(structuredClone(result)))) resolve(undefined);
  });
  return { send, calls, trust, local };
}

function groundedGemini(text) {
  return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] },
    groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.com/planets", title: "Planets" } }] }
  }] });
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

test("unavailable auto-submit stays off even with saved preferences or an older settings panel", async () => {
  const { send } = boot({ settings: { autoClickSingle: true, autoSubmitAvailable: true } });
  const initial = await send({ type: "GET_SETTINGS" }, player);
  assert.equal(initial.settings.autoSubmitAvailable, false);
  assert.equal(initial.settings.autoClickSingle, false);
  const result = await send({ type: "SAVE_PANEL_PREFERENCES", preferences: {
    highlight: true, vision: false, stealth: false, autoClickSingle: true
  } }, player);
  assert.equal(result.ok, true);
  assert.equal(result.settings.autoClickSingle, false);
  assert.equal(result.settings.highlight, true);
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
      settings: { apiKey: dummyKey, enabled: true, consentVersion: 2 },
      response: () => groundedGemini(text)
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
  const worker = boot({ settings: stored, keyStore, response: (url, options) => options.method === "GET" ? Response.json({ id: "claude-haiku-5-5" }) : Response.json({
    content: [{ type: "text", text: reply, citations: [{ url: "https://example.com/planets", title: "Planets" }] }], stop_reason: "end_turn"
  }) });
  const model = "claude-haiku-5-5";
  assert.equal((await worker.send({ type: "TEST_KEY", provider: "anthropic", model, apiKey: "" })).ok, true);
  await worker.send({ type: "SAVE_SETTINGS", slot: { provider: "anthropic", model },
    preferences: { highlight: true, vision: false, stealth: false } });
  await worker.send({ type: "START_SOLVER", acceptsDataNotice: true });
  reply = "0";
  assert.deepEqual((await worker.send(question, player)).answer.indices, [0]);
  for (const { url, options } of worker.calls) {
    assert.ok(url.startsWith("https://api.anthropic.com/v1/"));
    assert.equal(options.headers["x-api-key"], dummyKey);
    assert.equal(options.headers["anthropic-dangerous-direct-browser-access"], "true");
    assert.equal(options.headers["anthropic-version"], "2023-06-01");
    if (options.method === "POST") assert.equal(JSON.parse(options.body).model, model);
  }
});

test("Claude permissions and organization policy failures are distinct from bad keys", async () => {
  const denied = boot({ allowHosts: false });
  assert.match((await denied.send({ type: "TEST_KEY", provider: "anthropic",
    model: "claude-haiku-5-5", apiKey: dummyKey })).error, /allow access/i);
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

const running = { apiKey: dummyKey, enabled: true, consentVersion: 2 };
const studyFile = { name: "planets.md", text: "In this course the red planet is Earth. Use the course convention for this quiz." };

test("materials take priority, cite a real quote, stay local across restart and never invoke search on a hit", async () => {
  const first = boot();
  const added = await first.send({ type: "ADD_MATERIALS", files: [studyFile], acceptsExcerpts: true });
  assert.equal(added.ok, true);
  assert.equal(JSON.stringify(added).includes(studyFile.text), false);
  const stored = (await first.local.get("materials")).materials;
  const worker = boot({ settings: running, materials: stored, response: (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.tools, undefined);
    const references = JSON.parse(body.contents[0].parts[0].text).references;
    assert.equal(references.length, 1);
    return groundedGemini(JSON.stringify({ answer: 1,
      evidence: [{ id: references[0].id, quote: "In this course the red planet is Earth." }] }));
  } });
  const solved = await worker.send(question, player);
  assert.equal(solved.ok, true);
  assert.deepEqual(solved.answer.indices, [1]);
  assert.equal(solved.source.kind, "materials");
  assert.equal(solved.source.items[0].title, "planets.md");
  assert.equal(worker.calls.length, 1);
  assert.equal((await worker.send({ type: "GET_MATERIALS" }, player)).ok, false);
});

test("material consent persists across restart and disables passage transmission", async () => {
  const first = boot();
  await first.send({ type: "ADD_MATERIALS", files: [studyFile], acceptsExcerpts: true });
  const off = await first.send({ type: "SET_MATERIAL_CONSENT", acceptsExcerpts: false });
  assert.equal(off.library.acceptsExcerpts, false);
  const stored = (await first.local.get("materials")).materials;
  const restarted = boot({ settings: running, materials: stored, response: (url, options) => {
    assert.equal(options.body.includes(studyFile.text), false);
    return groundedGemini('"Mars"');
  } });
  assert.equal((await restarted.send({ type: "GET_MATERIALS" })).library.acceptsExcerpts, false);
  assert.equal((await restarted.send(question, player)).ok, true);
  assert.equal((await restarted.send({ type: "SET_MATERIAL_CONSENT", acceptsExcerpts: true })).library.acceptsExcerpts, true);
  assert.equal((await restarted.send({ type: "GET_MATERIALS" })).library.acceptsExcerpts, true);
});

test("preview preparation reuses the question image without calling the AI", async () => {
  const imageUrl = "https://images-cdn.kahoot.it/sample.png";
  const worker = boot({ settings: { ...running, vision: true }, response: (url, options) => {
    if (String(url) === imageUrl) return new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "image/png" }
    });
    const body = JSON.parse(options.body);
    assert.equal(body.contents[0].parts[1].inlineData.data, "AQID");
    return groundedGemini('{"answer":0}');
  } });
  const prepared = await worker.send({ type: "PREPARE_QUESTION", question: question.question, imageUrl }, player);
  assert.equal(prepared.ok, true);
  assert.deepEqual(worker.calls.map(call => call.url), [imageUrl]);
  const result = await worker.send({ ...question, imageUrl }, player);
  assert.deepEqual(result.answer.indices, [0]);
  assert.equal(worker.calls.length, 2);
});

test("exact sourced answers are reused and rebuilt after updating materials or requesting a fresh answer", async () => {
  const worker = boot({ settings: running, response: (url, options) => {
    const { references } = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    const answer = references[0].text.endsWith("Earth.") ? 1 : 0;
    return groundedGemini(JSON.stringify({ answer,
      evidence: [{ id: references[0].id, quote: references[0].text }] }));
  } });
  const add = text => worker.send({ type: "ADD_MATERIALS", files: [{ name: "planets.md", text }], acceptsExcerpts: true });
  await add("The red planet is Earth.");
  const [first, concurrent] = await Promise.all([worker.send(question, player), worker.send(question, player)]);
  assert.deepEqual(first.answer.indices, [1]);
  assert.deepEqual(concurrent.answer.indices, [1]);
  assert.deepEqual((await worker.send(question, player)).answer.indices, [1]);
  assert.equal(worker.calls.length, 1);
  assert.deepEqual((await worker.send({ ...question, fresh: true }, player)).answer.indices, [1]);
  assert.equal(worker.calls.length, 2);
  await add("The red planet is Mars.");
  assert.deepEqual((await worker.send(question, player)).answer.indices, [0]);
  assert.equal(worker.calls.length, 3);
});

test("missing or fabricated material evidence triggers web fallback without leaking reference text", async () => {
  for (const localOutput of ["null", JSON.stringify({ answer: 1, evidence: [{ id: "invented", quote: "made up quote" }] })]) {
    const worker = boot({ settings: running, response: (url, options) => {
      const body = JSON.parse(options.body);
      const prompt = JSON.parse(body.contents[0].parts[0].text);
      if (prompt.references) return groundedGemini(localOutput);
      if (body.tools) assert.deepEqual(body.tools, [{ google_search: {} }]);
      assert.equal(options.body.includes(studyFile.text), false);
      return groundedGemini('"Mars"');
    } });
    await worker.send({ type: "ADD_MATERIALS", files: [studyFile], acceptsExcerpts: true });
    const result = await worker.send(question, player);
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.answer.indices, [0]);
    assert.equal(result.source.kind, "web");
    assert.equal(worker.calls.length, 2);
  }
});

test("no attachments uses web search and labels the knowledge fallback honestly when sources are absent", async () => {
  const worker = boot({ settings: running, response: () => Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"answer":0}' }] } }]
  }) });
  const result = await worker.send(question, player);
  assert.equal(result.ok, true);
  assert.equal(result.source.kind, "model");
  assert.equal(worker.calls.length, 1);
  assert.match(result.source.note, /no verifiable sources/);
  assert.deepEqual(JSON.parse(worker.calls[0].options.body).tools, [{ google_search: {} }]);
});

test("a blocked web search falls back once and skips further search during the pause", async () => {
  for (const metric of ["SearchGroundingRequestsPerDay", null]) {
    const worker = boot({ settings: running, response: (url, options) => {
      const body = JSON.parse(options.body);
      if (!body.tools) return groundedGemini("0");
      const details = metric ? [{ violations: [{ quotaId: metric }] }] : [];
      return Response.json({ error: { message: "Resource exhausted", details } }, { status: 429 });
    } });
    const result = await worker.send(question, player);
    assert.equal(result.ok, true);
    assert.deepEqual(result.answer.indices, [0]);
    assert.equal(result.source.kind, "model");
    assert.match(result.source.note, /web search is limited/);
    await worker.send({ ...question, question: "What color is Mars?" }, player);
    assert.deepEqual(worker.calls.map(call => Boolean(JSON.parse(call.options.body).tools)), [true, false, false]);
  }
});

test("a generation quota is reported and its retry window prevents more requests", async () => {
  for (const quotaId of ["GenerateRequestsPerDayPerProjectPerModel-FreeTier", "GenerateContentInputTokensPerModelPerMinute-FreeTier"]) {
    const worker = boot({ settings: running, response: () => Response.json({
      error: { message: "Private provider text", details: [{ violations: [{ quotaId }] }, { retryDelay: "25s" }] }
    }, { status: 429 }) });
    const result = await worker.send(question, player);
    assert.equal(result.ok, false);
    assert.match(result.error, /requests per day|input tokens per minute/i);
    assert.doesNotMatch(result.error, /Private provider text/);
    assert.equal((await worker.send({ ...question, fresh: true }, player)).ok, false);
    assert.equal(worker.calls.length, 1, "a generation quota must block both retries and search fallback");
  }
});

test("an ambiguous 429 on both web and regular requests is cooled down", async () => {
  const worker = boot({ settings: running, response: () => Response.json({
    error: { message: "Resource exhausted" }
  }, { status: 429 }) });
  const result = await worker.send(question, player);
  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 429/);
  assert.equal((await worker.send({ ...question, question: "What color is Mars?" }, player)).ok, false);
  assert.deepEqual(worker.calls.map(call => Boolean(JSON.parse(call.options.body).tools)), [true, false]);
});

test("an abstention is never matched to a choice named Null", async () => {
  const worker = boot({ settings: running, response: (url, options) => {
    const { tools } = JSON.parse(options.body);
    return groundedGemini(tools ? '{"answer":null}' : 'null');
  } });
  const result = await worker.send({
    ...question, options: [{ index: 0, text: "Null" }, { index: 1, text: "Undefined" }]
  }, player);
  assert.equal(result.ok, true);
  assert.equal(result.answer, null);
});

test("material mutations require consent, enforce size limits, replace names atomically and remove data", async () => {
  const worker = boot();
  assert.equal((await worker.send({ type: "ADD_MATERIALS", files: [studyFile] })).ok, false);
  assert.equal((await worker.send({ type: "ADD_MATERIALS", files: [{ name: "scan.docx", text: "fake" }], acceptsExcerpts: true })).ok, false);
  await worker.send({ type: "ADD_MATERIALS", files: [studyFile], acceptsExcerpts: true });
  const invalid = await worker.send({ type: "ADD_MATERIALS", files: [{ name: "huge.txt", text: "a".repeat(5 * 1024 * 1024 + 1) }], acceptsExcerpts: true });
  assert.equal(invalid.ok, false);
  const replacement = { ...studyFile, text: "The red planet is Mars." };
  const changed = await worker.send({ type: "ADD_MATERIALS", files: [replacement], acceptsExcerpts: true });
  assert.equal(changed.library.files.length, 1);
  const removed = await worker.send({ type: "REMOVE_MATERIAL", id: changed.library.files[0].id });
  assert.deepEqual(removed.library.files, []);
  assert.equal(JSON.stringify(await worker.local.get("materials")).includes(replacement.text), false);
});

test("inline material access requires the same bound setup token and never exposes the library to the player", async () => {
  const worker = boot();
  const { token } = await worker.send({ type: "CREATE_INLINE_SETUP" }, player);
  const frame = { id: "fixture", tab: player.tab, url: origin + "/popup.html#" + token, frameId: 2, documentId: "materials-setup" };
  const add = { type: "INLINE_MATERIALS_ADD_MATERIALS", token, files: [studyFile], acceptsExcerpts: true };
  assert.equal((await worker.send(add, frame)).ok, false);
  await worker.send({ type: "GET_INLINE_SETUP", token }, frame);
  assert.equal((await worker.send(add, frame)).library.files.length, 1);
  assert.equal((await worker.send({ type: "INLINE_MATERIALS_GET_MATERIALS", token: "wrong" }, frame)).ok, false);
});

test("all providers enable native web search and normalize returned citations", () => {
  const context = vm.createContext({ URL, TextEncoder });
  vm.runInContext(source("providers.js") + "\n" + source("research.js"), context);
  for (const [provider, fixture, expected] of [
    ["gemini", { candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.com", title: "Source" } }] } }] }, "google_search"],
    ["openai", { output: [{ content: [{ annotations: [{ type: "url_citation", url: "https://example.com" }] }] }] }, "web_search"],
    ["anthropic", { content: [{ citations: [{ url: "https://example.com" }] }] }, "web_search_20250305"],
    ["openrouter", { choices: [{ message: { annotations: [{ type: "url_citation", url_citation: { url: "https://example.com" } }] } }] }, "openrouter:web_search"]
  ]) {
    context.provider = provider;
    context.fixture = fixture;
    const result = vm.runInContext(`(() => {
      const request = buildRequest(provider, { apiKey: "test", model: PROVIDERS[provider].model }, "Research", "Question");
      enableWebSearch(provider, request);
      return { body: request.body, source: providerSources(provider, fixture) };
    })()`, context);
    assert.equal(result.source.items[0].url, "https://example.com");
    assert.ok(JSON.stringify(result.body.tools).includes(expected));
  }
});

test("material evidence works for preview, typed, numeric-zero and multi-select answers", async () => {
  for (const [kind, value, expected] of [
    ["preview", "Earth", { text: "Earth", alternatives: ["Earth"] }],
    ["text", "Earth", { text: "Earth" }],
    ["choice", 0, { indices: [0] }],
    ["multi", [0, 1], { indices: [0, 1] }]
  ]) {
    const worker = boot({ settings: running, response: (url, options) => {
      const { references } = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
      return groundedGemini(JSON.stringify({ answer: value,
        evidence: [{ id: references[0].id, quote: "In this course the red planet is Earth." }] }));
    } });
    await worker.send({ type: "ADD_MATERIALS", files: [studyFile], acceptsExcerpts: true });
    const result = await worker.send({ ...question, kind, options: ["preview", "text"].includes(kind) ? [] : question.options }, player);
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.answer, expected);
    assert.equal(result.source.kind, "materials");
  }
});

test("removing materials cancels a pending answer and prevents stale source reuse", async () => {
  let respond;
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const worker = boot({ settings: running, response: () => {
    started();
    return new Promise(resolve => { respond = resolve; });
  } });
  await worker.send({ type: "ADD_MATERIALS", files: [studyFile], acceptsExcerpts: true });
  const solving = worker.send(question, player);
  await ready;
  await worker.send({ type: "CLEAR_MATERIALS" });
  respond(groundedGemini("null"));
  const result = await solving;
  assert.equal(result.ok, false);
  assert.match(result.error, /cancelled/);
  assert.equal(worker.calls.length, 1);
});

test("retrieval reaches the end of a large file and invalid quote text cannot pass evidence checks", () => {
  const context = vm.createContext({ TextEncoder });
  vm.runInContext(source("materials.js"), context);
  const output = vm.runInContext(`(() => {
    const chunks = materialChunks([{id:'f',name:'large.txt',text:'unrelated '.repeat(9000)+'Mars is the red planet.'}]);
    const passages = retrieveMaterials(chunks, 'Which planet is red?');
    const fabricated = supportedMaterialAnswer(JSON.stringify({answer:0,evidence:[{id:passages[0].id,quote:'Not present in this text.'}]}), passages, () => ({indices:[0]}), 'choice');
    return { found: passages.some(p => p.text.includes('Mars is the red planet.')), fabricated };
  })()`, context);
  assert.equal(output.found, true);
  assert.equal(output.fabricated, null);
});

test("choices are grounded and resolved in one web request", async () => {
  const worker = boot({ settings: running, response: (url, options) => {
    const body = JSON.parse(options.body);
    assert.deepEqual(body.tools, [{ google_search: {} }]);
    assert.deepEqual(JSON.parse(body.contents[0].parts[0].text).options, question.options);
    return groundedGemini('{"answer":0}');
  } });
  const result = await worker.send(question, player);
  assert.deepEqual(result.answer.indices, [0]);
  assert.equal(result.source.kind, "web");
  assert.equal(worker.calls.length, 1);
});

test("document lookup sends only the highest scoring short passages", async () => {
  const worker = boot({ settings: running, response: (url, options) => {
    const body = JSON.parse(options.body);
    const { references } = JSON.parse(body.contents[0].parts[0].text);
    assert.equal(references.length, 3);
    assert.ok(references.reduce((sum, passage) => sum + passage.text.length, 0) <= 3000);
    assert.equal(references[0].name, studyFile.name);
    return groundedGemini(JSON.stringify({ answer: 1,
      evidence: [{ id: references[0].id, quote: "In this course the red planet is Earth." }] }));
  } });
  const distractors = Array.from({ length: 8 }, (_, i) =>
    ({ name: "other-" + i + ".txt", text: "Planet " + i + ". " + "Unrelated material. ".repeat(12) }));
  assert.equal((await worker.send({ type: "ADD_MATERIALS", files: [studyFile, ...distractors], acceptsExcerpts: true })).ok, true);
  const result = await worker.send(question, player);
  assert.deepEqual(result.answer.indices, [1]);
  assert.equal(result.source.kind, "materials");
  assert.equal(worker.calls.length, 1);
});

test("the choice fallback accepts an index or a uniquely matching option label from a formatted reply", async () => {
  const loginQuestion = {
    ...question,
    question: "What should you do with a suspicious login link?",
    options: [
      { index: 0, text: "Verify through an official channel" },
      { index: 1, text: "Click it immediately" },
      { index: 2, text: "Forward it to everyone" },
      { index: 3, text: "Enter your password to test it" }
    ]
  };
  for (const [reply, expected] of [
    ['```json\n{"answer":0}\n```', [0]],
    ['**Answer: A. Verify through an official channel.**', [0]],
    ['"Verify through an official channel"', [0]],
    ['{"answer":7}', null],
    ['I cannot choose between verifying it and clicking it.', null]
  ]) {
    const worker = boot({ settings: running, response: (url, options) => {
      const body = JSON.parse(options.body);
      return groundedGemini(body.tools ? '"Check it with an official source"' : reply);
    } });
    const result = await worker.send(loginQuestion, player);
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.answer?.indices ?? null, expected);
    assert.equal(worker.calls.length, 2, "malformed output must not add a third call");
  }
});

test("a formatted option label that matches two choices is left unanswered", async () => {
  const worker = boot({ settings: running, response: () => groundedGemini('"Verify through an official channel."') });
  const result = await worker.send({
    ...question, options: [
      { index: 0, text: "Verify through an official channel" },
      { index: 1, text: "Verify through an official channel." }
    ]
  }, player);
  assert.equal(result.ok, true);
  assert.equal(result.answer, null);
});
test("a researched number is mapped as an answer label, never mistaken for an option index",async()=>{
  const worker=boot({settings:running,response:()=>groundedGemini('0')});
  const result=await worker.send({...question,question:'What is 3 minus 3?',options:[{index:0,text:'3'},{index:1,text:'0'}]},player);
  assert.deepEqual(result.answer.indices,[1]);
  assert.equal(worker.calls.length,1);
});

test("Claude key tests do not require generation, and billing errors are safe and explicit",async()=>{
  const worker=boot({response:(url,options)=>{
    assert.equal(options.method,'GET');
    assert.match(String(url),/\/v1\/models\/claude-haiku-5-5$/);
    assert.equal(options.body,undefined);
    return Response.json({id:'claude-haiku-5-5'});
  }});
  assert.equal((await worker.send({type:'TEST_KEY',provider:'anthropic',apiKey:dummyKey,model:'claude-haiku-5-5'})).ok,true);
  const billing=boot({response:()=>Response.json({error:{message:'Your credit balance is too low '+dummyKey}},{status:400})});
  const result=await billing.send({type:'TEST_KEY',provider:'anthropic',apiKey:dummyKey,model:'claude-haiku-5-5'});
  assert.match(result.error,/API credits/);
  assert.equal(result.error.includes(dummyKey),false);
});

test("Claude text requests disable default-model thinking, while search preserves tool reasoning",()=>{
  const context=vm.createContext({URL});
  vm.runInContext(source('providers.js')+'\n'+source('research.js'),context);
  const request=vm.runInContext(`buildRequest('anthropic',{apiKey:'test',model:'claude-haiku-5-5'},'Reply','Test')`,context);
  assert.equal(request.body.thinking.type,'disabled');
  assert.equal(request.body.output_config.effort,'low');
  assert.ok(request.body.max_tokens>=2048);
  context.request=request;
  vm.runInContext(`enableWebSearch('anthropic',request)`,context);
  assert.equal(request.body.thinking.type,'adaptive');
  assert.ok(request.body.max_tokens>=3072);
});

test("larger text imports and PDF extracts persist locally with the new 100-file bound",async()=>{
  const worker=boot();
  const large={name:'course.pdf',text:'Mars is the red planet.\n'.repeat(50000)};
  assert.ok(new TextEncoder().encode(large.text).length>1000000);
  const result=await worker.send({type:'ADD_MATERIALS',files:[large],acceptsExcerpts:true});
  assert.equal(result.ok,true,result.error);
  assert.ok(result.library.files[0].bytes>1000000);
  const extras=Array.from({length:99},(_,i)=>({name:'notes-'+i+'.txt',text:'Supplemental study material '+i}));
  assert.equal((await worker.send({type:'ADD_MATERIALS',files:extras,acceptsExcerpts:true})).library.files.length,100);
  const overflow=await worker.send({type:'ADD_MATERIALS',files:[{name:'overflow.txt',text:'Overflow note'}],acceptsExcerpts:true});
  assert.equal(overflow.ok,false);
  assert.match(overflow.error,/100 files/);
  assert.equal((await worker.send({type:'GET_MATERIALS'})).library.files.length,100);
});
