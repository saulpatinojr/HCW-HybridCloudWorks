// Temporary diagnostic for the DPAPI helper timeout seen on a Windows host.
// Removed before the pull request merges.
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
const ps = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
function run(label, script, { hide = true, extra = [], env = process.env, stdin = "pipe" } = {}) {
  return new Promise((done) => {
    const t = Date.now();
    const child = spawn(ps, [...extra, "-NoProfile", "-NonInteractive", "-File", resolve(import.meta.dirname, script), "-Mode", "Protect"], { windowsHide: hide, env, stdio: [stdin, "pipe", "pipe"] });
    let out = 0, err = "";
    const timer = setTimeout(() => { child.kill(); done(`${label}: TIMEOUT ${Date.now() - t}ms stderr=${JSON.stringify(err.slice(0, 300))}`); }, 20000);
    child.stdout.on("data", (c) => { out += c.length; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("close", (code) => { clearTimeout(timer); done(`${label}: exit ${code} out=${out}B ${Date.now() - t}ms stderr=${JSON.stringify(err.slice(0, 300))}`); });
    child.stdin?.on("error", () => {}); // a probe that never reads stdin closes the pipe early
    child.stdin?.end("hello \u7814\u7a76");
  });
}
const noPs7 = { ...process.env };
for (const k of Object.keys(noPs7)) if (/^PSModulePath$/i.test(k)) delete noPs7[k];
console.log(`parent shell looks like PowerShell 7: ${/PowerShell[\\/]7/i.test(process.env.PSModulePath || "")}`);
for (const [label, script, opts] of [
  ["A current", "current.ps1"],
  ["B current, windowsHide false", "current.ps1", { hide: false }],
  ["C no InputEncoding", "no-input-encoding.ps1"],
  ["D no OutputEncoding", "no-output-encoding.ps1"],
  ["E raw streams", "raw-streams.ps1"],
  ["F current, -InputFormat Text", "current.ps1", { extra: ["-InputFormat", "Text"] }],
  ["G current, PSModulePath removed", "current.ps1", { env: noPs7 }],
  ["H trivial script, stdin piped", "trivial.ps1"],
  ["I trivial script, stdin ignored", "trivial.ps1", { stdin: "ignore" }],
  ["J trivial script, PSModulePath removed", "trivial.ps1", { env: noPs7 }],
]) console.log(await run(label, script, opts));
