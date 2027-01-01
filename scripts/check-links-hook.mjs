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
import { pathToFileURL } from 'node:url';

const TITLE = /\b(?:next steps?|your steps|waiting (?:on|for) you)\b/i;
const LINK = /\]\([^)\s]+\)|https?:\/\/\S+/;
/** An item that says there is nothing to do needs no link. */
const NOTHING = /^(?:\*\*)?(?:nothing|none|no action)\b/i;
const ITEM = /^(?:[-*+]|\d{1,3}[.)]|\*\*\d{1,3}[.)])\s+(.*)$/;
const HEADING = /^#{1,6}\s/;

/** A heading, or a short line that is all bold or ends in a colon. A numbered bold line is an item. */
const isTitle = (line) =>
  !ITEM.test(line) && (HEADING.test(line) || /^\*\*[^*]{1,80}\*\*:?$/.test(line) || (line.length <= 80 && /:(?:\*\*)?$/.test(line)));

const withoutCode = (text) => text.replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm, '');

/** The items with no link, as their first lines. The lines under an item belong to it. */
export function itemsWithoutLink(reply) {
  const items = [];
  let inList = false;
  let item = null;
  for (const raw of withoutCode(String(reply ?? '')).split(/\r?\n/)) {
    const line = raw.trimEnd();
    const found = ITEM.exec(line);
    if (isTitle(line)) {
      inList = TITLE.test(line);
      item = null;
    } else if (inList && found && !(item?.bold && !line.startsWith('**'))) {
      item = { first: found[1], text: line, bold: line.startsWith('**') };
      items.push(item);
    } else if (item && line) {
      item.text += `\n${line}`;
    }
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
