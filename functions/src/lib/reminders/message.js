/**
 * reminders/message.js: the Telegram text of one reminder at one stage. The
 * daily timer (timers/reminders.js) decides which stage has come and sends it.
 */
import { daysUntil } from './calendar.js';
import { PROVIDED_ROWS, isTimedExamRow } from './settings.js';

const MAX_NOTES_IN_MESSAGE = 400;

const TITLE_PREFIX = Object.freeze({ ahead: 'Coming up', due: 'Due today', overdue: 'Overdue' });

/** "in 7 days" / "today" / "3 days overdue". */
export function describeDistance(days) {
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

/**
 * The message's last line. A kept row (PROVIDED_ROWS) cannot be marked done
 * on the sheet, so it says where it goes away instead.
 */
function closingLine(reminder, stage) {
  const provider = PROVIDED_ROWS.find(({ prefix }) => reminder.id?.startsWith(prefix));
  if (provider) {
    return stage === 'overdue'
      ? `Said again weekly until it is handled in ${provider.keeper}, which keeps this reminder.`
      : `Kept by ${provider.keeper}: it goes once it is handled there.`;
  }
  return stage === 'overdue'
    ? 'Said again weekly until it is marked done on Platform Settings → Alerts and reminders.'
    : 'Mark it done on Platform Settings → Alerts and reminders once it is handled.';
}

/** What a message opens with: the date and how far off it is, or nothing for an exam whose title has its own day and hour. */
function opening(reminder, stage, today) {
  if (isTimedExamRow(reminder)) return { prefix: stage === 'ahead' ? 'Coming up: ' : '', lines: [] };
  const days = daysUntil(reminder.dueDate, today);
  return { prefix: `${TITLE_PREFIX[stage]}: `, lines: [`Due ${reminder.dueDate} (${describeDistance(days)}).`, ''] };
}

/** The Telegram text for one reminder at one stage. */
export function reminderMessage(reminder, stage, today) {
  const { prefix, lines } = opening(reminder, stage, today);
  if (reminder.notes) {
    const notes =
      reminder.notes.length > MAX_NOTES_IN_MESSAGE
        ? `${reminder.notes.slice(0, MAX_NOTES_IN_MESSAGE)}…`
        : reminder.notes;
    lines.push(notes, '');
  }
  if (reminder.url) lines.push(reminder.url, '');
  lines.push(closingLine(reminder, stage));
  return { title: `${prefix}${reminder.title}`, message: lines.join('\n') };
}
