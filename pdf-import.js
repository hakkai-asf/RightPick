"use strict";

let pdfParser;
async function extractPdfMaterial(file, progress) {
  // Loaded only during import. Documents never leave the browser for extraction.
  pdfParser ??= import("./pdfjs.min.mjs").catch(error => { pdfParser = undefined; throw error; });
  const parser = await pdfParser;
  parser.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("pdfjs.worker.min.mjs");
  const task = parser.getDocument({ data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false, useWorkerFetch: false, useWasm: false, disableFontFace: true,
    enableXfa: false, stopAtErrors: true });
  let timeout;
  try {
    const extraction = (async () => {
      const pdf = await task.promise;
      if (pdf.numPages > 1500) throw new Error("This PDF exceeds the 1,500-page import limit. Split it into smaller PDFs.");
      const parts = [];
      let size = 0;
      for (let number = 1; number <= pdf.numPages; number++) {
        progress("Reading " + file.name + " · page " + number + "/" + pdf.numPages);
        const page = await pdf.getPage(number);
        const content = await page.getTextContent();
        const lines = [];
        let previousY;
        for (const item of content.items) {
          if (typeof item.str !== "string") continue;
          const y = item.transform?.[5];
          if (previousY !== undefined && y !== undefined && Math.abs(y - previousY) > 3) lines.push("\n");
          lines.push(item.str, item.hasEOL ? "\n" : " ");
          previousY = y;
        }
        const text = "\n[Page " + number + "]\n" + lines.join("").replace(/[\t ]+\n/g, "\n").trim();
        if (content.items.some(item => typeof item.str === "string" && item.str.trim())) {
          parts.push(text);
          size += new TextEncoder().encode(text).length;
          if (size > 5 * 1024 * 1024) throw new Error("This PDF contains more than 5 MB of extracted text. Split it into smaller documents.");
        }
        page.cleanup();
      }
      if (!parts.length) throw new Error("This PDF has no readable text. Run OCR on scanned pages before attaching it.");
      return parts.join("\n");
    })();
    const deadline = new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("PDF extraction timed out. Split this document into smaller PDFs.")), 90000);
    });
    return await Promise.race([extraction, deadline]);
  } catch (error) {
    if (error?.name === "PasswordException") throw new Error("This PDF is password-protected. Attach an unlocked copy.");
    throw error;
  } finally {
    clearTimeout(timeout);
    await task.destroy().catch(() => {});
  }
}
