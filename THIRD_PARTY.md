# Third-party software

RightPick bundles Mozilla PDF.js **6.5.438** solely for local PDF text extraction.
`pdfjs.min.mjs` and `pdfjs.worker.min.mjs` are unmodified browser builds from
the official `pdfjs-dist` package. They are distributed under Apache-2.0;
the full notice is in [pdfjs-LICENSE.txt](pdfjs-LICENSE.txt), and license
headers remain in both bundles. RightPick's own code remains MIT licensed.

Source: https://github.com/mozilla/pdf.js/releases/tag/v6.5.438

The pinned archive URL and SHA-512 integrity are recorded in
`scripts/vendor_pdfjs.py`. Running that script reproduces these three files
without npm. Parser code is packaged with the extension, never loaded from
a CDN at runtime. No PDF viewer, remote document loader or cloud OCR service
is enabled by RightPick.
