// Temporary diagnostic for the DPAPI helper timeout seen on a Windows host.
// Removed before the pull request merges.
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
const ps = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
function run(label, script, { hide = true, extra = [] } = {}) {
  return new Promise((done) => {
    const t = Date.now();
    const child = spawn(ps, [...extra, "-NoProfile", "-NonInteractive", "-File", resolve(import.meta.dirname, script), "-Mode", "Protect"], { windowsHide: hide, stdio: ["pipe", "pipe", "pipe"] });
    let out = 0, err = "";
    const timer = setTimeout(() => { child.kill(); done(`${label}: TIMEOUT ${Date.now() - t}ms stderr=${JSON.stringify(err.slice(0, 300))}`); }, 20000);
    child.stdout.on("data", (c) => { out += c.length; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("close", (code) => { clearTimeout(timer); done(`${label}: exit ${code} out=${out}B ${Date.now() - t}ms stderr=${JSON.stringify(err.slice(0, 300))}`); });
    child.stdin.end("hello \u7814\u7a76");
  });
}
for (const [label, script, opts] of [
  ["A current", "current.ps1"],
  ["B current, windowsHide false", "current.ps1", { hide: false }],
  ["C no InputEncoding", "no-input-encoding.ps1"],
  ["D no OutputEncoding", "no-output-encoding.ps1"],
  ["E raw streams", "raw-streams.ps1"],
  ["F current, -InputFormat Text", "current.ps1", { extra: ["-InputFormat", "Text"] }],
]) console.log(await run(label, script, opts));
