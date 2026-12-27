import React from 'react';

/** A playbook's first run: some tasks change the server, the rest find it right already. */
const TASKS = [
  { name: 'Read the facts', result: 'ok' },
  { name: 'Install updates', result: 'changed' },
  { name: 'Set SSH rules', result: 'ok' },
  { name: 'Start the firewall', result: 'changed' },
  { name: 'Check it all again', result: 'ok' },
];

export default function AnsibleArt() {
  return (
    <div className="ansible-play font-mono" aria-hidden="true">
      <p>PLAY [harden linux servers]</p>
      <ul>
        {TASKS.map((task) => (
          <li key={task.name}>
            <span>{task.name}</span>
            <span data-changed={task.result === 'changed' || undefined}>{task.result}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
