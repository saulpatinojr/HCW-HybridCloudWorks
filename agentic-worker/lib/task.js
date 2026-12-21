/**
 * The Windows scheduled task that runs the worker in the background.
 *
 * `register-task` makes one task, TASK_NAME, for the signed-in user:
 *
 *  - It starts when that user signs in (and once now), and keeps running with no
 *    time limit (a task's default limit is 3 days, after which Windows stops it).
 *  - It runs as that user, in their session, without administrator rights. That
 *    matters: the worker token is in that user's Credential Manager, which a task
 *    run as another account, or with "do not store password", cannot read.
 *  - It runs `node.exe index.js run` through Windows PowerShell with
 *    `-WindowStyle Hidden`, so no console window stays open (one may flash for a
 *    moment at sign-in).
 *  - It asks Windows to restart the task up to 3 times a minute apart if it fails
 *    (RestartOnFailure). Microsoft's page says only "if the task fails"; whether a
 *    worker that exits with an error counts has not been tried on Windows. A second
 *    copy is never started beside a running one.
 *  - If the task already exists, it is stopped first, so the copy that starts
 *    afterwards runs the new program and reads the settings and the model key
 *    again (with one-copy-at-a-time, starting a task that is still running does
 *    nothing). Stopping ends the worker without warning, so a job it holds is not
 *    handed back: the site gives it out again once its 5-minute hold runs out.
 *  - It also runs on battery, and starts late if the computer was off at sign-in.
 *
 * `unregister-task` stops it and removes it. Both build their PowerShell here and
 * run it with credentials.js's runner; neither carries a secret.
 */
import { powershellPath } from './credentials.js';
import { TASK_NAME } from './constants.js';

/** A PowerShell single-quoted string: a ' inside is written twice. */
export const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;

/** The arguments the task gives Windows PowerShell to start the worker. */
export function taskArguments({ nodePath, scriptPath }) {
  const command = `& ${psQuote(nodePath)} ${psQuote(scriptPath)} run`;
  return `-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command "${command}"`;
}

/** The script that stops the task if it runs, registers (or replaces) it, then starts it. */
export function registerScript({ nodePath, scriptPath, workingDirectory, env = process.env }) {
  return `$ErrorActionPreference = 'Stop'
$existing = Get-ScheduledTask -TaskName ${psQuote(TASK_NAME)} -ErrorAction SilentlyContinue
if ($existing) { Stop-ScheduledTask -TaskName ${psQuote(TASK_NAME)} -ErrorAction SilentlyContinue }
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute ${psQuote(powershellPath(env))} -Argument ${psQuote(taskArguments({ nodePath, scriptPath }))} -WorkingDirectory ${psQuote(workingDirectory)}
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName ${psQuote(TASK_NAME)} -Description 'Takes Agentic AI jobs from the site and runs them on the model on this computer.' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName ${psQuote(TASK_NAME)}
`;
}

/** The script that stops and removes the task (no error when there is none). */
export function unregisterScript() {
  return `$ErrorActionPreference = 'Stop'
$task = Get-ScheduledTask -TaskName ${psQuote(TASK_NAME)} -ErrorAction SilentlyContinue
if ($task) {
  Stop-ScheduledTask -TaskName ${psQuote(TASK_NAME)} -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName ${psQuote(TASK_NAME)} -Confirm:$false
}
`;
}
