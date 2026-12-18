/**
 * lab-image/smoke.sh holds both lab image targets to not carrying what
 * would make three unfixed findings in the Debian 13 base reachable:
 * the sqlite3 program (CVE-2026-119586), dpkg-source (CVE-2026-91094) and a
 * yi_US, CP1255 or CP1258 locale (CVE-2026-146838). The weekly scan reports
 * only findings with a fix, so these checks are the only thing that would
 * notice. This file keeps the three checks in the script, outside the part
 * that runs for the `full` target only, and runs the locale check against
 * stand-in `locale` programs, including one that fails, so the check is
 * shown to fail closed. No Docker; the real run is the image build.
 */
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SMOKE = readFileSync(path.join(repo, "lab-image", "smoke.sh"), "utf8");
const FULL_ONLY = SMOKE.indexOf('if [ "$target" = full ]; then');
const STEP = SMOKE.indexOf('step "unfixed base findings stay out of reach"');

const FUNCTION_LINE = SMOKE.split("\n").find((line) => line.startsWith("cp125x_locale_reachable() {"));

function localeCheck({ localeScript, env = {} }) {
  const dir = mkdtempSync(path.join(tmpdir(), "lab-unfixed-"));
  try {
    if (localeScript !== null) {
      const fake = path.join(dir, "locale");
      writeFileSync(fake, `#!/bin/sh\n${localeScript}\n`);
      chmodSync(fake, 0o755);
    }
    const script = `set -euo pipefail\n${FUNCTION_LINE}\nif cp125x_locale_reachable; then echo reachable; else echo clear; fi\n`;
    const result = spawnSync("/bin/bash", ["-c", script], {
      encoding: "utf8",
      // Only the stand-in on PATH, plus where grep lives; no real locale.
      env: { PATH: `${dir}:/usr/bin:/bin`, ...env },
    });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("lab-image/smoke.sh: unfixed base findings", () => {
  it("has the step, before the part that runs for `full` only", () => {
    expect(STEP).toBeGreaterThan(-1);
    expect(FULL_ONLY).toBeGreaterThan(-1);
    expect(STEP).toBeLessThan(FULL_ONLY);
  });

  it("checks for the sqlite3 program, dpkg-source and the locale, at the top level", () => {
    const lines = SMOKE.split("\n");
    for (const needle of ["command -v sqlite3", "command -v dpkg-source", "if cp125x_locale_reachable; then bad"]) {
      const line = lines.find((l) => l.includes(needle));
      expect(line, needle).toBeDefined();
      expect(line.startsWith("if "), `${needle} must not be indented inside another block`).toBe(true);
      expect(line).toContain(" bad ");
    }
    expect(FUNCTION_LINE).toBeDefined();
    const pkgLine = lines.find((l) => l.startsWith("for pkg in sqlite3 dpkg-dev locales-all; do"));
    expect(pkgLine, "the package check").toBeDefined();
    expect(pkgLine).toContain(" bad ");
    const dbLine = lines.find((l) => l.includes("dpkg-query -W -f='${db:Status-Status}' dpkg 2>"));
    expect(dbLine, "the package database check").toBeDefined();
    expect(dbLine.startsWith("if ")).toBe(true);
    expect(dbLine).toContain(" bad ");
    expect(lines.indexOf(dbLine)).toBeLessThan(lines.indexOf(pkgLine));
  });

  it("passes on an image with only the C and POSIX locales", () => {
    expect(localeCheck({ localeScript: 'printf "C\\nC.utf8\\nPOSIX\\n"' })).toBe("clear");
  });

  it("fails on an installed yi_US, CP1255 or CP1258 locale", () => {
    expect(localeCheck({ localeScript: 'printf "C\\nyi_US.cp1255\\n"' })).toBe("reachable");
    expect(localeCheck({ localeScript: 'printf "C\\nvi_VN.CP1258\\n"' })).toBe("reachable");
  });

  it("fails when the environment names such a locale", () => {
    expect(localeCheck({ localeScript: 'printf "C\\n"', env: { LANG: "yi_US.CP1255" } })).toBe("reachable");
    expect(localeCheck({ localeScript: 'printf "C\\n"', env: { LC_CTYPE: "vi_VN.cp1258" } })).toBe("reachable");
  });

  it("fails closed when locale -a cannot run", () => {
    expect(localeCheck({ localeScript: "exit 1" })).toBe("reachable");
  });
});
