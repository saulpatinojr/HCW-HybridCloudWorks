/**
 * Where the worker keeps its secrets: the worker token, and the local model's API
 * key if the model server uses one (ADR 0052, section 5; the job contract,
 * section 6, step 1).
 *
 * On Windows they are generic credentials in the Windows Credential Manager of the
 * signed-in user, under the names in constants.js (TOKEN_TARGET, MODEL_KEY_TARGET).
 * Windows keeps them encrypted for that user. The worker reads and writes them
 * through the Credential Manager's own functions, CredReadW and CredWriteW, called
 * from Windows PowerShell with Add-Type, so no extra program or native module is
 * needed. The secret itself never goes on a command line (where other programs on
 * the computer could see it): it travels on the PowerShell process's standard
 * input and output only. `cmdkey` is not used for that reason, because it takes
 * the password as an argument.
 *
 * On Windows only the Credential Manager is read. The environment variables
 * (TOKEN_ENV, MODEL_KEY_ENV) are ignored there, because a lasting user variable is
 * kept as plain text in the registry and would quietly win over the protected
 * store. On any other system (the tests, a Linux machine), which has no Credential
 * Manager, the environment variable is the only place a secret is read from.
 *
 * Nothing here logs, prints or returns a secret anywhere but to its caller.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { MODEL_KEY_ENV, MODEL_KEY_TARGET, TOKEN_ENV, TOKEN_TARGET, WORKER_TOKEN_PATTERN } from './constants.js';

export class CredentialError extends Error {}

const TARGET_NAME = /^[A-Za-z0-9-]{1,80}$/;

/** Windows PowerShell 5.1, by full path, so a program named powershell.exe elsewhere on PATH is not run. */
export const powershellPath = (env = process.env) =>
  join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** The C# declarations shared by the read and write scripts. */
const DECLARATIONS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -Namespace HcwAgentic -Name Cred -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct CREDENTIAL {
  public int Flags; public int Type; public string TargetName; public string Comment;
  public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
  public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
  public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
}
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern bool CredReadW(string target, int type, int flags, out IntPtr credential);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern bool CredWriteW(ref CREDENTIAL credential, int flags);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern bool CredDeleteW(string target, int type, int flags);
[DllImport("advapi32.dll")]
public static extern void CredFree(IntPtr buffer);
'@
`;

function checkTarget(target) {
  if (!TARGET_NAME.test(target)) throw new CredentialError('Not a credential name this worker uses.');
  return target;
}

/**
 * The script that prints one generic credential's secret to standard output, or
 * exits with code 3 when there is none. CRED_TYPE_GENERIC is 1.
 */
export function readScript(target) {
  return `${DECLARATIONS}
$p = [IntPtr]::Zero
if (-not [HcwAgentic.Cred]::CredReadW('${checkTarget(target)}', 1, 0, [ref]$p)) { exit 3 }
try {
  $c = [Runtime.InteropServices.Marshal]::PtrToStructure($p, [type][HcwAgentic.Cred+CREDENTIAL])
  [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringUni($c.CredentialBlob, [int]($c.CredentialBlobSize / 2)))
} finally { [HcwAgentic.Cred]::CredFree($p) }
`;
}

/**
 * The script that stores the first line of standard input as one generic
 * credential, for this computer only (CRED_PERSIST_LOCAL_MACHINE is 2: it is not
 * copied to other computers the user signs in to).
 */
export function writeScript(target) {
  return `${DECLARATIONS}
$secret = [Console]::In.ReadLine()
if ([string]::IsNullOrEmpty($secret)) { exit 4 }
$c = New-Object HcwAgentic.Cred+CREDENTIAL
$c.Type = 1; $c.Persist = 2; $c.TargetName = '${checkTarget(target)}'; $c.UserName = 'hcw-agentic-worker'
$c.CredentialBlobSize = $secret.Length * 2
$c.CredentialBlob = [Runtime.InteropServices.Marshal]::StringToCoTaskMemUni($secret)
try {
  if (-not [HcwAgentic.Cred]::CredWriteW([ref]$c, 0)) { exit 5 }
} finally { [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($c.CredentialBlob) }
`;
}

/** The script that deletes one generic credential (exit 0 also when there was none). */
export function deleteScript(target) {
  return `${DECLARATIONS}
if (-not [HcwAgentic.Cred]::CredDeleteW('${checkTarget(target)}', 1, 0)) {
  if ([Runtime.InteropServices.Marshal]::GetLastWin32Error() -ne 1168) { exit 5 }
}
`;
}

/** PowerShell's -EncodedCommand form: the script as base64 of UTF-16LE. It holds no secret. */
export const encodeScript = (script) => Buffer.from(script, 'utf16le').toString('base64');

/**
 * Run a script in Windows PowerShell with `input` on its standard input. Resolves
 * `{ code, stdout }`. Standard error is read and thrown away, never shown, because
 * it could quote what was on the input.
 */
export function runPowerShell(script, input = '', { env = process.env, spawnFn = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnFn(
      powershellPath(env),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodeScript(script)],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    const out = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', () => {});
    child.on('error', () => reject(new CredentialError('Windows PowerShell could not be started.')));
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8') }));
    child.stdin.end(input ? `${input}\n` : '');
  });
}

/*
 * The store's three steps. `store` is { env, onWindows, run }. On Windows the
 * Credential Manager is the only source; elsewhere the environment variable is.
 */
async function readSecret(store, target, envName) {
  if (!store.onWindows) {
    const fromEnv = store.env[envName];
    return typeof fromEnv === 'string' && fromEnv.trim() !== '' ? fromEnv.trim() : null;
  }
  const { code, stdout } = await store.run(readScript(target), '', { env: store.env });
  if (code === 3) return null;
  if (code !== 0) throw new CredentialError('The Windows Credential Manager could not be read.');
  return stdout.trim() || null;
}

async function writeSecret(store, target, secret) {
  if (!store.onWindows) throw new CredentialError('Storing a secret needs the Windows Credential Manager. On this computer set the environment variable instead.');
  if (typeof secret !== 'string' || secret === '' || /[\r\n]/.test(secret)) throw new CredentialError('The value is empty or has a line break in it.');
  const { code } = await store.run(writeScript(target), secret, { env: store.env });
  if (code !== 0) throw new CredentialError('The Windows Credential Manager refused to store the value.');
}

async function removeSecret(store, target) {
  if (!store.onWindows) return;
  const { code } = await store.run(deleteScript(target), '', { env: store.env });
  if (code !== 0) throw new CredentialError('The Windows Credential Manager could not delete the value.');
}

async function readToken(store) {
  const token = await readSecret(store, TOKEN_TARGET, TOKEN_ENV);
  if (token !== null && !WORKER_TOKEN_PATTERN.test(token)) {
    throw new CredentialError('The stored worker token is not the right shape (it should start with hcwaw_). Store it again.');
  }
  return token;
}

async function storeToken(store, token) {
  if (!WORKER_TOKEN_PATTERN.test(token)) throw new CredentialError('That is not a worker token: it should be hcwaw_ followed by 43 letters, digits, - or _.');
  await writeSecret(store, TOKEN_TARGET, token);
}

/**
 * A secret store for this computer.
 *
 * @param {{ env?: object, platform?: string, run?: typeof runPowerShell }} [options]
 */
export function createCredentialStore({ env = process.env, platform = process.platform, run = runPowerShell } = {}) {
  const store = { env, onWindows: platform === 'win32', run };
  return {
    /** The worker token, or null when none is stored. Throws when one is stored but malformed. */
    readToken: () => readToken(store),
    /** The local model's API key, or null when the model server needs none. */
    readModelKey: () => readSecret(store, MODEL_KEY_TARGET, MODEL_KEY_ENV),
    storeToken: (token) => storeToken(store, token),
    storeModelKey: (key) => writeSecret(store, MODEL_KEY_TARGET, key),
    deleteToken: () => removeSecret(store, TOKEN_TARGET),
    deleteModelKey: () => removeSecret(store, MODEL_KEY_TARGET),
  };
}
