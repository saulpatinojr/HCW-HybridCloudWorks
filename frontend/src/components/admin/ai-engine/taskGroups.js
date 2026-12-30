/**
 * The AI tasks grouped by what they are for: this build's copy of the
 * server's table (functions/src/lib/ai/task-groups.js). The page needs a copy
 * because the website deploys before the server does, so the server that is
 * live may not send the groups yet. taskGroups.test.js fails when the two
 * differ; change the server's file first.
 *
 * A group is only a heading. It decides nothing about which provider may
 * serve a task.
 */

export const TASK_GROUPS = Object.freeze([
  {
    id: 'writing',
    label: 'Writing',
    about: 'Drafts, rewrites and captions: the words a reader sees.',
    tasks: [
      'forgeDrafting',
      'forgeAssist',
      'draftWriter',
      'interviewDrafting',
      'socialCaption',
      'voiceCalibration',
    ],
  },
  {
    id: 'review',
    label: 'Review and checks',
    about: 'Reading a piece to score it, tag it or check its facts.',
    tasks: ['inspector', 'critique', 'forgeGrading', 'deepReview', 'deepReviewSources'],
  },
  {
    id: 'episodes',
    label: 'Episode scripts',
    about:
      'Two-host scripts for Listen & Learn and the podcast, and the pages they are built from.',
    tasks: ['listenAndLearn', 'sourceGrounding', 'podcastScript'],
  },
  {
    id: 'voice',
    label: 'Voice and recordings',
    about: 'Reading a script aloud, and turning a recording into text.',
    tasks: ['listenAndLearnSpeech', 'podcastVoice', 'articleVoice', 'recordingTranscript'],
  },
  {
    id: 'images',
    label: 'Images',
    about: 'Planning a cover, making pictures and describing them.',
    tasks: ['coverBrief', 'coverArt', 'manualImages', 'altText'],
  },
  {
    id: 'own-tools',
    label: 'Your own tools',
    about:
      'Answers only you see: your notes, your stored files, Telegram and the speaking estimate.',
    tasks: ['brainAssistant', 'documentScan', 'documentNotes', 'telegram', 'speakingEstimate'],
  },
  {
    id: 'visitors',
    label: 'Visitor answers',
    about: 'The two Explain buttons anyone on the public site can press.',
    tasks: ['pricingExplain', 'landingZoneExplain'],
  },
  {
    id: 'planned',
    label: 'Not connected yet',
    about: 'Listed so the gap is visible. Nothing runs.',
    tasks: ['pageOcr', 'embeddings'],
  },
]);

/**
 * Where a task goes when this build's table does not name it: a server newer
 * than the website has added one. It is still listed and can still be set.
 */
export const OTHER_GROUP = Object.freeze({
  id: 'other',
  label: 'Other tasks',
  about: 'Tasks added since this page was built.',
  tasks: [],
});

/** The group a task is listed under, or null. */
export function groupOfTask(task) {
  return TASK_GROUPS.find((group) => group.tasks.includes(task)) || null;
}

/**
 * The resolver's tasks under their headings, in the table's order: each
 * group with the `[task, resolved]` rows the server sent for it. A group
 * with no row is left out, and a task no group names is under "Other tasks",
 * so every task the server sends is on the page exactly once.
 */
export function groupedTasks(tasks = {}) {
  const sent = Object.entries(tasks);
  const named = new Set(TASK_GROUPS.flatMap((group) => group.tasks));
  const groups = TASK_GROUPS.map((group) => ({
    ...group,
    rows: group.tasks
      .filter((task) => Object.hasOwn(tasks, task))
      .map((task) => [task, tasks[task]]),
  }));
  const other = { ...OTHER_GROUP, rows: sent.filter(([task]) => !named.has(task)) };
  return [...groups, other].filter((group) => group.rows.length > 0);
}
