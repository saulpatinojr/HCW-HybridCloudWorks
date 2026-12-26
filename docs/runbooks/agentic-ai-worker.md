# Agentic AI worker: install, run, rotate and remove

This page is for whoever looks after the **Agentic AI worker**: a small program that runs on one Windows computer
(called "the worker's computer" below), takes AI jobs that the site has queued, runs each one on a language model
that runs on that same computer, and sends the answer back. The site never connects to the worker's computer. The
worker asks the site for work, a few times a minute when it is quiet and less often after that.

Why it exists, and every decision behind it, is in
[ADR 0052](../decisions/0052-agentic-ai-local-worker.md). The exact messages the worker and the site exchange are in
the [Agentic AI job contract](../architecture/agentic-ai-job-contract.md). You do not need either to follow this page.

The program itself is the [`agentic-worker/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/agentic-worker)
folder of this repository. It has no packages to install: it needs only Node.js.

Every command on this page is **Windows PowerShell**, one line, typed at a normal (not administrator) PowerShell
window on the worker's computer, signed in as the person whose account will run the worker.

## What you need first

- **Node.js 26.13 or newer** on the worker's computer. Microsoft's own pages install it with WinGet (Windows'
  built-in package installer); see [Install Node.js on Windows](https://learn.microsoft.com/windows/dev-environment/javascript/nodejs-on-windows)
  for the other ways.

  ```powershell
  winget install OpenJS.NodeJS --source winget
  ```

  Close PowerShell and open a new window, then check the version:

  ```powershell
  node --version
  ```

  You should see `v26.13.0` or a higher number. If you see an older number, or "not recognized", install Node.js 26
  again from the page linked above, then open a new window.

- **A local model server** on the same computer: any program that serves a language model through the common
  "OpenAI-compatible" web interface (it answers `/v1/models` and `/v1/chat/completions`). Most local model programs
  can do this; turn it on in its settings and note the address it shows, for example `http://127.0.0.1:8080/v1`.
  The worker only accepts an address on the computer itself (`localhost`, `127.0.0.1` or `[::1]`). An address on the
  local network, such as `192.168.1.5`, is refused on purpose: the model is not meant to be reachable from other
  machines.
- **Admin access to the site** with the `super_admin` role, to make the worker token on the Agentic AI card.

## 1. Install the worker

1. Download the repository and copy the worker into its folder, `%LOCALAPPDATA%\HCW\agentic-worker\app`. This
   replaces that `app` folder if it is already there; your settings and log, one folder up, are kept.

   ```powershell
   $ProgressPreference = 'SilentlyContinue'; $d = "$env:LOCALAPPDATA\HCW\agentic-worker"; $z = "$env:LOCALAPPDATA\HCW\dl.zip"; $x = "$env:LOCALAPPDATA\HCW\dl"; New-Item -ItemType Directory -Force $d | Out-Null; Invoke-WebRequest https://github.com/saulpatinojr/HCW-HybridCloudWorks/archive/refs/heads/main.zip -OutFile $z; Expand-Archive $z $x -Force; Remove-Item "$d\app" -Recurse -Force -ErrorAction SilentlyContinue; Copy-Item "$x\HCW-HybridCloudWorks-main\agentic-worker" "$d\app" -Recurse; Remove-Item $z, $x -Recurse -Force
   ```

   It downloads the whole repository (some tens of megabytes) and keeps only the worker. The first part turns off
   PowerShell's progress bar, which otherwise makes the download in Windows PowerShell very slow. The download is
   unpacked into a short folder, `%LOCALAPPDATA%\HCW\dl`, because some files in the repository have long names and
   Windows refuses paths longer than 260 characters; the longest file name in the repository is about 145
   characters, so this only goes wrong for a very long Windows user name. The copy is taken from the `main` branch
   over HTTPS from GitHub; nothing else checks the files. When it worked, it prints nothing, and this shows the
   program's help line:

   ```powershell
   node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" help
   ```

   You should see `HCW Agentic AI worker 0.1.0. Commands: run, check, ...`. If you see "Cannot find module", the
   copy did not finish: run the first line again. If `Expand-Archive` says a path is too long, tell whoever looks
   after this page; the worker is not installed yet.

2. Write the settings file. The line asks for the port your model server shows (the number after the last `:` in
   its address, for example `8080`); type it and press Enter.

   ```powershell
   $port = Read-Host 'Model server port'; @{ modelUrl = "http://127.0.0.1:$port/v1" } | ConvertTo-Json | Set-Content -Encoding utf8 "$env:LOCALAPPDATA\HCW\agentic-worker\config.json"
   ```

   It prints nothing when it worked. If `check` (step 4) later says the model server did not answer, run this line
   again with the right port.

   The settings file holds no secret. What else it can hold:

   | Setting | What it is | When you need it |
   | --- | --- | --- |
   | `modelUrl` | The model server's address, ending in `/v1`. Must be on this computer. | Always. |
   | `model` | The model's name as the model server lists it. | Only when the server lists more than one model; the worker otherwise uses the only one. |
   | `siteUrl` | The site's API address. | Never in normal use; the default is the live site. |
   | `logPath` | Where the log file goes. | Only to move it from the default (below). |
   | `pollIdleMs`, `pollIdleMaxMs` | How long to wait between asks when there is no work (30 seconds, then 2 minutes after ten empty answers). | Only to ask less often; they cannot be set lower. |
   | `modelTimeoutMs` | How long one model answer may take (20 minutes; at most 25). | Only for a very slow model. |

   You only need `model` when `check` (step 4) says the model server lists more than one model; it prints their
   names in brackets. Then run this line, type one of those names exactly, and press Enter. It adds `model` to the
   settings file and keeps `modelUrl`:

   ```powershell
   $m = Read-Host 'Model name, as check printed it'; $f = "$env:LOCALAPPDATA\HCW\agentic-worker\config.json"; $c = Get-Content $f -Raw | ConvertFrom-Json; $c | Add-Member -NotePropertyName model -NotePropertyValue $m -Force; $c | ConvertTo-Json | Set-Content -Encoding utf8 $f
   ```

## 2. Make the worker token on the site

The worker token is the password the worker shows the site. It starts with `hcwaw_`, works for 180 days, and can
only take and answer Agentic AI jobs: it opens no other page or route of the site.

1. Open [Integrations, Services, Gen AI](https://hybridcloudworks.com/admin/integrations?tab=services&group=gen-ai)
   and find the **Agentic AI** card. Its token box is near the bottom of the card.
2. In **Worker name (lower-case letters, digits and dashes)**, type `worker-1`. The name only tells your workers
   apart on the card; the worker program does not need to know it, because the token carries it. Do not use a
   personal name or the computer's name.
3. Press **Make a token**. The token is shown **once**. Keep the page open until step 3 of this page ("Store the
   token") is done. If the page closes first, there is no way to see the token again: press **Replace** on the
   `worker-1` row to make a new one.
4. Copy the token. Do not paste it into chat, an email, an issue or a file.

## 3. Store the token on the worker's computer

The token goes into **Windows Credential Manager** (Windows' own protected store for passwords, readable only by
your account on this computer), under the name `HCW-AgenticAI-WorkerToken`. The worker never writes it to a file or
a log.

```powershell
node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" store-token
```

It asks for the token. Paste it and press Enter; nothing shows while you paste, on purpose. You should see
`Stored. The worker reads it at its next request; no restart is needed.` If it says the value does not look like a
worker token, copy it again from the card (it starts with `hcwaw_`).

If your model server needs its own key, store it the same way. Most local model servers need none; skip this when
yours does not:

```powershell
node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" store-model-key
```

The worker reads the model key once when it starts, so after changing it, run `register-task` (step 5) again:
it stops the running worker and starts it again, and the new copy reads the new key. If the worker was in the middle
of a job, that job is not handed back; the site gives it out again after about 5 minutes and counts it as one try.

On Windows the worker reads the token and the model key **only** from Credential Manager. The environment variables
`HCW_AGENTIC_WORKER_TOKEN` and `HCW_AGENTIC_MODEL_KEY` are ignored there, because Windows keeps a lasting user
variable as plain text. They are read only on other systems, which have no Credential Manager (the tests use them).

Microsoft describes the store the worker uses on
[CredWriteW](https://learn.microsoft.com/windows/win32/api/wincred/nf-wincred-credwritew) and the
[CREDENTIAL structure](https://learn.microsoft.com/windows/win32/api/wincred/ns-wincred-credentialw): the worker
saves a "generic" credential that lasts for this computer only (`CRED_PERSIST_LOCAL_MACHINE`), so it does not roam
to other computers with your account.

## 4. Check that everything is ready

```powershell
node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" check
```

It prints one line for each thing it checks, then `Ready.` when every line starts with `OK`:

```text
OK    Settings read from (your local application folder)\HCW\agentic-worker\config.json
OK    The local model address is this computer: http://127.0.0.1:8080/v1
OK    A worker token is stored (its value is not shown).
OK    The local model server answers. Model used: ...
OK    The site answers at https://api-azure.hybridcloudworks.com/api and accepts the token.
Ready.
```

A line that starts with `FIX` says what to do. `check` does not take a job, and it does not change the card's
"Last seen"; that changes when the worker first asks for work in step 5.

## 5. Start the worker in the background

This makes a **scheduled task** (a program Windows starts by itself) called `HCW Agentic AI worker`. It starts when
you sign in to Windows, and now. It runs as you, without administrator rights, with no window, and keeps running
until you sign out or stop it. If the task is already there, it is stopped first and then started again, so running
this line again is also how you restart the worker.

The task asks Windows to try again up to three times, a minute apart, if the task fails. Microsoft's page for that
setting ([RestartOnFailure](https://learn.microsoft.com/windows/win32/taskschd/taskschedulerschema-restartonfailure-settingstype-element))
says only "if the task fails for any reason"; it is widely reported to cover a task that could not start, not a
program that starts and later stops with an error. That has not been tried on Windows. If the worker has stopped,
the `Get-ScheduledTask` line below shows `Ready` instead of `Running`; run `register-task` again.

```powershell
node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" register-task
```

You should see `The scheduled task is registered and started. It starts again each time you sign in.` A console
window may flash
for a moment each time it starts; that is the hidden PowerShell window that launches the worker.

Then check it:

```powershell
Get-ScheduledTask -TaskName 'HCW Agentic AI worker' | Select-Object TaskName, State
```

`State` should be `Running`. Within a minute the Agentic AI card's **Last seen** shows the current time, with the
model's name and the worker's version.

The task is made with Microsoft's own commands, documented on
[New-ScheduledTaskSettingsSet](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtasksettingsset)
and [New-ScheduledTaskPrincipal](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtaskprincipal).
Its time limit is set to zero, which Task Scheduler reads as "no limit"
([ExecutionTimeLimit](https://learn.microsoft.com/windows/win32/taskschd/taskschedulerschema-executiontimelimit-settingstype-element));
without that, Windows would stop it after 3 days. It runs only while you are signed in, because the token is in
your own Credential Manager, which a task run any other way cannot read.

To run the worker in a window instead, for example while trying it out, use
`node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" run` and press Ctrl+C to stop it. Do not run it in a
window while the scheduled task is running too.

## What happens when it stops

Only one way of stopping is sure to hand back a job the worker holds: pressing **Ctrl+C** in a window where you
started it with `run`. The site then gives the job out again straight away, without counting a try.

Every other stop may not hand the job back: running `unregister-task` or `register-task` (both end the task
without warning), signing out (Windows gives a program only a few seconds then), the computer going to sleep or
losing power, or Task Manager ending it. The site then waits for the job's lease (its 5-minute hold on the job) to
run out, puts the job back in the queue, and counts it as one of the job's three tries. Nothing is lost; the job
waits up to 5 minutes longer.

A worker's computer that is switched off is normal: the card's light is grey ("asleep") then, not red. It turns
amber only when a queued job has waited more than 24 hours.

## Replace the token (rotate)

Do this before the 180 days run out (the [Credentials tab](https://hybridcloudworks.com/admin/integrations?tab=credentials)
reminds you), or at once if the token may have been seen by someone else.

1. On [Integrations, Services, Gen AI](https://hybridcloudworks.com/admin/integrations?tab=services&group=gen-ai),
   find the Agentic AI card and press **Replace** on the worker's row (`worker-1`), then confirm with **Replace
   token**. The old token stops working at once, and the new one is shown once.
2. On the worker's computer, store the new token:

   ```powershell
   node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" store-token
   ```

3. Run `check` (step 4 above). It should end with `Ready.` You do not need to restart the worker: the site refuses
   the old token on its next ask, and the worker then reads the new one, within about two minutes.
4. Record the date you made it on the [Credentials tab](https://hybridcloudworks.com/admin/integrations?tab=credentials).

## Revoke the token

Use this when the worker's computer is lost, given away, or will not be used again. On
[Integrations, Services, Gen AI](https://hybridcloudworks.com/admin/integrations?tab=services&group=gen-ai), find the
Agentic AI card, press **Revoke** on the worker's row, and confirm with **Revoke token**. The token stops working on the next request, and a job that worker was holding goes back to the queue without counting a try.
On the worker's computer, if you still have it, remove the copy too:

```powershell
node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" forget-token
```

## Troubleshooting

The worker's log is `%LOCALAPPDATA%\HCW\agentic-worker\worker.log`. It holds one line per event, such as
`job-claimed`, `model-call` and `result-sent`, with numbers and short codes only. It never holds the token, a
prompt or a model's answer. When it reaches 1 MB it is renamed `worker.log.1` and a new one starts. To read the last
lines:

```powershell
Get-Content "$env:LOCALAPPDATA\HCW\agentic-worker\worker.log" -Tail 30
```

| What you see | What it means | What to do |
| --- | --- | --- |
| The card says the worker has never been seen, or **Last seen** is old. | The worker is not running, cannot reach the site, or has no model ready. | Run `check` (step 4). Then run the `Get-ScheduledTask` line from step 5; if `State` is not `Running`, run `register-task` again. |
| The log shows `token-refused` with `status=401`, or `check` says the site refused the token. | The token was replaced, revoked, has passed its 180 days, or was copied wrongly. | Press **Replace** on the worker's row on the Agentic AI card and run `store-token`. |
| The log shows `token-missing`. | No token is stored for the account the worker runs as. | Run `store-token` while signed in as the same person the task runs as. |
| The log shows `wait` with `code=model-not-ready`. | The local model server is not answering. The worker does not ask for work until it does. | Start the model server, and check `modelUrl` in the settings file. |
| The log shows `wait` with `code=model-not-chosen`. | The model server lists more than one model. | Add `model` to the settings file (step 1.2). |
| Jobs stay queued on the card while the worker shows as seen. | The worker is busy with a long job, or each job fails on the model. | Look in the log for `model-failed` and its `code` (`model-timeout`, `model-unreachable`, `model-error`, `output-too-large`). A failed job is reported to the site, which retries it a few times. |
| The log shows `lease-lost` with `status=409`. | The site gave the job to someone else because the worker went quiet for more than 5 minutes (sleep, network loss), or the token was revoked. | Nothing, if it is rare: the job was handed out again. If it repeats, keep the computer awake while jobs run. |
| The log shows `heartbeat-stopped` with `status=409`. | The worker's result had already been sent, and the site may have finished the job on it before the worker saw the answer. The site answers a heartbeat for a finished job `409`. | Nothing. The worker sends the result again, and the line that follows (`result-sent`, or `lease-lost`) says how the job ended. |
| The log shows `rate-limited`. | The worker asked more than 30 times in a minute (usually two copies running). | Make sure only one copy runs: stop any `run` window, then run `register-task` again. |
| `check` or `run` says the model address must be on this computer. | `modelUrl` points at another machine. | Change it to `127.0.0.1` and the model server's port. |

## Update the worker

Run the install line in step 1.1 again; it replaces the `app` folder and keeps your settings, token and log. Then
run `register-task` again: it stops the old copy and starts the new one. A job the old copy held is given out again
after about 5 minutes (see "What happens when it stops").

## Uninstall

1. Stop and remove the scheduled task:

   ```powershell
   node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" unregister-task
   ```

2. Remove the stored token, and the model key if you stored one (the second line answers the same way when there
   is none):

   ```powershell
   node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" forget-token
   ```

   ```powershell
   node "$env:LOCALAPPDATA\HCW\agentic-worker\app\index.js" forget-model-key
   ```

3. Revoke the token on the Agentic AI card (see "Revoke the token" above). Removing the local copy does not switch
   the token off on the site.
4. This next step deletes the worker's folder, with its settings and log, and cannot be undone:

   ```powershell
   Remove-Item "$env:LOCALAPPDATA\HCW\agentic-worker" -Recurse -Force
   ```

Node.js and the model server stay installed; remove them from Windows' **Installed apps** if nothing else uses them.

## What was and was not tested

The worker's tests run on Linux in CI, against a fake site and a fake model server, and cover the claim, the lease
and heartbeat timing, handing a job back, retrying a result, the refusal of a non-local model address, and keeping
the token out of the log. The parts that only exist on Windows (Credential Manager and the scheduled task) are
built from the Microsoft pages linked above, but had not been run on a Windows computer when this page was written.
If one of those steps fails, the message it prints is the place to start.
