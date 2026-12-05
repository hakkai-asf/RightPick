import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const windows = process.platform === "win32";
const files = readFileSync(join(root, "scripts", "extension-files.txt"), "utf8").trim().split(/\r?\n/);

function runInstaller(target, environment = {}) {
  const result = spawnSync(windows ? "cmd.exe" : "sh",
    windows ? ["/d", "/c", "install.cmd", "--no-launch"] : ["./install.sh", "--no-launch"], {
      cwd: root,
      env: { ...process.env, RIGHTPICK_INSTALL_DIR: target || "", ...environment },
      encoding: "utf8",
      timeout: 30000
    });
  if (result.error) throw result.error;
  return result;
}

function scratch(t) {
  const folder = mkdtempSync(join(tmpdir(), "rightpick install "));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("launcher installs every file, then updates in place without writing through hard links", t => {
  const folder = scratch(t);
  const target = join(folder, "extension files");
  const first = runInstaller(target);
  assert.equal(first.status, 0, first.stderr || first.stdout);
  for (const file of files) {
    assert.deepEqual(readFileSync(join(target, file)), readFileSync(join(root, file)), file);
  }

  const outside = join(folder, "other-settings.json");
  const installedManifest = join(target, "manifest.json");
  writeFileSync(outside, "separate file");
  unlinkSync(installedManifest);
  linkSync(outside, installedManifest);
  const update = runInstaller(target);
  assert.equal(update.status, 0, update.stderr || update.stdout);
  assert.equal(readFileSync(outside, "utf8"), "separate file");
  assert.deepEqual(readFileSync(installedManifest), readFileSync(join(root, "manifest.json")));
  assert.equal(existsSync(join(target, ".rightpick-staging")), false);
});

test("launcher leaves an unmanaged or linked directory alone", t => {
  const folder = scratch(t);
  const unmanaged = join(folder, "unmanaged");
  mkdirSync(unmanaged);
  writeFileSync(join(unmanaged, "keep.txt"), "keep");
  assert.notEqual(runInstaller(unmanaged).status, 0);
  assert.equal(readFileSync(join(unmanaged, "keep.txt"), "utf8"), "keep");
  assert.equal(existsSync(join(unmanaged, "manifest.json")), false);

  const actual = join(folder, "other directory");
  const linked = join(folder, "linked directory");
  mkdirSync(actual);
  symlinkSync(actual, linked, windows ? "junction" : "dir");
  assert.notEqual(runInstaller(linked).status, 0);
  assert.equal(existsSync(join(actual, "manifest.json")), false);
});

test("Linux default installation uses the configured Desktop, including spaces and a disabled Desktop", {
  skip: process.platform !== "linux"
}, t => {
  const folder = scratch(t);
  const bin = join(folder, "bin");
  const home = join(folder, "home");
  mkdirSync(bin);
  mkdirSync(home);
  const xdg = join(bin, "xdg-user-dir");
  writeFileSync(xdg, '#!/bin/sh\nprintf "%s\\n" "$TEST_DESKTOP"\n');
  chmodSync(xdg, 0o755);
  for (const desktop of [join(home, "Localized Desktop"), home]) {
    const result = runInstaller(undefined, { HOME: home, PATH: bin + ":" + process.env.PATH, TEST_DESKTOP: desktop });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const target = join(desktop === home ? join(home, "Desktop") : desktop, "RightPick");
    for (const file of files) {
      assert.deepEqual(readFileSync(join(target, file)), readFileSync(join(root, file)), file);
    }
  }
});
