"""Build a reproducible, allowlisted RightPick ZIP."""

import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = tuple((ROOT / "scripts" / "extension-files.txt").read_text(encoding="utf-8").splitlines())
UNPACKED_DOCS = {"README.md", "PRIVACY.md", "RELEASE.md"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--store", action="store_true", help="Omit unpacked-install documentation from the ZIP.")
    parser.add_argument("--installers", action="store_true", help="Include offline Windows/macOS/Linux launchers.")
    parser.add_argument("destination", type=Path, nargs="?")
    args = parser.parse_args()
    if args.store and args.installers:
        parser.error("Installer files cannot be included in a Store build")
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    if manifest["manifest_version"] != 3:
        parser.error("Expected a Manifest V3 extension")
    suffix = "-store" if args.store else ""
    output = args.destination or ROOT / "dist" / f"rightpick-{manifest['version']}{suffix}.zip"
    output.parent.mkdir(parents=True, exist_ok=True)
    image_directory = ROOT / "docs" / "images"

    contents = {}
    for name in FILES:
        if args.store and name in UNPACKED_DOCS:
            continue
        if Path(name).name != name or not name:
            parser.error(f"Invalid release file: {name}")
        source = ROOT / name
        if source.is_symlink() or not source.is_file():
            parser.error(f"Missing or unsupported release file: {name}")
        data = source.read_bytes()
        contents[name] = data if source.suffix == ".png" else data.replace(b"\r\n", b"\n")

    if not args.store:
        for name in ("dashboard.png", "settings.png", "promo.png", "marquee.png"):
            contents[f"docs/images/{name}"] = (image_directory / name).read_bytes()
        for name in ("distribution.md", "permissions.md"):
            contents[f"docs/{name}"] = (ROOT / "docs" / name).read_bytes().replace(b"\r\n", b"\n")
    if args.installers:
        for name in ("install.cmd", "install.sh", "scripts/extension-files.txt"):
            data = (ROOT / name).read_bytes().replace(b"\r\n", b"\n")
            contents[name] = data.replace(b"\n", b"\r\n") if name.endswith(".cmd") else data

    with ZipFile(output, "w") as archive:
        for name, data in sorted(contents.items()):
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = (0o100755 if name == "install.sh" else 0o100644) << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)

    with ZipFile(output) as archive:
        if set(archive.namelist()) != set(contents) or any(
            archive.read(name) != data for name, data in contents.items()
        ):
            raise RuntimeError("ZIP does not match the release file list")
    print(output.resolve())


if __name__ == "__main__":
    main()
