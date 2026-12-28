/**
 * The two diagram prompts of the Prompt Library: the wide diagram of an
 * architecture design, and the tall chart inside an article. Every design
 * diagram on the site was drawn with the first one.
 *
 * A prompt is made of three parts, joined by `buildDiagramPrompt`: what to
 * draw, the rules, and the source to draw it from. It is written for an AI
 * agent that has the designer pack of the cloud, which holds that cloud's icon
 * catalog, its drawing rules and its checks. How a finished diagram gets onto a
 * design's page: docs/content/design-diagrams.md.
 */

/** Raise it with every change of the words below; the page shows it. */
export const DIAGRAM_PROMPT_VERSION = '1.0';

/** The designer packs, by the provider whose icons they hold. */
export const DESIGNER_PACKS = Object.freeze({
  azure: { cloud: 'Azure', pack: 'Azure Expert Designer pack' },
  aws: { cloud: 'AWS', pack: 'AWS Expert Designer pack' },
  gcp: { cloud: 'Google Cloud', pack: 'Google Cloud Expert Designer pack' },
});

const READ_FIRST =
  'Read first, then list. List every part, boundary and connection that the source names, and where it says so. Draw nothing that the source does not name. If the source contradicts itself or the documentation of the cloud, say so before you draw. Do not fix it without saying so.';

const ICONS =
  'Use only the current official icons from the catalog of the pack. Put the product name beside or under each one. Never recolor, crop or stretch an icon. If there is no official icon, use a plain box with a label.';

const BOUNDARIES =
  'Draw the real boundaries: resource group, account or project, then network, then subnet. Each is a container with its own name. A managed service that is reached over a private endpoint stays outside the network. Only the endpoint is in the subnet.';

const LINES =
  'Label every line with what crosses it. Write a port or a protocol only when the source gives it. Blue and solid is for requests and data, purple and dashed for identity and secrets, gray and dotted for logs and settings. Add a legend when there are two or more kinds of line.';

const LOOK =
  'White background, Helvetica, and a title in sentence case. No mascot, no cover style and no decoration.';

const CHECKS =
  'Run both checks of the pack in strict mode, and fix everything they report. Then export the picture and look at it, at full size and at the width of a phone. No text is cut off, no line runs through a word, and no label sits on a border.';

const HAND_OVER =
  'Hand over four things: the draw.io file, the picture as a PNG at twice the size, one sentence of alt text that says what the diagram shows, and a caption. Never leave the title, the alt text or the caption empty.';

/** What each prompt is for, and the rules that only it has. */
export const DIAGRAM_JOBS = Object.freeze([
  {
    id: 'architecture-design',
    name: 'Architecture design',
    use: 'The wide diagram on the page of a design, with numbered steps that match How it works.',
    size: 'About 1600 by 900, up to 25 icons',
    task: 'Draw one architecture diagram for a page on hybridcloudworks.com.',
    example: {
      src: '/diagrams/azure/secure-2-tier-azure.svg',
      alt: 'The diagram of the Secure 2-Tier design, drawn with this prompt.',
    },
    rules: [
      READ_FIRST,
      'Make it wide, about 1600 by 900, with at most 25 icons and the main flow from left to right. Text is 15 to 17 px. Icons are 48 px on the longest side.',
      ICONS,
      BOUNDARIES,
      LINES,
      'Number the steps. Dark circles 1, 2, 3 match the numbers of How it works, one for one. Give them the ids step_1, step_2 and so on, so the page can place its pins.',
      'Give every part a plain id that lasts, such as appgw or pe_sql. The page and later edits depend on it.',
      LOOK,
      CHECKS,
      HAND_OVER,
      'Before you hand over, check three things. Every part of the picture is in the source. Every service that the source lists is in the picture, or named as left out. The numbers match the page.',
    ],
  },
  {
    id: 'article-chart',
    name: 'Article chart',
    use: 'A tall chart inside an article, with one idea that reads well on a phone.',
    size: '800 wide, 5 to 9 boxes',
    task: 'Draw one chart for an article on hybridcloudworks.com.',
    example: null,
    rules: [
      READ_FIRST,
      'Make it tall and 800 wide, with 5 to 9 boxes and one idea. Text is 19 px, and never under 15. It has to read well on a phone without zoom.',
      ICONS,
      'Draw a boundary only when the idea of the chart depends on it.',
      LINES,
      LOOK,
      CHECKS,
      HAND_OVER,
      'Before you hand over, check that every box is in the source, and that somebody who reads only the chart gets the idea of the section.',
    ],
  },
]);

/** The words of a piece of HTML, one line for each paragraph, heading and list item. The parser runs no scripts. */
const plainText = (html) =>
  new DOMParser()
    .parseFromString(String(html || '').replace(/<\/(p|h2|h3|li)>/g, '\n$&'), 'text/html')
    .body.textContent.split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

const listed = (rows, mark) => rows.map((row, index) => `${mark(index)} ${row}`).join('\n');

/** The page of a design as the text to draw from. Sections it does not have are left out. */
export function designSource(design) {
  const services = (design.keyServices || []).map(({ name, role }) => `${name}: ${role}`);
  return [
    ['Title', design.title],
    ['What it is', design.description],
    ['How it works', listed(design.howItWorks || [], (index) => `${index + 1}.`)],
    ['Key services', listed(services, () => '-')],
    ['Best practices', listed(design.practices || [], () => '-')],
    ['Overview', plainText(design.overview)],
  ]
    .filter(([, text]) => text)
    .map(([heading, text]) => `${heading}:\n${text}`)
    .join('\n\n');
}

/** The provider whose icons a design is drawn with: the FinOps designs are built on Google Cloud. */
export const packFor = (provider) => (DESIGNER_PACKS[provider] ? provider : 'gcp');

/**
 * The prompt, ready to paste.
 *
 * @param {{ job: object, provider: string, source?: string }} parts - one of
 *   DIAGRAM_JOBS, a key of DESIGNER_PACKS, and the text to draw from
 */
export function buildDiagramPrompt({ job, provider, source = '' }) {
  const { cloud, pack } = DESIGNER_PACKS[provider];
  return [
    `${job.task} Use the ${pack} and the official ${cloud} icons. Where the pack and these rules disagree, the pack decides about icons, containers and the structure of the file, and these rules decide about the size, the fonts and the look.`,
    `Rules:\n${listed(job.rules, (index) => `${index + 1}.`)}`,
    `Source to draw from:\n${source.trim() || '[Paste the section of the article or the page of the design here.]'}`,
  ].join('\n\n');
}
