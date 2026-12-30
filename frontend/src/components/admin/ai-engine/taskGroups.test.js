/**
 * The task groups on the page against the server's table
 * (functions/src/lib/ai/task-groups.js): the same groups, in the same order,
 * with the same headings and the same tasks. The website deploys before the
 * server, so the page keeps a copy; this is what stops the copy drifting.
 */
import { describe, it, expect } from 'vitest';
import { TASK_GROUPS as SERVER_GROUPS } from '../../../../../functions/src/lib/ai/task-groups.js';
import { OTHER_GROUP, TASK_GROUPS, groupOfTask, groupedTasks } from './taskGroups';

describe('the task groups, held to the server’s table', () => {
  it('are the same groups, headings and tasks, in the same order', () => {
    expect(JSON.parse(JSON.stringify(TASK_GROUPS))).toEqual(
      JSON.parse(JSON.stringify(SERVER_GROUPS))
    );
  });

  it('keep each heading to a few words', () => {
    for (const group of [...TASK_GROUPS, OTHER_GROUP]) {
      expect(group.label.split(/\s+/).length, group.id).toBeLessThanOrEqual(4);
    }
  });
});

describe('groupedTasks', () => {
  const tasks = {
    telegram: { label: 'Telegram assistant' },
    forgeDrafting: { label: 'Forge drafting' },
    forgeAssist: { label: 'Forge Studio assist' },
    aTaskAddedLater: { label: 'Something new' },
  };

  it('puts every task the server sent under one heading, in the table’s order', () => {
    const groups = groupedTasks(tasks);
    expect(groups.map((g) => [g.id, g.rows.map(([task]) => task)])).toEqual([
      ['writing', ['forgeDrafting', 'forgeAssist']],
      ['own-tools', ['telegram']],
      ['other', ['aTaskAddedLater']],
    ]);
    expect(groups.flatMap((g) => g.rows).length).toBe(Object.keys(tasks).length);
  });

  it('leaves out a group with no task, and has no "Other tasks" when every task is named', () => {
    expect(groupedTasks({ telegram: {} }).map((g) => g.id)).toEqual(['own-tools']);
    expect(groupedTasks({})).toEqual([]);
    expect(groupedTasks()).toEqual([]);
  });

  it('finds the group of a task', () => {
    expect(groupOfTask('podcastVoice').id).toBe('voice');
    expect(groupOfTask('constructor')).toBeNull();
  });
});
