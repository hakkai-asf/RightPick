"use strict";

function enableWebSearch(provider, request) {
  const body = request.body;
  if (provider === "gemini") {
    body.tools = [{ google_search: {} }];
    body.generationConfig = { ...body.generationConfig, maxOutputTokens: 1600 };
  } else if (provider === "openai") {
    body.tools = [{ type: "web_search", search_context_size: "low" }];
    body.tool_choice = "required";
    body.max_output_tokens = 1800;
  } else if (provider === "anthropic") {
    body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 2, allowed_callers: ["direct"] }];
    body.max_tokens = 3072;
    // Search needs tool use: retain a small thinking budget rather than the text-only fast path.
    if (body.model === "claude-haiku-5-5") body.thinking = { type: "adaptive" };
  } else {
    body.tools = [{ type: "openrouter:web_search", parameters: { max_results: 3 } }];
    body.max_tokens = 1800;
  }
}

function parseProviderSelection(kind, output, options, parse, allowBareIndex = false) {
  // Accept formatting wrappers and citations without inferring an answer from prose.
  const unbold = value => value.replace(/^\*\*([^*]+)\*\*\.?$/, "$1").trim();
  let clean = output.trim().replace(/^```(?:json|text)?\s*\n?|\n?```$/g, "")
    .replace(/【[^】]*】|cite[^]*/g, "")
    .replace(/\[([^\]]*)\]\(https?:\/\/[^\s)]+\)/g, "$1").trim();
  clean = unbold(unbold(clean)
    .replace(/^(?:(?:the )?(?:final |correct )?answer\s*:\s*|the correct answer is\s*:?\s+)/i, ""));
  let explicitIndex = false;
  try {
    const value = JSON.parse(clean);
    if (value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "answer")) {
      if (value.answer === null) return null;
      explicitIndex = Number.isInteger(value.answer);
      clean = typeof value.answer === "string" && kind === "choice" ? value.answer : JSON.stringify(value.answer);
      allowBareIndex = true;
    }
  } catch { /* Bare answers are also supported. */ }
  if (clean === "null") return null;
  if (kind !== "choice" || explicitIndex) {
    try { return parse(clean); } catch { return null; }
  }

  let label = clean;
  try { const value = JSON.parse(clean); if (typeof value === "string") label = value; } catch { /* Bare label. */ }
  const key = value => value.normalize("NFKC").toLowerCase().trim().replace(/^[a-d][.)]\s+/i, "")
    .replace(/\s+/g, " ").replace(/\.$/, "");
  const matches = options.filter(option => key(option.text) === key(label));
  if (matches.length === 1) return { indices: [matches[0].index] };
  if (matches.length > 1 || !allowBareIndex) return null;
  try { return parse(label); } catch { return null; }
}

function providerSources(provider, data) {
  const items = [];
  const add = (url, title) => {
    try {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || url.length > 4096) return;
      if (!items.some(item => item.url === url)) items.push({ url, title: String(title || parsed.hostname).slice(0, 200) });
    } catch { /* Ignore invalid provider citations. */ }
  };
  let searchSuggestions;
  if (provider === "gemini") {
    const grounding = data?.candidates?.[0]?.groundingMetadata;
    for (const chunk of grounding?.groundingChunks || []) add(chunk.web?.uri, chunk.web?.title);
    if (typeof grounding?.searchEntryPoint?.renderedContent === "string") {
      searchSuggestions = grounding.searchEntryPoint.renderedContent.slice(0, 24000);
    }
  } else if (provider === "openai") {
    for (const item of data?.output || []) {
      for (const part of item.content || []) for (const annotation of part.annotations || []) {
        if (annotation.type === "url_citation") add(annotation.url, annotation.title);
      }
    }
  } else if (provider === "anthropic") {
    for (const part of data?.content || []) {
      for (const citation of part.citations || []) add(citation.url, citation.title);
      if (part.type === "web_search_tool_result" && Array.isArray(part.content)) {
        for (const item of part.content) if (item.type === "web_search_result") add(item.url, item.title);
      }
    }
  } else {
    for (const annotation of data?.choices?.[0]?.message?.annotations || []) {
      if (annotation.type === "url_citation") add(annotation.url_citation?.url, annotation.url_citation?.title);
    }
  }
  return { kind: "web", items: items.slice(0, 8), ...(searchSuggestions && { searchSuggestions }) };
}
