/**
 * backup-terraform-state.mjs against stand-ins for HCP Terraform and Azure
 * Storage. No test calls either service. The state below is made up, with a
 * made-up secret in it, and every test's output is searched for that secret,
 * the two tokens and the download address: none may ever be printed.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BackupError, CONTAINER_URL, WORKSPACES, azureStorageToken, readState, run, sayError } from './backup-terraform-state.mjs';

const LINEAGE = '00000000-0000-0000-0000-000000000001';
const SECRET = 'made-up-secret-in-the-state';
const TOKEN = 'made-up-hcp-token';
const STORAGE_TOKEN = 'made-up-storage-token';
const DOWNLOAD = 'https://archivist.terraform.io/v1/object/made-up-download-key';
const stateOf = (changes = {}) =>
  JSON.stringify({ version: 4, serial: 7, lineage: LINEAGE, resources: [{ type: 'x', instances: [{ attributes: { password: SECRET } }] }], ...changes });
const md5 = (body) => createHash('md5').update(body).digest('base64');

/** Runs the backup with the given answers; `answers` replace the good ones. */
async function backup(answers = {}, options = {}) {
  const calls = [];
  const lines = [];
  const waits = [];
  const good = {
    workspace: () => Response.json({ data: { id: 'ws-Example1' } }),
    version: () => Response.json({ data: { attributes: { serial: 7, status: 'finalized', 'hosted-state-download-url': DOWNLOAD } } }),
    download: () => new Response(stateOf()),
    put: (request) => new Response(null, { status: 201, headers: { 'content-md5': md5(request.body) } }),
  };
  const fetchImpl = async (url, request) => {
    const kind = request.method === 'PUT' ? 'put' : /current-state-version$/.test(url) ? 'version' : /\/organizations\//.test(url) ? 'workspace' : 'download';
    const nth = calls.filter((call) => call.kind === kind).length;
    calls.push({ kind, url, ...request });
    return (answers[kind] ?? good[kind])(request, nth, url);
  };
  const code = await run({
    token: TOKEN,
    storageToken: STORAGE_TOKEN,
    fetchImpl,
    now: () => new Date('2026-12-31T07:53:00.000Z'),
    log: (line) => lines.push(line),
    wait: async (ms) => waits.push(ms),
    workspaces: ['hcw-azure'],
    ...options,
  });
  const output = lines.join('\n');
  for (const hidden of [SECRET, TOKEN, STORAGE_TOKEN, 'made-up-download-key']) expect(output).not.toContain(hidden);
  return { code, output, calls, waits, puts: calls.filter((call) => call.kind === 'put') };
}

describe('a good day', () => {
  it('stores the exact bytes of both workspaces under new names, and says what it stored', async () => {
    const got = await backup({}, { workspaces: WORKSPACES });
    expect(got.code).toBe(0);
    expect(WORKSPACES).toEqual(['hcw-azure', 'hcw-lab']);
    expect(got.puts.map((put) => put.url)).toEqual(WORKSPACES.map((w) => `${CONTAINER_URL}/${w}/2026-12-31T07-53-00-000Z-serial-7.tfstate`));
    for (const put of got.puts) {
      expect(put.body.toString('utf8')).toBe(stateOf());
      expect(put.headers['Content-MD5']).toBe(md5(stateOf()));
      expect(put.headers['If-None-Match']).toBe('*');
    }
    expect(got.output).toContain(`serial 7, lineage ${LINEAGE}`);
    expect(got.output).toContain(createHash('sha256').update(stateOf()).digest('hex'));
    expect(got.output).toContain('All 2 copies stored and verified.');
  });

  it('sends each token only to its own service', async () => {
    const { calls } = await backup();
    for (const call of calls) {
      const storage = new URL(call.url).host.endsWith('.blob.core.windows.net');
      expect(call.headers.Authorization).toBe(`Bearer ${storage ? STORAGE_TOKEN : TOKEN}`);
    }
  });

  it('follows a redirect to HashiCorp’s file host', async () => {
    const moved = () => new Response(null, { status: 302, headers: { location: DOWNLOAD } });
    const got = await backup({ download: (_request, nth) => (nth === 0 ? moved() : new Response(stateOf())) });
    expect(got.code).toBe(0);
  });
});

describe('a state that must not count as a backup', () => {
  it.each([
    ['is not JSON', `{"password":"${SECRET}"`, 'not JSON'],
    ['is another format', stateOf({ version: 3 }), 'format 4'],
    ['has no serial', stateOf({ serial: '7' }), 'no usable serial'],
    ['has no lineage', stateOf({ lineage: SECRET }), 'no usable lineage'],
    ['is not the version asked for', stateOf({ serial: 6 }), 'another serial'],
    ['is empty', stateOf({ resources: [] }), 'holds no resources'],
  ])('a download that %s is refused, and nothing is stored', async (_what, body, words) => {
    const got = await backup({ download: () => new Response(body) });
    expect(got.code).toBe(1);
    expect(got.output).toContain(words);
    expect(got.puts).toEqual([]);
  });

  it('gives back the serial and the lineage of a good one', () => {
    expect(readState(Buffer.from(stateOf()), 7)).toEqual({ serial: 7, lineage: LINEAGE });
  });
});

describe('where the download may come from', () => {
  it.each(['http://archivist.terraform.io/x', 'https://example.com/x', 'https://archivist.terraform.io.example.com/x', 'undefined'])(
    'sends nothing to %s',
    async (address) => {
      const version = () => Response.json({ data: { attributes: { serial: 7, 'hosted-state-download-url': address } } });
      const got = await backup({ version });
      expect(got.code).toBe(1);
      expect(got.calls.map((call) => call.kind)).toEqual(['workspace', 'version']);
    }
  );

  it('does not follow a redirect to another host', async () => {
    const got = await backup({ download: () => new Response(null, { status: 302, headers: { location: 'https://example.com/x' } }) });
    expect(got.code).toBe(1);
    expect(got.calls.filter((call) => call.kind === 'download')).toHaveLength(1);
  });
});

describe('a service that says no', () => {
  it.each([
    [401, 'TFC_TOKEN'],
    [403, 'read state versions'],
    [404, 'read state versions'],
  ])('HCP Terraform answering %s names %s and is not tried again', async (status, words) => {
    const got = await backup({ version: () => new Response(SECRET, { status }) });
    expect(got.code).toBe(1);
    expect(got.output).toContain(words);
    expect(got.waits).toEqual([]);
  });

  it.each([
    [400, 'checksum'],
    [403, 'state_backup_writer_enabled'],
    [404, 'infra/state-backup.tf'],
    [409, 'already exists'],
  ])('Azure answering %s says "%s" and is not tried again', async (status, words) => {
    const got = await backup({ put: () => new Response(SECRET, { status }) });
    expect(got.code).toBe(1);
    expect(got.output).toContain(words);
    expect(got.puts).toHaveLength(1);
  });

  it.each([['another checksum', { 'content-md5': 'AAAA' }], ['no checksum', {}]])('a stored copy with %s fails', async (_what, headers) => {
    const got = await backup({ put: () => new Response(null, { status: 201, headers }) });
    expect(got.code).toBe(1);
    expect(got.output).toContain('not verified');
  });

  it('tries again after a 503 and after no answer, then succeeds', async () => {
    const got = await backup({
      workspace: (_request, nth) => {
        if (nth === 0) return new Response(null, { status: 503 });
        if (nth === 1) throw new Error(SECRET);
        return Response.json({ data: { id: 'ws-Example1' } });
      },
    });
    expect(got.code).toBe(0);
    expect(got.waits).toEqual([10_000, 20_000]);
  });

  it('stops after three tries', async () => {
    const got = await backup({ put: () => new Response(null, { status: 503 }) });
    expect(got.code).toBe(1);
    expect(got.puts).toHaveLength(3);
  });

  it('one workspace failing does not stop the other, and the run still fails', async () => {
    const workspace = (_request, _nth, url) => (url.endsWith('hcw-azure') ? new Response(null, { status: 404 }) : Response.json({ data: { id: 'ws-Example1' } }));
    const got = await backup({ workspace }, { workspaces: WORKSPACES });
    expect(got.code).toBe(1);
    expect(got.puts).toHaveLength(1);
    expect(got.output).toContain('1 of 2 workspaces NOT backed up.');
  });
});

describe('what is printed', () => {
  it('never the text of an error this script did not write', () => {
    expect(sayError(new Error(SECRET))).not.toContain(SECRET);
    expect(sayError(new BackupError('plain words'))).toBe('plain words');
  });

  it('the Azure token is read from az, and a failure says so without az’s output', () => {
    expect(azureStorageToken(() => 'made-up\n')).toBe('made-up');
    const fails = () => {
      throw Object.assign(new Error(SECRET), { stdout: SECRET });
    };
    expect(() => azureStorageToken(fails)).toThrow('The Azure sign-in gave no token for Azure Storage.');
  });

  it('the script imports nothing that writes a file', () => {
    const text = readFileSync(new URL('./backup-terraform-state.mjs', import.meta.url), 'utf8');
    expect(text).not.toMatch(/node:fs|writeFile|createWriteStream/);
  });
});
