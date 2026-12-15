import { test } from "node:test";
import assert from "node:assert/strict";
import { helperEnv } from "../src/cache.js";

// Runs on every system: it checks the environment handed to Windows
// PowerShell, not Windows itself (cache.test.mjs does that on Windows).
test("the cache helper gets Windows PowerShell's own module folder only", () => {
  const env = helperEnv({
    SystemRoot: "C:\\Windows",
    Path: "C:\\Windows\\System32",
    PSModulePath: "C:\\Program Files\\PowerShell\\7\\Modules;C:\\Users\\example\\Documents\\PowerShell\\Modules",
    psmodulepath: "C:\\Users\\example\\Documents\\WindowsPowerShell\\Modules",
  });
  assert.deepEqual(
    Object.keys(env).filter((k) => k.toLowerCase() === "psmodulepath"),
    ["PSModulePath"],
  );
  assert.equal(env.PSModulePath, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules");
  assert.equal(env.Path, "C:\\Windows\\System32");
});

test("the cache helper's module folder follows SystemRoot", () => {
  assert.equal(
    helperEnv({ SystemRoot: "D:\\Win" }).PSModulePath,
    "D:\\Win\\System32\\WindowsPowerShell\\v1.0\\Modules",
  );
  assert.equal(
    helperEnv({}).PSModulePath,
    "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules",
  );
});
