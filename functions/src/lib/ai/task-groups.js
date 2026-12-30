/**
 * task-groups.js — the AI tasks grouped by what they are for.
 *
 * The Tasks tab lists every task one by one. A group puts the tasks that do
 * the same kind of work under one heading, so the owner can see them
 * together and give the whole group one provider order in one save, while
 * every task can still be set by itself exactly as before.
 *
 * A GROUP IS ONLY A HEADING. It decides nothing: no lock, no default and no
 * provider is read from here. The resolver (select.js) never sees a group,
 * and a task's own rules (tasks.js `only`, `needs`, `public`) hold whichever
 * group it is listed under.
 *
 * Every task is in exactly one group (task-groups.test.js). The website holds
 * a copy of this table, because the server that is live when the website
 * deploys may not send it yet
 * (frontend/src/components/admin/ai-engine/taskGroups.js); a test there fails
 * when the two differ. This file imports nothing, so that test can read it.
 */

/** The groups in the order the page shows them: id, heading, one line about the work, and the tasks. */
export const TASK_GROUPS = Object.freeze([
  Object.freeze({
    id: 'writing',
    label: 'Writing',
    about: 'Drafts, rewrites and captions: the words a reader sees.',
    tasks: Object.freeze([
      'forgeDrafting',
      'forgeAssist',
      'draftWriter',
      'interviewDrafting',
      'socialCaption',
      'voiceCalibration',
    ]),
  }),
  Object.freeze({
    id: 'review',
    label: 'Review and checks',
    about: 'Reading a piece to score it, tag it or check its facts.',
    tasks: Object.freeze(['inspector', 'critique', 'forgeGrading', 'deepReview', 'deepReviewSources']),
  }),
  Object.freeze({
    id: 'episodes',
    label: 'Episode scripts',
    about: 'Two-host scripts for Listen & Learn and the podcast, and the pages they are built from.',
    tasks: Object.freeze(['listenAndLearn', 'sourceGrounding', 'podcastScript']),
  }),
  Object.freeze({
    id: 'voice',
    label: 'Voice and recordings',
    about: 'Reading a script aloud, and turning a recording into text.',
    tasks: Object.freeze(['listenAndLearnSpeech', 'podcastVoice', 'articleVoice', 'recordingTranscript']),
  }),
  Object.freeze({
    id: 'images',
    label: 'Images',
    about: 'Planning a cover, making pictures and describing them.',
    tasks: Object.freeze(['coverBrief', 'coverArt', 'manualImages', 'altText']),
  }),
  Object.freeze({
    id: 'own-tools',
    label: 'Your own tools',
    about: 'Answers only you see: your notes, your stored files, Telegram and the speaking estimate.',
    tasks: Object.freeze(['brainAssistant', 'documentScan', 'documentNotes', 'telegram', 'speakingEstimate']),
  }),
  Object.freeze({
    id: 'visitors',
    label: 'Visitor answers',
    about: 'The two Explain buttons anyone on the public site can press.',
    tasks: Object.freeze(['pricingExplain', 'landingZoneExplain']),
  }),
  Object.freeze({
    id: 'planned',
    label: 'Not connected yet',
    about: 'Listed so the gap is visible. Nothing runs.',
    tasks: Object.freeze(['pageOcr', 'embeddings']),
  }),
]);

/** The group ids, in order. */
export const TASK_GROUP_IDS = Object.freeze(TASK_GROUPS.map((group) => group.id));

/** The group a task is listed under, or null for a task this table does not name. */
export function groupOfTask(task) {
  return TASK_GROUPS.find((group) => group.tasks.includes(task)) || null;
}
