/**
 * The site's half of letting a visitor into their lab (ADR 0065): what the
 * pane opens, who is given the key, how often, and that nothing keeps it. The
 * other half, the lab host's page, is lab-host/coder/visitor/visitor.js.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import React, { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DOOR_PATH,
  isReady,
  KEY_MESSAGE,
  keyToGiveOnce,
  PAGE_MESSAGE,
  useVisitorDoor,
  visitorDoor,
} from './visitorDoor';

const ORIGIN = 'https://code-server--lab-tfv--hcw-visitor-1.coder.lab.hybridcloudworks.com';
const accessUrl = `${ORIGIN}/?folder=/tmp/home/lab`;
const openUrl = `${ORIGIN}${DOOR_PATH}`;
const KEY = `${'a'.repeat(10)}-${'b'.repeat(22)}`;
const READY = { type: PAGE_MESSAGE, state: 'ready' };

describe('what the pane opens', () => {
  it('is the lab host’s page on the workspace’s own address, when the server names it', () => {
    expect(visitorDoor({ accessUrl, openUrl })).toEqual({ src: openUrl, origin: ORIGIN });
  });

  it('is the workspace’s address, and no key goes anywhere, with a server that names no page', () => {
    expect(visitorDoor({ accessUrl })).toEqual({ src: accessUrl, origin: null });
  });

  it.each([
    ['another workspace’s address', openUrl.replace('visitor-1', 'visitor-2')],
    ['an address outside the lab', `https://evil.example${DOOR_PATH}`],
    ['a longer name', `${ORIGIN}.evil.example${DOOR_PATH}`],
    ['plain http', openUrl.replace('https', 'http')],
    ['another page', `${ORIGIN}/`],
    ['no address', 'nonsense'],
  ])('and never %s, even when the server says so', (_name, door) => {
    expect(visitorDoor({ accessUrl, openUrl: door })).toEqual({ src: accessUrl, origin: null });
  });
});

describe('the key', () => {
  it('is given once, with the time that is left', () => {
    let now = 1000;
    const take = keyToGiveOnce(KEY, 3593, () => now);
    now += 2500;
    expect(take()).toEqual({ key: KEY, seconds: 3590 });
    expect(take()).toEqual({ key: null, seconds: 0 });
  });

  it('is not given once its time is up', () => {
    let now = 0;
    const take = keyToGiveOnce(KEY, 5, () => now);
    now = 5000;
    expect(take()).toEqual({ key: null, seconds: 0 });
  });

  it.each([
    [undefined, 3600],
    ['', 3600],
    [KEY, undefined],
    [KEY, '3600'],
  ])('is nothing when the server sent none (%s, %s)', (key, seconds) => {
    expect(keyToGiveOnce(key, seconds)).toBeUndefined();
  });
});

describe('who is answered', () => {
  function Pane({ takeKey, origin = ORIGIN }) {
    const frame = useRef(null);
    useVisitorDoor(frame, origin, takeKey);
    return <iframe ref={frame} title="lab" />;
  }
  /** The pane, and a way to have a window say something to the site. */
  function open(props) {
    const { container, unmount } = render(<Pane {...props} />);
    const frame = container.querySelector('iframe').contentWindow;
    const post = vi.spyOn(frame, 'postMessage').mockImplementation(() => {});
    const say = (event = {}) =>
      window.dispatchEvent(
        new MessageEvent('message', { source: frame, origin: ORIGIN, data: READY, ...event })
      );
    return { post, say, unmount };
  }

  afterEach(() => vi.restoreAllMocks());

  it('is this pane’s frame, asking from the editor’s address, and the answer can only be read there', () => {
    const { post, say } = open({ takeKey: keyToGiveOnce(KEY, 3600) });
    say();
    say();
    expect(post.mock.calls).toEqual([
      [{ type: KEY_MESSAGE, key: KEY, seconds: expect.any(Number) }, ORIGIN],
      [{ type: KEY_MESSAGE, key: null, seconds: 0 }, ORIGIN],
    ]);
  });

  it('gets no key in a browser that did not start the session', () => {
    const { post, say } = open({});
    say();
    expect(post.mock.calls).toEqual([[{ type: KEY_MESSAGE, key: null, seconds: 0 }, ORIGIN]]);
  });

  it.each([
    ['another window', { source: window }],
    ['another workspace', { origin: ORIGIN.replace('visitor-1', 'visitor-2') }],
    ['the lab’s sign-in address', { origin: 'https://coder.lab.hybridcloudworks.com' }],
    ['a sandboxed page', { origin: 'null' }],
    ['another message', { data: { type: 'hcw-lab', state: 'ready' } }],
    ['another state', { data: { type: PAGE_MESSAGE, state: 'opened' } }],
    ['no data', { data: null }],
  ])('is not %s, and that leaves the key where it was', (_name, event) => {
    const takeKey = vi.fn(keyToGiveOnce(KEY, 3600));
    const { post, say } = open({ takeKey });
    say(event);
    expect(post).not.toHaveBeenCalled();
    expect(takeKey).not.toHaveBeenCalled();
  });

  it('is nobody once the pane is closed, or with a server that named no page', () => {
    const closed = open({ takeKey: keyToGiveOnce(KEY, 3600) });
    closed.unmount();
    closed.say();
    expect(closed.post).not.toHaveBeenCalled();
    const older = open({ origin: null });
    older.say({ origin: 'null' });
    expect(older.post).not.toHaveBeenCalled();
    expect(isReady({ source: null, origin: ORIGIN, data: READY }, null, ORIGIN)).toBe(false);
  });
});

describe('the code', () => {
  it('keeps the key in no storage and writes it in no log', () => {
    for (const name of ['visitorDoor.js', 'SignInStep.jsx']) {
      const source = readFileSync(path.join(import.meta.dirname, name), 'utf8');
      expect(source, name).not.toMatch(
        /localStorage|sessionStorage|indexedDB|document\.cookie|console\./
      );
    }
  });

  it('says the same words as the lab host’s page', () => {
    // The page arrives with the lab host's part of ADR 0065. Until the host's route serves it there is
    // nothing to compare; from then on a page that is missing or moved fails here.
    const labHost = path.join(import.meta.dirname, '../../../../../lab-host');
    const route = readFileSync(
      path.join(labHost, 'ansible/roles/coder/templates/10-coder.caddy.j2'),
      'utf8'
    );
    if (!route.includes('coder_visitor_page_dir')) return;
    const source = readFileSync(path.join(labHost, 'coder/visitor/visitor.js'), 'utf8');
    for (const word of [PAGE_MESSAGE, KEY_MESSAGE]) expect(source).toContain(`'${word}'`);
  });
});
