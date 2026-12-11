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
 * actions. Values may differ (a timestamp, a token that is only known after
 * apply); the set of changes may not.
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
 * the plan: only addresses, which are written in this repository's own files,
 * and action names.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const KNOWN_ACTIONS = new Set(['no-op', 'create', 'read', 'update', 'delete']);

/**
 * The changes a plan makes, sorted, as `{ address, actions }`. A no-op and a
 * data-source read are left out: neither changes anything, and a read can
 * appear or not from one plan to the next. Anything else malformed throws,
 * so a plan that cannot be judged is never judged equal.
 */
export function planChanges(plan) {
  if (plan === null || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new Error('the plan is not a JSON object');
  }
  if (typeof plan.format_version !== 'string') {
    throw new Error('the plan has no format_version: is this the output of `terraform show -json`?');
  }
  const list = plan.resource_changes ?? [];
  if (!Array.isArray(list)) throw new Error('resource_changes is not a list');
  const changes = [];
  for (const entry of list) {
    const address = entry?.address;
    const actions = entry?.change?.actions;
    if (typeof address !== 'string' || address === '') throw new Error('a resource change has no address');
    if (!Array.isArray(actions) || actions.length === 0) throw new Error(`${address} has no action list`);
    for (const action of actions) {
      if (!KNOWN_ACTIONS.has(action)) throw new Error(`${address} has an action this script does not know: ${String(action)}`);
    }
    if (actions.length === 1 && (actions[0] === 'no-op' || actions[0] === 'read')) continue;
    const moved = typeof entry.previous_address === 'string' && entry.previous_address !== address;
    changes.push({ address, actions: [...actions], ...(moved ? { from: entry.previous_address } : {}) });
  }
  changes.sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
  return changes;
}

/** sha256 over the sorted changes, in a fixed text form. */
export function fingerprint(changes) {
  const text = changes.map((c) => `${c.address}\t${c.actions.join(',')}\t${c.from ?? ''}`).join('\n');
  return createHash('sha256').update(text).digest('hex');
}

export function counts(changes) {
  const total = { create: 0, update: 0, delete: 0, replace: 0 };
  for (const { actions } of changes) {
    if (actions.includes('create') && actions.includes('delete')) total.replace += 1;
    else if (actions.includes('create')) total.create += 1;
    else if (actions.includes('delete')) total.delete += 1;
    else if (actions.includes('update')) total.update += 1;
  }
  return total;
}

function cell(text) {
  return String(text).replace(/\|/g, '\\|').replace(/`/g, "'");
}

export function markdown(changes) {
  const c = counts(changes);
  const lines = [
    `**${c.create} to add, ${c.update} to change, ${c.delete} to destroy, ${c.replace} to replace.**`,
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
    const moved = change.from ? ` (moved from ${cell(change.from)})` : '';
    lines.push(`| \`${cell(change.address)}\`${moved} | ${change.actions.join(' then ')} |`);
  }
  return lines.join('\n');
}

export function main(argv) {
  const path = argv[2];
  const flag = argv[3];
  const value = argv[4];
  if (!path) {
    console.error('usage: terraform-plan-fingerprint.mjs <plan.json> [--markdown | --expect <sha256>]');
    return 2;
  }
  let changes;
  try {
    changes = planChanges(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    // The message names a reason or an address, never a value from the plan.
    console.error(`The plan could not be read: ${error instanceof SyntaxError ? 'not valid JSON' : error.message}`);
    return 2;
  }
  if (flag === '--markdown') {
    console.log(markdown(changes));
    return 0;
  }
  if (flag === '--expect') {
    if (!/^[0-9a-f]{64}$/.test(value ?? '')) {
      console.error('--expect needs the 64-character fingerprint the plan job printed');
      return 2;
    }
    const actual = fingerprint(changes);
    if (actual === value) {
      console.log(`The plan matches the approved one (${actual}).`);
      return 0;
    }
    console.error(`The plan differs from the approved one: approved ${value}, now ${actual}. Nothing was applied; run the plan again and review it.`);
    return 1;
  }
  if (flag !== undefined) {
    console.error(`unknown option ${flag}`);
    return 2;
  }
  console.log(JSON.stringify({ fingerprint: fingerprint(changes), counts: counts(changes), changes }));
  return 0;
}

if (process.argv[1] && process.argv[1].endsWith('terraform-plan-fingerprint.mjs')) {
  process.exit(main(process.argv));
}
