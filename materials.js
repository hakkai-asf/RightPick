"use strict";

// Plain extracted text only. No document scripts, remote imports or provider file uploads.
const MATERIAL_LIMITS = Object.freeze({ files: 20, perFile: 350000, total: 2000000 });
const materialBytes = value => new TextEncoder().encode(value).length;
function materialSummary(library) {
  return { revision: library.revision, files: library.files.map(({ id, name, text }) =>
    ({ id, name, bytes: materialBytes(text) })) };
}
function materialTokens(text) {
  const stop = new Set("a an the is are was were of to in on for and or with what which who how does do this that from as it be".split(" "));
  return [...new Set((text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter(word => !stop.has(word)))];
}
function materialChunks(files) {
  const chunks = [];
  for (const file of files) {
    for (let start = 0, number = 0; start < file.text.length; start += 1400, number++) {
      const text = file.text.slice(start, start + 1800);
      chunks.push({ id: file.id + ":" + number, name: file.name, text, terms: new Set(materialTokens(text)) });
    }
  }
  return chunks;
}
function retrieveMaterials(chunks, question) {
  // Rank by question terms, not option terms: distractors must not dominate retrieval.
  const terms = materialTokens(question);
  if (!terms.length) return [];
  const frequencies = new Map(terms.map(term => [term, chunks.filter(c => c.terms.has(term)).length]));
  return chunks.map(chunk => ({ chunk, score: terms.reduce((score, term) =>
    score + (chunk.terms.has(term) ? Math.log(1 + chunks.length / (1 + frequencies.get(term))) : 0), 0) }))
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 10)
    .map(({ chunk: { id, name, text } }) => ({ id, name, text }));
}
function supportedMaterialAnswer(output, passages, parse, kind) {
  let result;
  try { result = JSON.parse(output.trim().replace(/^```json\s*|\s*```$/g, "")); } catch { return null; }
  if (!result || result.answer == null || !Array.isArray(result.evidence) || !result.evidence.length ||
      result.evidence.length > 4) return null;
  const evidence = [];
  const normalize = text => text.normalize("NFKC").replace(/\s+/g, " ").trim();
  for (const citation of result.evidence) {
    const passage = passages.find(item => item.id === citation?.id);
    if (!passage || typeof citation.quote !== "string" || citation.quote.trim().length < 8 ||
        citation.quote.length > 900 || !normalize(passage.text).includes(normalize(citation.quote))) return null;
    evidence.push({ title: passage.name, quote: citation.quote.trim() });
  }
  try {
    const answer = parse(kind === "choice" && typeof result.answer === "string" ? result.answer : JSON.stringify(result.answer));
    return answer ? { answer, source: { kind: "materials", items: evidence } } : null;
  } catch { return null; }
}
