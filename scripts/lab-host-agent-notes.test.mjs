/**
 * The agents' notes role (lab-host/ansible/roles/agent_notes): what must stay
 * true of its containers and its route, and the owner's history and restore
 * commands run for real against a throwaway folder.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { LIMITS } from '../lab-host/ansible/roles/agent_notes/files/guard/limits.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROLE = join(REPO, 'lab-host/ansible/roles/agent_notes');
const read = (path) => readFileSync(join(ROLE, path), 'utf8');
const tasks = parse(read('tasks/main.yml'));
const containers = tasks
  .map((task) => task['community.docker.docker_container'])
  .filter((container) => container?.state === 'started');
const route = read('templates/30-agent-notes.caddy.j2');

describe('the agents’ notes containers', () => {
  it('are two, pinned by digest and published on the loopback only', () => {
    expect(containers.map((c) => c.name).sort()).toEqual(['hcw-agent-notes-guard', 'hcw-agent-notes-server']);
    expect(parse(read('vars/main.yml')).agent_notes_publish_address).toBe('127.0.0.1');
    for (const container of containers) {
      expect(container.image).toMatch(/@\{\{ agent_notes_(server|guard)_image_digest \}\}$/);
      expect(container.published_ports).toHaveLength(1);
      expect(container.published_ports[0]).toMatch(/^\{\{ agent_notes_publish_address \}\}:/);
      expect(container).not.toHaveProperty('userns_mode');
      expect(container).not.toHaveProperty('privileged');
    }
  });

  it('never prints the keys, which are in the environment of both', () => {
    for (const task of tasks) {
      if (task['community.docker.docker_container']?.env) expect(task.no_log, task.name).toBe(true);
    }
  });

  it('is read-only unless the owner turns writing on', () => {
    const vars = parse(readFileSync(join(REPO, 'lab-host/ansible/group_vars/all.yml'), 'utf8'));
    expect(typeof vars.agent_notes_writes_enabled).toBe('boolean');
    const guard = containers.find((c) => c.name === 'hcw-agent-notes-guard');
    expect(guard.env.WRITES).toBe("{{ 'on' if agent_notes_writes_enabled | bool else 'off' }}");
  });
});

describe('what the agents’ notes may run and reach', () => {
  const at = (name) => tasks.findIndex((task) => task.name === name);

  it('checks the publisher’s signature before the pull, and the pin against the signed list', () => {
    const signature = at('Check that the notes server\'s image is the one its publisher signed');
    expect(signature).toBeGreaterThan(-1);
    expect(signature).toBeLessThan(at('Pull both images by digest'));
    const steps = parse(read('tasks/signature.yml'));
    const verify = steps.findIndex((task) => task['ansible.builtin.command']?.argv?.includes('verify-blob'));
    const argv = steps[verify]['ansible.builtin.command'].argv;
    expect(argv).toContain('--certificate-identity');
    expect(argv.join(' ')).not.toMatch(/insecure|regexp/);
    expect(steps.findIndex((task) => task['ansible.builtin.assert'])).toBeGreaterThan(verify);
    expect(parse(read('vars/main.yml')).agent_notes_signer_identity).toMatch(/^https:\/\/github\.com\/aliasunder\/vault-cortex\/.+@refs\/heads\/main$/);
  });

  it('puts the egress rules in before a container starts, and takes them out only after both are gone', () => {
    const limit = at('Limit where the two containers can connect to');
    expect(limit).toBeGreaterThan(at('Create the agents\' notes\' own network'));
    expect(limit).toBeLessThan(at('Run the notes server, published on the host\'s loopback only'));
    expect(at('Remove the egress rules while the agents\' notes are off')).toBeGreaterThan(at('Remove both containers while the agents\' notes are off'));
    const network = tasks.find((task) => task['community.docker.docker_network'])['community.docker.docker_network'];
    expect(network.ipam_config).toEqual([{ subnet: '{{ agent_notes_network_subnet }}' }]);
    expect(network.enable_ipv6).toBe(false);
  });

  it('keeps out of ufw’s after.rules, where a second block would empty the add-ons’ rules', () => {
    expect(read('tasks/egress.yml')).not.toMatch(/path:.*after\.rules/);
    expect(parse(read('vars/main.yml')).agent_notes_ufw_after_init).toBe('/etc/ufw/after.init');
  });

  it('gives the site a way in only when its key is set', () => {
    const guard = containers.find((c) => c.name === 'hcw-agent-notes-guard');
    expect(guard.env.SITE_KEY).toBe("{{ vault_agent_notes_site_key | default('', true) }}");
    expect(parse(read('vars/main.yml')).agent_notes_vault_keys).not.toContain('vault_agent_notes_site_key');
    expect(route).toContain('@agent_notes_control path_regexp ^/control$');
  });
});

describe('Gemini’s place in the agents’ notes', () => {
  const env = (name) => containers.find((c) => c.name === name).env;
  const isSet = "vault_agent_notes_gemini_secret | default('', true) | length > 0";

  it('exists only when its key is set, and leaves Claude’s entry as it was', () => {
    expect(env('hcw-agent-notes-server').MEMBER_SECRETS).toBe(
      `claude:{{ vault_agent_notes_claude_secret }}{{ ',gemini:' ~ vault_agent_notes_gemini_secret if ${isSet} else '' }}`
    );
    expect(parse(read('vars/main.yml')).agent_notes_vault_keys).not.toContain('vault_agent_notes_gemini_secret');
  });

  it('gives the guard a yes or no, never the key', () => {
    const own = env('hcw-agent-notes-guard');
    expect(own.GEMINI).toBe(`{{ 'on' if ${isSet} else 'off' }}`);
    expect(JSON.stringify({ ...own, GEMINI: '' })).not.toContain('gemini');
  });

  it('needs a key that no other agent has', () => {
    const check = tasks.find((task) => task.name?.startsWith('Refuse a key for Gemini'));
    const [shape, own] = check['ansible.builtin.assert'].that;
    expect(shape).toContain("'^[A-Za-z0-9]{40,}$'");
    for (const other of ['server_token', 'claude_secret', 'koda_key', 'site_key', 'koda_bell_key']) expect(own).toContain(`vault_agent_notes_${other}`);
  });

  it('never meets a guard that would take it for Claude: that one is stopped before the server learns its key', () => {
    const at = (start) => tasks.findIndex((task) => task.name?.startsWith(start));
    const stop = tasks[at('Stop a guard that doesn\'t know of Gemini')];
    expect(stop['community.docker.docker_container'].state).toBe('stopped');
    expect(stop.when.at(-1)).toBe("'GEMINI=on' not in agent_notes_guard_now.container.Config.Env");
    expect(tasks.indexOf(stop)).toBeLessThan(at('Run the notes server'));
    // What Docker says of a container holds its keys.
    for (const task of [stop, tasks[at('Read how the guard runs now')]]) expect(task.no_log).toBe(true);
  });

  it('is counted on the loopback only', () => {
    expect(route).not.toContain('guard-sign-ins');
  });
});

describe('the agents’ notes doorbell', () => {
  const guard = containers.find((c) => c.name === 'hcw-agent-notes-guard');
  const defaults = parse(read('defaults/main.yml'));

  it('rings nobody until both of its keys are set, and takes only Anthropic’s address', () => {
    expect(guard.env.CLAUDE_BELL_ADDRESS).toBe("{{ vault_agent_notes_claude_bell_address | default('', true) }}");
    expect(guard.env.CLAUDE_BELL_KEY).toBe("{{ vault_agent_notes_claude_bell_key | default('', true) }}");
    expect(guard.env.DOORBELL).toBe("{{ 'on' if agent_notes_doorbell_enabled | bool else 'off' }}");
    const needed = parse(read('vars/main.yml')).agent_notes_vault_keys;
    expect(needed.filter((name) => name.includes('bell'))).toEqual([]);
    const check = tasks.find((task) => task.name?.startsWith('Refuse half a bell'));
    expect(check['ansible.builtin.assert'].that[0]).toContain('^https://api\\.anthropic\\.com/v1/claude_code/routines/');
  });

  it('has an address for Koda’s script only when it has a key of its own', () => {
    expect(guard.env.KODA_BELL_KEY).toBe("{{ vault_agent_notes_koda_bell_key | default('', true) }}");
    expect(route).toContain('@agent_notes_mail path_regexp ^/mail$');
    const check = tasks.find((task) => task.name?.startsWith('Refuse a key for Koda\'s bell'));
    const [shape, own] = check['ansible.builtin.assert'].that;
    expect(shape).toContain("'^[A-Za-z0-9]{40,}$'");
    for (const other of ['server_token', 'claude_secret', 'koda_key', 'site_key']) expect(own).toContain(`vault_agent_notes_${other}`);
  });

  it('passes every setting as text, because the module that starts the container refuses a number', () => {
    const settings = Object.entries(guard.env).filter(([name]) => name.startsWith('DOORBELL_'));
    expect(settings).toHaveLength(4);
    for (const [name, value] of settings) expect(value, name).toMatch(/ \| string \}\}$/);
  });

  it('has the same limits in the role as in the guard', () => {
    expect(defaults.agent_notes_doorbell_quiet_seconds * 1000).toBe(LIMITS.quietMs);
    expect(defaults.agent_notes_doorbell_hold_seconds * 1000).toBe(LIMITS.holdMs);
    expect(defaults.agent_notes_doorbell_topic_per_hour).toBe(LIMITS.topicPerHour);
    expect(defaults.agent_notes_doorbell_agent_per_day).toBe(LIMITS.agentPerDay);
  });
});

describe('the agents’ notes route', () => {
  it('sends /mcp to the guard and never lists it among the addresses passed straight on', () => {
    expect(route).toContain('@agent_notes_tools path_regexp ^/mcp$');
    const open = route.match(/@agent_notes_open path (.+)/)[1];
    expect(open).not.toMatch(/mcp/);
    expect(open.split(' ')).not.toContain('/*');
  });

  it('lets only the owner’s sign-in pages open at the top level', () => {
    const block = route.match(/@agent_notes_sign_in \{\n([\s\S]*?)\n\}/)[1];
    expect(block).toContain('host {{ agent_notes_host }}');
    expect(block).toMatch(/path \/setup \/authorize \/oauth\/decide \/oauth\/sign-ins$/);
  });
});

describe.skipIf(process.platform === 'win32')('hcw-agent-notes', () => {
  const base = mkdtempSync(join(tmpdir(), 'agent-notes-'));
  const notes = join(base, 'notes');
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  const env = {
    ...process.env,
    HCW_AGENT_NOTES_HISTORY_DIR: base,
    HCW_AGENT_NOTES_DIR: notes,
    HCW_AGENT_NOTES_HISTORY_BIN: join(ROLE, 'files/hcw-agent-notes-history'),
  };
  const bash = (file, ...args) => execFileSync('bash', [join(ROLE, 'files', file), ...args], { env, encoding: 'utf8' });

  it('saves each agent’s changes under its name and brings a deleted note back', () => {
    mkdirSync(join(notes, 'Koda/Log'), { recursive: true });
    writeFileSync(join(notes, 'Koda/Log/first note.md'), 'one\n');
    mkdirSync(join(notes, 'Gemini'));
    writeFileSync(join(notes, 'Gemini/Now.md'), 'now\n');
    writeFileSync(join(notes, 'Rules.md'), 'rules\n');
    bash('hcw-agent-notes-history');
    expect(bash('hcw-agent-notes', 'history')).toMatch(/Owner: 1 note\(s\) changed[\s\S]*Koda: 1 note\(s\) changed[\s\S]*Gemini: 1 note\(s\) changed/);

    const version = bash('hcw-agent-notes', 'history', 'Koda/Log/first note.md').split(' ')[0];
    rmSync(join(notes, 'Koda'), { recursive: true });
    bash('hcw-agent-notes-history');
    bash('hcw-agent-notes', 'restore', 'Koda/Log/first note.md', version);
    expect(readFileSync(join(notes, 'Koda/Log/first note.md'), 'utf8')).toBe('one\n');
  });

  it('brings back the version before the current one, saved or not', () => {
    const now = join(notes, 'Koda/Now.md');
    writeFileSync(now, 'good\n');
    bash('hcw-agent-notes-history');
    writeFileSync(now, 'bad\n');
    bash('hcw-agent-notes', 'restore', 'Koda/Now.md', 'previous');
    expect(readFileSync(now, 'utf8')).toBe('good\n');
  });

  it('refuses a path that leaves the notes', () => {
    expect(() => bash('hcw-agent-notes', 'restore', '../outside.md', 'HEAD')).toThrow();
  });
});
