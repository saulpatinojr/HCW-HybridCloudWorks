/**
 * The smoke payload's connectivity block resolves to the same release
 * online and offline, every block passes the inputs its release requires
 * (#1868), and smoke.sh's own per-module roots take their inputs from those
 * blocks (#2005).
 *
 * lab-image/smoke/terraform-validate-payload/main.tf is validated offline
 * by smoke.sh, where each block resolves to the copy the image vendors
 * (lab-image/versions.env). The connectivity block used to be a window,
 * `>= 0.18.0, < 0.19.0`: offline that was the vendored 0.18.1, but online,
 * with network, Terraform picked the newest 0.18.x. 0.18.2 added a required
 * `location` input that 0.18.1 does not declare, so the same block passed
 * offline and failed online ("The argument "location" is required"), and
 * no block can pass on both: 0.18.1 refuses `location` as an unsupported
 * argument. So the block is pinned to exactly the vendored version, and
 * this file holds it there.
 *
 * It also holds every builder module's block to AVM_REQUIRED_INPUTS in
 * avmVersions.js, the hand-written list of inputs a release started to
 * require: every row that applies at the vendored version is set, and none
 * that does not (an input the older release lacks fails `terraform init`).
 * The weekly update adds the input when it moves the pin, so a bump that
 * skipped it is red here.
 *
 * smoke.sh also validates each builder module alone, from a root it
 * generates. That root's inputs were a second hand-written list inside
 * smoke.sh, which the weekly update did not know about: when the pin moved
 * to 0.18.4 the payload gained `location` and the generated root did not,
 * and the image build failed. The root now reads the payload's block
 * (lab-image/smoke/module-inputs.py), and this file holds smoke.sh to that
 * and runs the reader.
 *
 * The cases that prove the check goes red build their own payload text.
 * They used to edit the committed payload and assume what it held (a block
 * at 0.18.1 with no `location`); the first bump that really added
 * `location` turned one of them red for a reason that had nothing to do
 * with the bump.
 *
 * Reads files and runs one Python script on them; no network and no
 * Terraform. The real validate is smoke.sh in the image build.
 */
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AVM_MODULES,
  AVM_MODULE_NAMES,
  AVM_REQUIRED_INPUTS,
  requiredInputs,
} from "../frontend/src/lib/landingZone/avmVersions.js";

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const PAYLOAD_PATH = "lab-image/smoke/terraform-validate-payload/main.tf";
const PAYLOAD_FILE = path.join(
  repo,
  "lab-image",
  "smoke",
  "terraform-validate-payload",
  "main.tf",
);
const PAYLOAD = readFileSync(PAYLOAD_FILE, "utf8");
const ENV = readFileSync(path.join(repo, "lab-image", "versions.env"), "utf8");
const SMOKE = readFileSync(path.join(repo, "lab-image", "smoke.sh"), "utf8");
const MODULE_INPUTS = path.join(
  repo,
  "lab-image",
  "smoke",
  "module-inputs.py",
);
const CONNECTIVITY = "avm-ptn-alz-connectivity-hub-and-spoke-vnet";

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const envKey = (name) => name.toUpperCase().replace(/-/g, "_");

/** The version versions.env vendors for a builder module, or null. */
function vendoredVersion(env, name) {
  const match = new RegExp(`^${envKey(name)}_VERSION=(\\S+)$`, "m").exec(env);
  return match ? match[1] : null;
}

/** The text of the payload's block for a module: `{ version, body }`, or null. */
function payloadBlock(payload, name) {
  const source = new RegExp(
    `source\\s*=\\s*"Azure/${escaped(name)}/azurerm"`,
  ).exec(payload);
  if (!source) return null;
  // From the `module "…" {` line above the source to the lone `}` below it.
  const start = payload.lastIndexOf('\nmodule "', source.index) + 1;
  const end = payload.indexOf("\n}", source.index);
  const body = payload.slice(start, end === -1 ? payload.length : end + 2);
  const version = /^\s*version\s*=\s*"([^"]+)"/m.exec(body);
  return { body, version: version ? version[1] : null };
}

const sets = (body, input) =>
  new RegExp(`^\\s*${escaped(input)}\\s*=`, "m").test(body);

/**
 * How one module's block disagrees with AVM_REQUIRED_INPUTS at the version
 * the image vendors: a required input it leaves out, or one it sets that
 * the vendored release does not declare yet. One sentence each.
 */
function inputProblems({ payload, env }, name) {
  const block = payloadBlock(payload, name);
  if (!block) return [`${PAYLOAD_PATH} has no block for ${name}`];
  const vendored = vendoredVersion(env, name);
  const problems = [];
  const needed = requiredInputs(name, vendored).map((row) => row.input);
  for (const input of needed) {
    if (!sets(block.body, input)) {
      problems.push(
        `${PAYLOAD_PATH}'s ${name} block does not set ${input}, which ${vendored} requires`,
      );
    }
  }
  const later = AVM_REQUIRED_INPUTS.filter(
    (row) => row.module === name && !needed.includes(row.input),
  );
  for (const row of later) {
    if (sets(block.body, row.input)) {
      problems.push(
        `${PAYLOAD_PATH}'s ${name} block sets ${row.input}, which ${vendored} does not declare (it arrived in ${row.since})`,
      );
    }
  }
  return problems;
}

/** Every way the payload's connectivity block disagrees with the image. One sentence each. */
function connectivityProblems({ payload, env }) {
  const block = payloadBlock(payload, CONNECTIVITY);
  if (!block) return [`${PAYLOAD_PATH} has no block for ${CONNECTIVITY}`];
  const vendored = vendoredVersion(env, CONNECTIVITY);
  const problems = [];
  if (block.version !== vendored) {
    problems.push(
      `${PAYLOAD_PATH} asks for ${CONNECTIVITY} "${block.version}", and the image vendors ${vendored}; pin it to exactly "${vendored}" so online and offline validate the same release`,
    );
  }
  return [...problems, ...inputProblems({ payload, env }, CONNECTIVITY)];
}

describe("the smoke payload validates the release the image vendors (#1868)", () => {
  it("agrees with the image and the builder", () => {
    expect(connectivityProblems({ payload: PAYLOAD, env: ENV })).toEqual([]);
  });

  it("pins the connectivity block to exactly the builder pin and the vendored version", () => {
    const { version } = payloadBlock(PAYLOAD, CONNECTIVITY);
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(version).toBe(vendoredVersion(ENV, CONNECTIVITY));
    expect(version).toBe(AVM_MODULES[CONNECTIVITY].version);
  });

  it.each(AVM_MODULE_NAMES)(
    "%s: its block sets every input its vendored release requires, and none it does not declare",
    (name) => {
      expect(inputProblems({ payload: PAYLOAD, env: ENV }, name)).toEqual([]);
    },
  );
});

describe("the check goes red on the drift #1868 found", () => {
  /**
   * A payload and a versions.env built for the case, whatever the committed
   * files hold today: the connectivity block at `version`, with exactly one
   * `location` line or none. Everything else is the committed text, so the
   * helpers above still read a real file's shape.
   */
  const connectivityBlock = (version, location) =>
    [
      'module "connectivity" {',
      `  source  = "Azure/${CONNECTIVITY}/azurerm"`,
      `  version = "${version}"`,
      ...(location ? ["", '  location = "centralus"'] : []),
      "}",
    ].join("\n");
  const payloadWith = (version, { location }) => {
    const { body } = payloadBlock(PAYLOAD, CONNECTIVITY);
    const built = PAYLOAD.replace(body, connectivityBlock(version, location));
    // The case must be the one its name says, not an accident of the edit.
    const block = payloadBlock(built, CONNECTIVITY);
    expect(block.version).toBe(version);
    expect(block.body.match(/^\s*location\s*=/gm) ?? []).toHaveLength(
      location ? 1 : 0,
    );
    return built;
  };
  const envAt = (version) => {
    const env = ENV.replace(
      new RegExp(`^(${envKey(CONNECTIVITY)}_VERSION=)\\S+$`, "m"),
      `$1${version}`,
    );
    expect(vendoredVersion(env, CONNECTIVITY)).toBe(version);
    return env;
  };

  it("replaces exactly the committed connectivity block when it builds a case", () => {
    const { body } = payloadBlock(PAYLOAD, CONNECTIVITY);
    expect(PAYLOAD.split(body)).toHaveLength(2);
    const built = payloadWith("0.18.4", { location: true });
    for (const name of AVM_MODULE_NAMES.filter((n) => n !== CONNECTIVITY)) {
      expect(payloadBlock(built, name)).toEqual(payloadBlock(PAYLOAD, name));
    }
  });

  it("fails the window the payload had, which resolves differently online", () => {
    // 0.18.1 is inside the window, so the window is the only thing wrong.
    const payload = payloadWith(">= 0.18.0, < 0.19.0", { location: false });
    expect(connectivityProblems({ payload, env: envAt("0.18.1") })).toEqual([
      `${PAYLOAD_PATH} asks for ${CONNECTIVITY} ">= 0.18.0, < 0.19.0", and the image vendors 0.18.1; pin it to exactly "0.18.1" so online and offline validate the same release`,
    ]);
  });

  it("fails a bump to 0.18.4 that left location out, and passes it with location", () => {
    const env = envAt("0.18.4");
    expect(
      connectivityProblems({
        payload: payloadWith("0.18.4", { location: false }),
        env,
      }),
    ).toEqual([
      `${PAYLOAD_PATH}'s ${CONNECTIVITY} block does not set location, which 0.18.4 requires`,
    ]);
    expect(
      connectivityProblems({
        payload: payloadWith("0.18.4", { location: true }),
        env,
      }),
    ).toEqual([]);
  });

  it("fails location on 0.18.1, which does not declare it, and passes 0.18.1 without it", () => {
    const env = envAt("0.18.1");
    expect(
      connectivityProblems({
        payload: payloadWith("0.18.1", { location: true }),
        env,
      }),
    ).toEqual([
      `${PAYLOAD_PATH}'s ${CONNECTIVITY} block sets location, which 0.18.1 does not declare (it arrived in 0.18.2)`,
    ]);
    expect(
      connectivityProblems({
        payload: payloadWith("0.18.1", { location: false }),
        env,
      }),
    ).toEqual([]);
  });

  it("fails a payload that lost the connectivity block", () => {
    const { body } = payloadBlock(PAYLOAD, CONNECTIVITY);
    const payload = PAYLOAD.replace(body, "");
    expect(connectivityProblems({ payload, env: ENV })).toEqual([
      `${PAYLOAD_PATH} has no block for ${CONNECTIVITY}`,
    ]);
  });
});

describe("smoke.sh's per-module roots take their inputs from the payload (#2005)", () => {
  /**
   * Run lab-image/smoke/module-inputs.py the way smoke.sh does, with the
   * repository's lib. Python is told to write no `__pycache__`: one left in
   * lab-image/lib would be copied into the image, whose build refuses
   * anything there that is not a `.py` file.
   */
  const moduleInputs = (file, name) =>
    spawnSync("python3", [MODULE_INPUTS, file, name], {
      encoding: "utf8",
      env: {
        ...process.env,
        HCW_LIB: path.join(repo, "lab-image", "lib"),
        PYTHONDONTWRITEBYTECODE: "1",
      },
    });
  /** The lines of a block that are neither its header, source, version, closing brace nor blank. */
  const argumentLines = (body) =>
    body
      .split("\n")
      .slice(1, -1)
      .filter(
        (line) => line.trim() !== "" && !/^\s*(source|version)\s*=/.test(line),
      );
  const inTempFile = (text, run) => {
    const dir = mkdtempSync(path.join(tmpdir(), "hcw-smoke-inputs-"));
    try {
      const file = path.join(dir, "main.tf");
      writeFileSync(file, text);
      return run(file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("smoke.sh reads each root's inputs with module-inputs.py and keeps no list of its own", () => {
    expect(SMOKE).toContain(
      'payload_tf="$here/smoke/terraform-validate-payload/main.tf"',
    );
    expect(SMOKE).toContain(
      'python3 "$here/smoke/module-inputs.py" "$payload_tf" "${builder%@*}"',
    );
    // The hand-written list was a `case` on the module name with one
    // `location = "centralus"` per module. Neither may come back.
    expect(SMOKE).not.toMatch(/builder_inputs/);
    expect(SMOKE).not.toMatch(/^\s*avm-[a-z0-9-]+\)\s*$/m);
    expect(SMOKE).not.toMatch(/centralus/);
  });

  it("a root whose inputs cannot be read is a failure, not a root with no inputs", () => {
    const start = SMOKE.indexOf("avm_root() {");
    const body = SMOKE.slice(start, SMOKE.indexOf("\n}\n", start));
    expect(start).toBeGreaterThan(-1);
    expect(body).toMatch(
      /if ! inputs="\$\(python3 [^\n]+\)"; then\n\s+bad "no inputs for /,
    );
  });

  it.each(AVM_MODULE_NAMES)(
    "%s: the reader prints its block's arguments, with every required input among them",
    (name) => {
      const result = moduleInputs(PAYLOAD_FILE, name);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      const printed = result.stdout.split("\n").filter((line) => line !== "");
      expect(printed).toEqual(argumentLines(payloadBlock(PAYLOAD, name).body));
      expect(printed.length).toBeGreaterThan(0);
      for (const { input } of requiredInputs(
        name,
        vendoredVersion(ENV, name),
      )) {
        expect(printed.some((line) => sets(line, input))).toBe(true);
      }
    },
  );

  it("keeps a nested value whole and leaves a nested source alone", () => {
    const text = [
      'module "a" {',
      '  source  = "Azure/avm-example/azurerm"',
      '  version = "1.2.3"',
      "",
      "  settings = {",
      '    source  = "inner"',
      '    version = "kept"',
      "  }",
      '  location = "centralus"',
      "}",
      "",
    ].join("\n");
    const result = inTempFile(text, (file) => moduleInputs(file, "avm-example"));
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      [
        "  settings = {",
        '    source  = "inner"',
        '    version = "kept"',
        "  }",
        '  location = "centralus"',
        "",
      ].join("\n"),
    );
  });

  it("refuses a file with no block for the module, or with two", () => {
    const { body } = payloadBlock(PAYLOAD, CONNECTIVITY);
    const none = inTempFile(PAYLOAD.replace(body, ""), (file) =>
      moduleInputs(file, CONNECTIVITY),
    );
    expect(none.status).toBe(1);
    expect(none.stdout).toBe("");
    expect(none.stderr).toContain(
      `calls Azure/${CONNECTIVITY} 0 times, not once`,
    );

    const twice = inTempFile(
      `${PAYLOAD}\n${body.replace('module "connectivity"', 'module "again"')}\n`,
      (file) => moduleInputs(file, CONNECTIVITY),
    );
    expect(twice.status).toBe(1);
    expect(twice.stdout).toBe("");
    expect(twice.stderr).toContain(
      `calls Azure/${CONNECTIVITY} 2 times, not once`,
    );
  });
});
