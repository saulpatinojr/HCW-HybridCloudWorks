/**
 * check-links-hook.mjs: a Stop hook (a small program Claude Code runs when a
 * session is about to end its reply). It reads the reply and, when an item in
 * a "next steps" or "waiting on you" list has no link, sends the reply back
 * once to be fixed. The rule is in .claude/CLAUDE.md, "Everything named to the
 * owner carries its link".
 *
 * It was a file on the owner's computer until 2027-01-01 and got lost with its
 * folder. It lives here so that every copy of the repository has it.
 *
 * It never sends the same reply back twice (`stop_hook_active`), and a fault
 * of its own never holds a reply up. It reads only the reply, and saves and
 * sends nothing.
 */
import './lib/require-new-node.mjs';

const TITLE = /\b(?:next steps?|your steps|waiting (?:on|for) you)\b/i;
const LINK = /\]\([^)\s]+\)|https?:\/\/\S+/;
/** An item that says there is nothing to do needs no link. */
const NOTHING = /^(?:\*\*)?(?:nothing|none|no action)\b/i;
const ITEM = /^( *)([-*+]|\d{1,3}[.)]|\*\*\d{1,3}[.)])( +)(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;

/**
 * How high a title stands: 1 to 6 for a heading, 7 for a short line that is
 * all bold, 8 for a short line that ends in a colon; 0 when it is no title.
 * Only a title as high as the list's own ends that list.
 */
function titleLevel(line) {
  const heading = /^(#{1,6})\s/.exec(line);
  if (heading) return heading[1].length;
  if (ITEM.test(line) || /^\s/.test(line) || line.length > 84) return 0;
  if (/^\*\*[^*]+\*\*:?$/.test(line)) return 7;
  return /:(?:\*\*)?$/.test(line) ? 8 : 0;
}

/** The lines outside fenced code. A fence ends at one of the same kind that is at least as long. */
function linesOutsideCode(reply) {
  let open = '';
  return String(reply ?? '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => {
      const [, fence, rest] = FENCE.exec(line) ?? [];
      if (!open) {
        open = fence ?? '';
        return !fence;
      }
      if (fence?.[0] === open[0] && fence.length >= open.length && !rest) open = '';
      return false;
    });
}

/** True when `found` starts an item of its own, and is not a part of `item`, the one above it. */
function startsItem(found, item) {
  const [, indent, marker] = found;
  if (!item) return indent.length <= 3;
  // Bullets under a bold numbered step are its details.
  if (item.bold && /^[-*+]$/.test(marker)) return false;
  return indent.length < item.textStartsAt;
}

const newItem = ([line, indent, marker, space, first]) => ({
  first,
  text: line,
  bold: marker.startsWith('**'),
  textStartsAt: indent.length + marker.length + space.length,
});

/** The items with no link, as their first lines. The lines under an item belong to it. */
export function itemsWithoutLink(reply) {
  const items = [];
  let listLevel = 0;
  let item = null;
  let afterBlank = false;
  for (const line of linesOutsideCode(reply)) {
    const level = titleLevel(line);
    const found = ITEM.exec(line);
    if (level && (!listLevel || level <= listLevel)) {
      listLevel = TITLE.test(line) ? level : 0;
      item = null;
    } else if (level) {
      item = null;
    } else if (listLevel && found && startsItem(found, item)) {
      item = newItem(found);
      items.push(item);
    } else if (item && line) {
      // A paragraph of its own, after an empty line, is not part of the item.
      if (afterBlank && !found && !line.startsWith(' ')) item = null;
      else item.text += `\n${line}`;
    }
    afterBlank = !line;
  }
  return items.filter(({ first, text }) => !LINK.test(text) && !NOTHING.test(first)).map(({ first }) => first.slice(0, 120));
}

/** What to answer Claude Code: an object to send a reply back, or null to let it end. */
export function decide(input) {
  if (input?.stop_hook_active) return null;
  const missing = itemsWithoutLink(input?.last_assistant_message);
  if (missing.length === 0) return null;
  return {
    decision: 'block',
    reason: `These items in a next-steps or waiting-on-you list have no link. Send the list again with a link to the thing itself in each item, or say that no page exists for it:\n${missing.map((first) => `- ${first}`).join('\n')}`,
  };
}

async function main() {
  try {
    let text = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
    const answer = decide(JSON.parse(text));
    if (answer) process.stdout.write(JSON.stringify(answer));
  } catch {
    process.stderr.write('check-links-hook: the reply could not be read, so it was not checked.\n');
  }
}

if (import.meta.main) await main();
