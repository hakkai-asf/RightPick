#!/bin/sh
# Prepare a stable unpacked extension folder and open Chrome or Brave.
set -eu

source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
files="$source_dir/scripts/extension-files.txt"
requested=${1:-auto}
if [ "$#" -gt 1 ]; then
  printf '%s\n' 'Usage: sh install.sh [brave|chrome|--no-launch]' >&2
  exit 2
fi
case "$requested" in
  auto|brave|chrome|--no-launch) ;;
  *) printf '%s\n' 'Usage: sh install.sh [brave|chrome|--no-launch]' >&2; exit 2 ;;
esac

os=$(uname -s)
if [ -n "${RIGHTPICK_INSTALL_DIR:-}" ]; then
  target=$RIGHTPICK_INSTALL_DIR
else
  case "$os" in
    Darwin) target="$HOME/Library/Application Support/RightPick/extension" ;;
    Linux) target="${XDG_DATA_HOME:-$HOME/.local/share}/RightPick/extension" ;;
    *) printf '%s\n' 'Use install.cmd on Windows, or load the folder manually.' >&2; exit 1 ;;
  esac
fi
if [ ! -f "$files" ]; then
  printf '%s\n' 'Extract or clone the full RightPick repository first.' >&2
  exit 1
fi
while IFS= read -r file; do
  if [ ! -f "$source_dir/$file" ] || [ -L "$source_dir/$file" ]; then
    printf 'Missing or invalid source file: %s\n' "$file" >&2
    exit 1
  fi
done < "$files"
if [ -L "$target" ] || { [ -d "$target" ] && [ ! -f "$target/.rightpick-managed" ] &&
     [ -n "$(ls -A -- "$target")" ]; }; then
  printf 'Existing folder left alone. Load the source folder manually: %s\n' "$source_dir" >&2
  exit 1
fi
mkdir -p -- "$target"
: > "$target/.rightpick-managed"
while IFS= read -r file; do
  if [ -L "$target/$file" ]; then
    printf 'Refusing to overwrite a symbolic link: %s\n' "$target/$file" >&2
    exit 1
  fi
done < "$files"
while IFS= read -r file; do
  cp -- "$source_dir/$file" "$target/$file"
done < "$files"

printf '\nRightPick files are ready in %s\n' "$target"
printf '%s\n' '1. On the Extensions page, turn on Developer mode.' \
  '2. Click Load unpacked and select the folder above.' \
  '   If RightPick is already loaded from this folder, click Reload instead.'
[ "$requested" != "--no-launch" ] || exit 0

find_browser() {
  if [ "$os" = Darwin ]; then
    case "$1" in
      brave) app='Brave Browser' ;;
      chrome) app='Google Chrome' ;;
    esac
    for base in "/Applications" "$HOME/Applications"; do
      executable="$base/$app.app/Contents/MacOS/$app"
      if [ -x "$executable" ]; then printf '%s\n' "$executable"; return 0; fi
    done
  else
    case "$1" in
      brave) names='brave-browser brave-browser-stable brave' ;;
      chrome) names='google-chrome google-chrome-stable chromium chromium-browser' ;;
    esac
    for name in $names; do
      if executable=$(command -v "$name"); then printf '%s\n' "$executable"; return 0; fi
    done
  fi
  return 1
}

if [ "$requested" = auto ]; then
  processes=$(ps -A -o comm= 2>/dev/null || true)
  if printf '%s\n' "$processes" | grep -Eqi '(^|/)(brave|brave-browser(-stable)?|Brave Browser)$'; then
    order='brave chrome'
  elif printf '%s\n' "$processes" | grep -Eqi '(^|/)(chrome|chromium(-browser)?|google-chrome(-stable)?|Google Chrome)$'; then
    order='chrome brave'
  else
    order='brave chrome'
  fi
else
  order=$requested
fi

for kind in $order; do
  if executable=$(find_browser "$kind"); then
    "$executable" "$kind://extensions/" >/dev/null 2>&1 &
    exit 0
  fi
done
printf '%s\n' 'Could not locate a supported browser. Open brave://extensions/ or chrome://extensions/ manually.'
