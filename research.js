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
    body.max_tokens = 1800;
  } else {
    body.tools = [{ type: "openrouter:web_search", parameters: { max_results: 3 } }];
    body.max_tokens = 1800;
  }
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
