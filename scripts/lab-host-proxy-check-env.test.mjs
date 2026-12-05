/**
 * The agent proxy check's job runs without Azure Arc's OPENSSL_CONF (#2070).
 *
 * A bootstrap started through Azure Arc inherits OPENSSL_CONF from the Arc
 * agent. It points at /var/lib/GuestConfig/openssl.cnf, which only root may
 * read. The check runs one job as the agent user with Node, and Node opens
 * that file at start, so every Arc run stopped there with exit 13 while an
 * SSH run passed. CI runs the check's script directly, never through Arc, so
 * it cannot see this; this test holds the task's own command instead: it
 * must drop OPENSSL_CONF and still set the agent unit's two variables.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const TASKS = join(
  REPO,
  "lab-host/ansible/roles/privilege_checks/tasks/main.yml",
);

/** The argv of the task that runs the proxy check as the agent user. */
function proxyCheckArgv() {
  const tasks = parse(readFileSync(TASKS, "utf8"));
  const task = tasks.find((t) =>
    t?.["ansible.builtin.command"]?.argv?.some((a) =>
      String(a).endsWith("hcw-labs-agent-proxy-check.mjs"),
    ),
  );
  expect(
    task,
    "the proxy check task in privilege_checks/tasks/main.yml",
  ).toBeTruthy();
  return task["ansible.builtin.command"].argv.map(String);
}

describe("the agent proxy check runs with the environment the agent unit has", () => {
  it("drops OPENSSL_CONF through env before Node starts", () => {
    const argv = proxyCheckArgv();
    const env = argv.indexOf("env");
    const node = argv.indexOf("/usr/bin/node");
    expect(env).toBeGreaterThan(-1);
    expect(node).toBeGreaterThan(env);
    const envArgs = argv.slice(env + 1, node);
    const unset = envArgs.indexOf("-u");
    expect(unset, "env -u OPENSSL_CONF").toBeGreaterThan(-1);
    expect(envArgs[unset + 1]).toBe("OPENSSL_CONF");
  });

  it("still sets the unit variables DOCKER_HOST and TMPDIR", () => {
    const argv = proxyCheckArgv();
    const envArgs = argv.slice(
      argv.indexOf("env") + 1,
      argv.indexOf("/usr/bin/node"),
    );
    expect(envArgs.some((a) => a.startsWith("DOCKER_HOST=unix://"))).toBe(true);
    expect(envArgs.some((a) => a.startsWith("TMPDIR="))).toBe(true);
  });
});
