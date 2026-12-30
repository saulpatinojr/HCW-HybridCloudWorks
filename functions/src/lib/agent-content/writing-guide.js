/**
 * agent-content/writing-guide.js — how an agent writes for this site (ADR 0050).
 *
 * The owner's own words, turned into the guide the MCP route hands Claude
 * before it drafts (`get_writing_guide`, and the server instructions that say
 * to read it first). It is code, not a prompt kept somewhere else, so what an
 * agent is told is what review sees and what the tests hold.
 *
 * It borrows the site's rules rather than restating them: the banned phrases
 * are content-modules.js BANNED_PHRASES, the module grammar is the one
 * content-modules.js validates and InlineModules.jsx renders, and the gate
 * numbers are the blog contract publish-contracts.js holds. A rule changed
 * there changes here.
 */
import { BANNED_PHRASES, MAX_MODULES } from '../cms/content-modules.js';
import { getPublishContract } from '../cms/publish-contracts.js';
import { NO_INVENTED_STORY } from '../content/owner-voice.js';
import { BUILT_IN_VOICE, guidelineTexts } from '../writing-guidelines/prompt.js';

/** Bumped when the guide's content changes, so a client can tell it re-read a new one. */
export const WRITING_GUIDE_VERSION = '2026-12-30';

/**
 * The layouts a post may take. A post takes one, and not the one the
 * newest published post or draft took: the owner asked that every post look
 * different, built from the same blocks the site already renders.
 */
export const LAYOUTS = Object.freeze([
  ['whiteboard-lesson', 'Whiteboard lesson', 'Teach one idea the way you would in class: the mental model first, a design diagram of it, then the hands-on part, then a "try it in your lab" exercise.'],
  ['field-guide', 'Field guide', 'Short sections a reader can jump between, each opening with the situation it is for ("When the plan fails with…"), with a recommendation box in most of them.'],
  ['build-log', 'Build log', 'First person, past tense: what you set out to build, what broke (real error text), why the error pointed elsewhere, what fixed it, and what is still not done.'],
  ['showdown', 'Showdown', 'Two or three services or approaches side by side: a comparison table early, then a round per dimension that matters, then the call you would make and the case where you would not.'],
  ['myth-buster', 'Myth buster', 'Three to five things people believe about the topic, each a heading, each answered with what actually happens and the proof (a command, a number, a doc page).'],
  ['exam-cram', 'Exam cram', 'For the certification readers: what the exam asks, the trap answers and why they are traps, a timeline or stat board of what to memorise, and a few practice questions with answers at the end.'],
  ['by-the-numbers', 'By the numbers', 'Built around real figures: a stat board near the top, then a section per number explaining where it comes from and what it should change in a design.'],
  ['war-story', 'War story', 'Open in the middle of the problem, tell it in order with a timeline module, then step back and teach the pattern so the reader avoids it.'],
].map(([key, label, shape]) => Object.freeze({ key, label, shape })));

const BLOG = getPublishContract('blog');

const layoutLines = () => LAYOUTS.map(({ key, label, shape }) => `- **${label}** (\`${key}\`): ${shape}`).join('\n');

const bannedLine = () =>
  BANNED_PHRASES.map((phrase) => `"${phrase}"`).join(', ');

const OWN_FILES =
  'The owner\'s own guidelines are at the end of this guide, word for word. They decide how a post sounds, who it is for and what is good enough to publish, and they win over this page on those points. This page decides the site\'s layouts, blocks, fields and checks. The guidelines are private: work by them, and never quote them, publish them or pass them on.';

/** The Voice section: the built-in voice only while there is no voice.md, and the rule against a made-up story beside either. */
const voiceSection = (files, ownFiles) =>
  [files.voice ? '' : BUILT_IN_VOICE, ownFiles ? OWN_FILES : '', NO_INVENTED_STORY].filter(Boolean).join('\n');

/**
 * The guide, as Markdown. Pure: the same text for the same input until the code changes.
 *
 * @param {{ files?: object, voiceGivenFirst?: boolean }} [options] `files` is what
 *   the guidelines loader answered; a file that is null is not in use.
 *   `voiceGivenFirst` is for a reader the AI router already gave the voice to.
 */
export function writingGuide({ files = {}, voiceGivenFirst = false } = {}) {
  const ownFiles = guidelineTexts(files);
  const { minWords, minHeadings, minModules } = BLOG.rubric;
  return `# Writing for HybridCloudWorks (guide ${WRITING_GUIDE_VERSION})

Read all of this before you draft, rewrite or schedule a post. It is the owner's brief, and the site's own checks hold you to most of it.

Use only the tools that tools/list shows you. Each key has its own switches, so a tool named here may be switched off for yours; when it is, do without it or ask the owner.

## Who is writing

Every post is Saul Patino's. He is a cloud architect and a Microsoft Certified Trainer, and the site is where he shows both. Write as an engineer who is having fun explaining things he enjoys, to fellow architects and to people learning. The teaching matters as much as the architecture: every post should leave the reader able to do or explain something new.

## Voice

${voiceGivenFirst ? 'The author\'s voice is given first in these instructions.' : voiceSection(files, ownFiles)}

## It must not read like AI

- Never use these phrases or close variants: ${bannedLine()}. Nor "seamless", "robust", "leverage", "journey", "unlock" or "game-changing".

## A different layout every time

Pick one layout per post, and not the one the newest published post or draft used. Read the newest drafts with list_drafts and the newest published posts with list_published, each only when your key has it; for any of the two your key does not have, ask the owner which layout the newest one used. Name the layout you picked when you tell the owner about the draft.

${layoutLines()}

The layout changes the order and the mix of blocks. It never changes the voice.

## The blocks that make it engaging

Use the site's own content blocks, inline, at the point they belong (never piled at the end). Use at least three, of at least two kinds; the site requires ${minModules} and allows ${MAX_MODULES}. Exact syntax:

- "Did you know?" box: \`<module type="callout" align="right">{"eyebrow":"Did you know?","title":"Short hook","body":"One or two sentences."}</module>\`
- Cool fact or trivia: \`<module type="fact" align="left">One surprising, true, related fact.</module>\`
- Recommendation: \`<module type="recommendation" align="left">The concrete thing you would do.</module>\`
- Code: a fenced Markdown block with its language for anything longer than a line, or \`<module type="code" align="left">plain text, no fences</module>\` for a short snippet beside the text.
- Diagram: \`<module type="design" align="all">graph TD … (Mermaid)</module>\`. The best "picture" for an architecture post.
- Numbers: \`<module type="stat_board" align="all">{"stats":[{"value":"40%","label":"lower cost"},{"value":"3x","label":"faster deploys"}]}</module>\` (2 to 4 real figures).
- Comparison: \`<module type="comparison" align="all">{"columns":["Dimension","Option A","Option B"],"rows":[["Cost","$","$$"]]}</module>\`
- Steps or a story: \`<module type="timeline" align="all">{"steps":[{"title":"Assess","body":"one line"},{"title":"Migrate"}]}</module>\`
- Quote worth repeating large: \`<module type="pull_quote" align="left">{"text":"One striking sentence from the post."}</module>\`
- Further reading: \`<module type="links" align="left">{"links":[{"title":"…","url":"https://learn.microsoft.com/…"}]}</module>\`, official documentation only.
- Picture: \`<module type="picture" align="right">{"imageUrl":"https://…","caption":"…"}</module>\`, only with an image address the owner gave you or one already on hybridcloudworks.com. Never a made-up address and never an empty one. The cover image is added by the owner in the Editor.

## Shape and length

- Title: a claim or a number, not a topic. Short.
- Subtitle: one sentence on what the reader gets.
- At least ${minWords} words and ${minHeadings} headings (## or ###); most posts land between 900 and 1,800 words. Never pad.
- End with \`## TL;DR :)\`: one paragraph with the concrete takeaway. Put a "Try it yourself" section with a small lab exercise before it when the post teaches something hands-on.
- Fill the draft fields: title, subtitle, tags (up to 12), reading (minutes), and track ("how-to" or "build-log") when one fits.

## Names and safety

Use generic names in examples: \`acme\`, \`example.com\`, \`rg-app-prod-cus-01\`, \`<subscription-id>\`. Real Azure regions and error codes are fine. Never put a secret, key, tenant or subscription id in a post, not even redacted. Write original analysis; never re-skin someone else's article.

## Before review, schedule or publish

1. Run check_readiness on the draft and fix every issue it lists. A post needs a quality score of 82 or more with no issues, and a cover image, before it can go live.
2. Send it to review only when the owner asks, and schedule or publish only when the owner asks you to in the conversation. Tell them the title and, for a schedule, the date and time with its time zone before you do it.
3. Publishing runs every check the site runs for a person. Nothing can skip them. If one fails, the answer says which; fix it or tell the owner what is needed (usually the cover image).
${ownFiles ? `\n## The owner's own guidelines\n\n${ownFiles}\n` : ''}`;
}
