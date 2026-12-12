"use strict";

// Plain extracted text only. No document scripts, remote imports or provider file uploads.
const MATERIAL_LIMITS = Object.freeze({ files: 100, perFile: 5 * 1024 * 1024, total: 50 * 1024 * 1024 });
const MATERIAL_PASSAGE_SIZE = 1000;
const MATERIAL_PASSAGE_STRIDE = 750;
const MATERIAL_PASSAGE_LIMIT = 3;
const materialBytes = value => new TextEncoder().encode(value).length;
function materialSummary(library) {
  return { revision: library.revision, acceptsExcerpts: library.acceptsExcerpts ?? library.files.length > 0, files: library.files.map(({ id, name, text, bytes }) =>
    ({ id, name, bytes: bytes ?? materialBytes(text) })) };
}
function materialTokens(text) {
  const stop = new Set("a an the is are was were of to in on for and or with what which who how does do this that from as it be".split(" "));
  return [...new Set((text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter(word => !stop.has(word)))];
}
function materialChunks(files) {
  const chunks = [];
  chunks.postings = new Map();
  for (const file of files) {
    for (let start = 0, number = 0; start < file.text.length; start += MATERIAL_PASSAGE_STRIDE, number++) {
      const text = file.text.slice(start, start + MATERIAL_PASSAGE_SIZE);
      const index = chunks.length;
      chunks.push({ id: file.id + ":" + number, name: file.name, text });
      for (const term of materialTokens(text)) {
        if (!chunks.postings.has(term)) chunks.postings.set(term, []);
        chunks.postings.get(term).push(index);
      }
    }
  }
  return chunks;
}
function retrieveMaterials(chunks, question) {
  // Rank by question terms, not option terms: distractors must not dominate retrieval.
  const terms = materialTokens(question);
  if (!terms.length) return [];
  const scores = new Map();
  for (const term of terms) {
    const matches = chunks.postings.get(term) || [];
    const weight = Math.log(1 + chunks.length / (1 + matches.length));
    for (const index of matches) scores.set(index, (scores.get(index) || 0) + weight);
  }
  const passages = [];
  const seenText = new Set();
  for (const [index] of [...scores].sort((a, b) => b[1] - a[1])) {
    const passage = chunks[index];
    if (seenText.has(passage.text)) continue;
    seenText.add(passage.text);
    passages.push(passage);
    if (passages.length === MATERIAL_PASSAGE_LIMIT) break;
  }
  return passages;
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
