/**
 * A session's own status on the talk form: the choices come from the talk's
 * status list, a status is sent only when one was picked, and the page can
 * tell when a status it sent is not on the stored talk afterwards. Every
 * event and session here is made up.
 */
import { describe, expect, it } from 'vitest';
import { SPEAKING_STATUSES, SPEAKING_STATUS_INFO } from '@/lib/speakingEvents';
import { EMPTY_FORM, buildSpeakingEventPayload, formFromManual } from './eventModel';
import {
  SESSION_STATUS_OPTIONS,
  sentSessionStatuses,
  sessionStatusOf,
  sessionStatusPart,
  statusesNotKept,
} from './sessionStatus';

const form = (sessions) => ({ ...EMPTY_FORM, _manualName: 'Example Conf', sessions });
const sentSessions = (sessions) => buildSpeakingEventPayload(null, form(sessions)).sessions;

describe('the session status choices', () => {
  it('start with "Same as the talk" and then list the talk statuses, with the talk’s own labels', () => {
    expect(SESSION_STATUS_OPTIONS[0]).toEqual({ value: '', label: 'Same as the talk' });
    expect(SESSION_STATUS_OPTIONS.slice(1)).toEqual(
      SPEAKING_STATUSES.map((status) => ({
        value: status,
        label: SPEAKING_STATUS_INFO[status].label,
      }))
    );
  });
});

describe('what a save sends for a session', () => {
  it('sends a session nobody touched exactly as before, with no status key', () => {
    const [session] = sentSessions([
      { title: 'Example Session', abstract: '', slidesUrl: '', videoUrl: '' },
    ]);
    expect(session).toEqual({
      title: 'Example Session',
      abstract: '',
      slidesUrl: null,
      videoUrl: null,
    });
    expect(session).not.toHaveProperty('status');
  });

  it('sends no status key for "Same as the talk" or for a value that is not a status', () => {
    const sessions = sentSessions([
      { title: 'First Session', status: '' },
      { title: 'Second Session', status: 'published' },
    ]);
    for (const session of sessions) expect(session).not.toHaveProperty('status');
  });

  it('sends the status that was picked', () => {
    const [session] = sentSessions([{ title: 'Example Session', status: 'proposed' }]);
    expect(session.status).toBe('proposed');
  });

  it('sends a stored session’s status back, so a save does not clear it', () => {
    const opened = formFromManual({
      _docId: 'talk-1',
      name: 'Example Conf',
      sessions: [{ title: 'Example Session', status: 'declined' }],
    });
    expect(buildSpeakingEventPayload(null, opened).sessions[0].status).toBe('declined');
  });
});

describe('the small helpers', () => {
  it('read a real status, and nothing for anything else', () => {
    expect(sessionStatusOf({ status: 'accepted' })).toBe('accepted');
    expect(sessionStatusOf({ status: 'constructor' })).toBe('');
    expect(sessionStatusOf({})).toBe('');
    expect(sessionStatusOf(null)).toBe('');
    expect(sessionStatusPart({ status: 'idea' })).toEqual({ status: 'idea' });
    expect(sessionStatusPart({ status: '' })).toEqual({});
  });

  it('list the sessions of a payload that carry a status', () => {
    expect(
      sentSessionStatuses([
        { title: 'First Session' },
        { title: 'Second Session', status: 'proposed' },
      ])
    ).toEqual([{ title: 'Second Session', status: 'proposed' }]);
    expect(sentSessionStatuses(undefined)).toEqual([]);
  });
});

describe('statusesNotKept', () => {
  const sent = [{ title: 'Example Session', status: 'proposed' }];

  it('is true when the stored talk’s session has no status (a server that drops the key)', () => {
    expect(statusesNotKept(sent, { sessions: [{ title: 'Example Session' }] })).toBe(true);
    expect(statusesNotKept(sent, { sessions: [] })).toBe(true);
    expect(statusesNotKept(sent, {})).toBe(true);
  });

  it('is false when the stored talk kept the status', () => {
    expect(
      statusesNotKept(sent, { sessions: [{ title: 'Example Session', status: 'proposed' }] })
    ).toBe(false);
  });

  it('is false when nothing was sent, or the talk is not in the list', () => {
    expect(statusesNotKept([], { sessions: [] })).toBe(false);
    expect(statusesNotKept(null, { sessions: [] })).toBe(false);
    expect(statusesNotKept(sent, undefined)).toBe(false);
  });
});
