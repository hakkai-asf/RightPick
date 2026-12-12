"""Prepare a versioned offline installer ZIP, release notes and SHA-256 checksum."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
version = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    raise SystemExit("Expected a three-part release version")
if len(sys.argv) > 1 and sys.argv[1] != "v" + version:
    raise SystemExit("Tag does not match manifest version")
destination = ROOT / "dist" / ("rightpick-" + version + ".zip")
subprocess.run([sys.executable, str(ROOT / "scripts/package.py"), "--installers", str(destination)], check=True)
digest = hashlib.sha256(destination.read_bytes()).hexdigest()
(ROOT / "dist/SHA256SUMS.txt").write_text(digest + "  " + destination.name + "\n", encoding="utf-8")
release = (ROOT / "RELEASE.md").read_text(encoding="utf-8")
match = re.search(r"^## " + re.escape(version) + r"\s*\n(.*?)(?=^## |\Z)", release, re.M | re.S)
if not match:
    raise SystemExit("Release notes are missing for " + version)
notes = match.group(1).strip() + "\n\n" + (
    "Download and extract **" + destination.name + "**. Run `install.cmd` on Windows or "
    "`sh install.sh` on macOS/Linux, then enable Developer mode and select **Load unpacked** "
    "in your browser's Extensions page. Existing users should update the same folder and click Reload. "
    "Saved API keys stay in your original browser profile. GitHub releases do not automatically update unpacked installs.\n\n"
    "Created by Harry Lagto (Hakkai). SHA-256 is provided in SHA256SUMS.txt.\n"
)
(ROOT / "dist/release-notes.md").write_text(notes, encoding="utf-8")
