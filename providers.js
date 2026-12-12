"use strict";

const GEMINI_ALIASES = {
  "gemini-2.5-flash": "gemini-3.5-flash-lite",
  "gemini-2.5-pro": "gemini-3.8-flash"
};
const GEMINI_CONFIG = {
  "gemini-3.5-flash-lite": { maxOutputTokens: 256, thinkingConfig: { thinkingLevel: "MINIMAL" } },
  "gemini-2.5-flash-lite": {
    temperature: 0, maxOutputTokens: 128, thinkingConfig: { thinkingBudget: 0 }
  },
  "gemini-3.8-flash": { maxOutputTokens: 512, thinkingConfig: { thinkingLevel: "LOW" } }
};

const PROVIDERS = Object.freeze({
  gemini: {
    name: "Google Gemini", model: "gemini-3.5-flash-lite", origin: "https://generativelanguage.googleapis.com",
    presets: [
      ["gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"],
      ["gemini-3.8-flash", "Gemini 3.8 Flash"]
    ]
  },
  openai: {
    name: "OpenAI", model: "gpt-6-luna", origin: "https://api.openai.com",
    presets: [["gpt-6-luna", "GPT-6 Luna"], ["gpt-5.6-luna", "GPT-5.6 Luna"]]
  },
  anthropic: {
    name: "Anthropic", model: "claude-haiku-5-5", origin: "https://api.anthropic.com",
    presets: [["claude-haiku-5-5", "Claude Haiku 5.5"]]
  },
  openrouter: {
    name: "OpenRouter", model: "openai/gpt-5.6-luna", origin: "https://openrouter.ai",
    presets: [["openai/gpt-5.6-luna", "GPT-5.6 Luna"], ["google/gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"]]
  }
});

function modelIsValid(provider, model) {
  if (typeof model !== "string" || model.length > 128) return false;
  const segment = "[A-Za-z0-9][A-Za-z0-9_.:-]*";
  const pattern = provider === "openrouter" ? "^" + segment + "/" + segment + "$" : "^" + segment + "$";
  return new RegExp(pattern).test(model) && !/\s/.test(model);
}

function buildRequest(provider, profile, instruction, text, image) {
  const { origin } = PROVIDERS[provider];
  const { apiKey, model } = profile;
  if (provider === "gemini") {
    const id = Object.hasOwn(GEMINI_ALIASES, model) ? GEMINI_ALIASES[model] : model;
    const config = Object.hasOwn(GEMINI_CONFIG, id) ? GEMINI_CONFIG[id] : { maxOutputTokens: 256 };
    const parts = [{ text }];
    if (image) parts.push({ inlineData: image });
    return {
      url: origin + "/v1beta/models/" + encodeURIComponent(id) + ":generateContent",
      headers: { "x-goog-api-key": apiKey },
      body: { systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: "user", parts }], generationConfig: { ...config } }
    };
  }

  if (image && !["image/png", "image/jpeg", "image/webp"].includes(image.mimeType)) {
    throw new Error(PROVIDERS[provider].name + " image support here requires PNG, JPEG, or WebP.");
  }
  const dataUrl = image ? "data:" + image.mimeType + ";base64," + image.data : undefined;
  if (provider === "openai") {
    const content = [{ type: "input_text", text }];
    if (image) content.push({ type: "input_image", image_url: dataUrl, detail: "auto" });
    return {
      url: origin + "/v1/responses",
      headers: { Authorization: "Bearer " + apiKey },
      body: { model, instructions: instruction, input: [{ role: "user", content }],
        ...(["gpt-6-luna", "gpt-5.6-luna"].includes(model) && { reasoning: { effort: "none" } }),
        max_output_tokens: 128, store: false }
    };
  }

  if (provider === "anthropic") {
    const content = [{ type: "text", text }];
    if (image) content.push({ type: "image", source: { type: "base64",
      media_type: image.mimeType, data: image.data } });
    return {
      url: origin + "/v1/messages",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true" },
      body: { model, system: instruction, max_tokens: 2048,
        ...(model === "claude-haiku-5-5" && {
          thinking: { type: "disabled" }, output_config: { effort: "low" }
        }),
        messages: [{ role: "user", content }] }
    };
  }

  const content = [{ type: "text", text }];
  if (image) content.push({ type: "image_url", image_url: { url: dataUrl } });
  return {
    url: origin + "/api/v1/chat/completions",
    headers: { Authorization: "Bearer " + apiKey },
    body: { model, max_tokens: 256, plugins: [{ id: "web", enabled: false }],
      ...(model === "openai/gpt-5.6-luna" && { reasoning: { effort: "none" } }),
      messages: [{ role: "system", content: instruction }, { role: "user", content }] }
  };
}

function readProviderAnswer(provider, data) {
  const name = PROVIDERS[provider].name;
  let answer;
  let incomplete;
  if (provider === "gemini") {
    const candidate = data?.candidates?.[0];
    incomplete = data?.promptFeedback?.blockReason ||
      (candidate?.finishReason && candidate.finishReason !== "STOP" ? candidate.finishReason : null);
    answer = candidate?.content?.parts?.filter(part => !part.thought && typeof part.text === "string")
      .map(part => part.text).join("");
  } else if (provider === "openai") {
    incomplete = data?.status && data.status !== "completed" ? data.incomplete_details?.reason || data.status : null;
    answer = data?.output?.filter(item => item.type === "message").flatMap(item => item.content || [])
      .filter(item => item.type === "output_text" && typeof item.text === "string").map(item => item.text).join("");
  } else if (provider === "anthropic") {
    incomplete = data?.stop_reason && data.stop_reason !== "end_turn" ? data.stop_reason : null;
    answer = data?.content?.filter(item => item.type === "text" && typeof item.text === "string")
      .map(item => item.text).join("");
  } else {
    const choice = data?.choices?.[0];
    incomplete = choice?.finish_reason && choice.finish_reason !== "stop" ? choice.finish_reason : null;
    answer = choice?.message?.content;
  }
  if (incomplete) throw new Error(name + " stopped before completing the answer (" + incomplete + ").");
  if (typeof answer !== "string" || !answer.trim()) throw new Error(name + " returned no answer.");
  return answer.trim();
}
