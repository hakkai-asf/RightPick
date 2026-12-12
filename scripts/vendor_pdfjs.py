"""Fetch only the pinned PDF.js browser parser, worker and license. No npm install."""
import base64
import hashlib
import io
from pathlib import Path
import tarfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
VERSION = "6.5.438"
INTEGRITY = "vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA=="
URL = f"https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-{VERSION}.tgz"
with urlopen(URL, timeout=60) as response:
    archive = response.read()
if base64.b64encode(hashlib.sha512(archive).digest()).decode() != INTEGRITY:
    raise SystemExit("PDF.js archive integrity check failed")
with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as package:
    for source, destination in {
        "package/build/pdf.min.mjs": "pdfjs.min.mjs",
        "package/build/pdf.worker.min.mjs": "pdfjs.worker.min.mjs",
        "package/LICENSE": "pdfjs-LICENSE.txt",
    }.items():
        member = package.getmember(source)
        if not member.isfile():
            raise SystemExit("Expected a regular package member")
        (ROOT / destination).write_bytes(package.extractfile(member).read())
        print(destination)
