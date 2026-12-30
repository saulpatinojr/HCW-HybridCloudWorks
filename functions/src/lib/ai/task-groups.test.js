/**
 * The task groups (task-groups.js): every task is under exactly one heading,
 * and a heading is only a heading.
 */
import { describe, it, expect } from 'vitest';
import { AI_TASKS, PLANNED_TASKS, PUBLIC_TASKS, TASK_NAMES } from './tasks.js';
import { TASK_GROUPS, TASK_GROUP_IDS, groupOfTask } from './task-groups.js';

describe('the task groups', () => {
  it('list every task once, and no task the registry does not have', () => {
    const listed = TASK_GROUPS.flatMap((group) => group.tasks);
    expect([...listed].sort()).toEqual([...TASK_NAMES].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('have a short heading and one line about the work each', () => {
    expect(new Set(TASK_GROUP_IDS).size).toBe(TASK_GROUP_IDS.length);
    for (const group of TASK_GROUPS) {
      expect(group.label.split(/\s+/).length, group.id).toBeLessThanOrEqual(4);
      expect(group.about.length, group.id).toBeGreaterThan(10);
      expect(group.tasks.length, group.id).toBeGreaterThan(0);
    }
  });

  it('keep the tasks visitors can press, and the ones not connected, under their own headings', () => {
    expect([...TASK_GROUPS.find((g) => g.id === 'visitors').tasks].sort()).toEqual([...PUBLIC_TASKS].sort());
    expect([...TASK_GROUPS.find((g) => g.id === 'planned').tasks].sort()).toEqual([...PLANNED_TASKS].sort());
  });

  it('find the group of a task, and nothing for a name that is not one', () => {
    expect(groupOfTask('forgeDrafting').id).toBe('writing');
    expect(groupOfTask('constructor')).toBeNull();
    expect(groupOfTask(undefined)).toBeNull();
  });

  it('are not read by the task table: no task carries a group', () => {
    for (const task of TASK_NAMES) expect(AI_TASKS[task]).not.toHaveProperty('group');
  });
});
