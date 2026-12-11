#!/usr/bin/env node
/**
 * The fingerprint of a Terraform plan: which resources it changes and how,
 * and nothing about their values (ADR 0048, #2171).
 *
 * The GitHub workflow `terraform-github.yml` plans in one job and applies in
 * another, after the owner approves. A plan file cannot be handed from one
 * job to the next, because the only way is an artifact, and an artifact of
 * this public repository can be downloaded by anyone while a plan holds
 * values in plain text. So the apply job plans again, and this script proves
 * the second plan is the one the owner approved: same addresses, same
 * actions, and for an update the same attributes changing. Values may differ
 * (a timestamp, a token that is only known after apply); the set of changes
 * may not. An import, a move or a forget that changes nothing else, and a
 * change to an output alone, count as changes too, so none of them can be
 * skipped or slipped in.
 *
 * Input: the JSON from `terraform show -json <planfile>`.
 *
 *   node terraform-plan-fingerprint.mjs plan.json
 *     prints {"fingerprint":"<sha256>","changes":[...],"counts":{...}}
 *   node terraform-plan-fingerprint.mjs plan.json --markdown
 *     prints a table of addresses and actions for a job summary
 *   node terraform-plan-fingerprint.mjs plan.json --expect <sha256>
 *     exits 0 when the fingerprint matches, 1 when it does not
 *
 * Exit 2 when the plan cannot be read. The output never carries a value from
 * the plan: only addresses, output names and top-level attribute names, all
 * written in this repository's own files or the providers' schemas, and
 * action names. An address can still hold a for_each key, and a key can be
 * an id or an email address, so the markdown masks those the way
 * scripts/lib/plan-report.mjs does.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const KNOWN_ACTIONS = new Set(['no-op', 'create', 'read', 'update', 'delete', 'forget']);

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function assertPlanShape(plan) {
  if (plan === null || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new Error('the plan is not a JSON object');
  }
  if (typeof plan.format_version !== 'string') {
    throw new Error('the plan has no format_version: is this the output of `terraform show -json`?');
  }
  const list = plan.resource_changes ?? [];
  if (!Array.isArray(list)) throw new Error('resource_changes is not a list');
  const outputs = plan.output_changes ?? {};
  if (outputs === null || typeof outputs !== 'object' || Array.isArray(outputs)) throw new Error('output_changes is not an object');
  return { list, outputs };
}

function readActions(name, change) {
  const actions = change?.actions;
  if (!Array.isArray(actions) || actions.length === 0) throw new Error(`${name} has no action list`);
  const unknown = actions.find((action) => !KNOWN_ACTIONS.has(action));
  if (unknown !== undefined) throw new Error(`${name} has an action this script does not know: ${String(unknown)}`);
  return [...actions];
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The top-level attribute names an update changes, or that stay unknown until apply. */
function changedAttributes(change) {
  const before = isObject(change.before) ? change.before : {};
  const after = isObject(change.after) ? change.after : {};
  const unknown = isObject(change.after_unknown) ? change.after_unknown : {};
  const names = new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(unknown)]);
  return [...names].filter((name) => unknown[name] || JSON.stringify(before[name]) !== JSON.stringify(after[name])).sort(byText);
}

/**
 * One resource entry as `{ address, actions, from?, imported?, attributes? }`,
 * or null when it changes nothing at all.
 */
function readChange(entry) {
  const address = entry?.address;
  if (typeof address !== 'string' || address === '') throw new Error('a resource change has no address');
  const actions = readActions(address, entry.change);
  const moved = typeof entry.previous_address === 'string' && entry.previous_address !== address;
  const imported = isObject(entry.change.importing);
  const idle = actions.length === 1 && (actions[0] === 'no-op' || actions[0] === 'read');
  if (idle && !moved && !imported) return null;
  const change = {
    address,
    actions,
    ...(moved ? { from: entry.previous_address } : {}),
    ...(imported ? { imported: true } : {}),
    ...(actions.includes('update') ? { attributes: changedAttributes(entry.change) } : {}),
  };
  // The id an import adopts (an Azure resource id holds the subscription
  // id) goes into the fingerprint, so the apply cannot adopt another
  // object, but never into any output: it is kept off JSON and markdown by
  // being non-enumerable.
  if (imported) Object.defineProperty(change, 'importId', { value: JSON.stringify(entry.change.importing.id ?? entry.change.importing), enumerable: false });
  return change;
}

/** One output entry as `{ address: 'output.<name>', actions }`, or null for a no-op. */
function readOutput([name, change]) {
  const address = `output.${name}`;
  const actions = readActions(address, change);
  return actions.length === 1 && actions[0] === 'no-op' ? null : { address, actions };
}

// Plain code-unit order, the same on every machine, so the fingerprint
// cannot change with the runner's locale.
function byText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}
const byAddress = (a, b) => byText(a.address, b.address);

/**
 * The changes a plan makes, sorted. A no-op and a data-source read are left
 * out unless the resource is also moved or imported: neither changes
 * anything, and a read can appear or not from one plan to the next. Outputs
 * that change are listed as `output.<name>`. Anything malformed throws, so a
 * plan that cannot be judged is never judged equal.
 */
export function planChanges(plan) {
  const { list, outputs } = assertPlanShape(plan);
  return [...list.map(readChange), ...Object.entries(outputs).map(readOutput)].filter(Boolean).sort(byAddress);
}

/** sha256 over the sorted changes, in a fixed text form. */
export function fingerprint(changes) {
  const text = changes
    .map((c) => [c.address, c.actions.join(','), c.from ?? '', c.imported ? `import ${c.importId ?? ''}` : '', (c.attributes ?? []).join(',')].join('\t'))
    .join('\n');
  return createHash('sha256').update(text).digest('hex');
}

/** How a change is counted; `other` is a move, import, forget or output change alone. */
function kindOf({ address, actions }) {
  if (address.startsWith('output.')) return 'other';
  if (actions.includes('create') && actions.includes('delete')) return 'replace';
  return ['create', 'delete', 'update'].find((action) => actions.includes(action)) ?? 'other';
}

export function counts(changes) {
  const total = { create: 0, update: 0, delete: 0, replace: 0, other: 0 };
  for (const change of changes) total[kindOf(change)] += 1;
  return total;
}

function cell(text) {
  // Backslash first, so the escape added for `|` cannot be undone by one
  // already in the address.
  return String(text)
    .replace(GUID, '<guid>')
    .replace(EMAIL, '<email>')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'");
}

function describeChange(change) {
  const notes = [];
  if (change.from) notes.push(`moved from ${cell(change.from)}`);
  if (change.imported) notes.push('imported');
  if (change.attributes?.length) notes.push(`changes ${change.attributes.map(cell).join(', ')}`);
  return notes.length ? ` (${notes.join('; ')})` : '';
}

export function markdown(changes) {
  const c = counts(changes);
  const lines = [
    `**${c.create} to add, ${c.update} to change, ${c.delete} to destroy, ${c.replace} to replace, ${c.other} other.**`,
    '',
    `Fingerprint: \`${fingerprint(changes)}\``,
    '',
  ];
  if (changes.length === 0) {
    lines.push('No changes.');
    return lines.join('\n');
  }
  lines.push('| Resource | Action |', '|---|---|');
  for (const change of changes) {
    lines.push(`| \`${cell(change.address)}\`${describeChange(change)} | ${change.actions.join(' then ')} |`);
  }
  return lines.join('\n');
}

const USAGE = 'usage: terraform-plan-fingerprint.mjs <plan.json> [--markdown | --expect <sha256>]';

/** The plan's changes, or null after saying why it could not be read. */
function readPlan(path) {
  try {
    return planChanges(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    // The message names a reason or an address, never a value from the plan.
    console.error(`The plan could not be read: ${error instanceof SyntaxError ? 'not valid JSON' : error.message}`);
    return null;
  }
}

function expectFingerprint(changes, value) {
  if (!/^[0-9a-f]{64}$/.test(value ?? '')) {
    console.error('--expect needs the 64-character fingerprint the plan job printed');
    return 2;
  }
  const actual = fingerprint(changes);
  if (actual !== value) {
    console.error(`The plan differs from the approved one: approved ${value}, now ${actual}. Nothing was applied; run the plan again and review it.`);
    return 1;
  }
  console.log(`The plan matches the approved one (${actual}).`);
  return 0;
}

const MODES = {
  json: (changes) => {
    console.log(JSON.stringify({ fingerprint: fingerprint(changes), counts: counts(changes), changes }));
    return 0;
  },
  '--markdown': (changes) => {
    console.log(markdown(changes));
    return 0;
  },
  '--expect': expectFingerprint,
};

export function main(argv) {
  const path = argv[2];
  const mode = MODES[argv[3] ?? 'json'];
  if (!path) {
    console.error(USAGE);
    return 2;
  }
  if (!mode || argv[3] === 'json') {
    console.error(`unknown option ${argv[3]}`);
    return 2;
  }
  const changes = readPlan(path);
  return changes === null ? 2 : mode(changes, argv[4]);
}

if (process.argv[1] && process.argv[1].endsWith('terraform-plan-fingerprint.mjs')) {
  process.exit(main(process.argv));
}
