/**
 * The signed link to one recording: it opens exactly the file it was made
 * for, until its time is up, and a token made for anything else (another
 * file, another interview, a staging preview) never does.
 */
import { describe, it, expect } from 'vitest';
import { buildPreviewToken, signPreviewToken, verifyPreviewToken } from '../public-preview.js';
import { AUDIO_LINK_TTL_MS, CLOCK_DIFFERENCE_MS, audioLinkFor, blobPathOf, publicApiOrigin, signAudioToken, verifyAudioToken } from './audio-link.js';

const secret = 'signing-secret';
const now = Date.parse('2026-12-26T10:00:00Z');
const linkId = '00000000-0000-0000-0000-000000000001';
const blobPath = 'audio/int-1/upload-1.mp3';
const args = { interviewId: 'int-1', blobPath, linkId, expMs: now + 1000 };
const verify = (token, over = {}) => verifyAudioToken(secret, { interviewId: 'int-1', blobPath, token, nowMs: now, ...over });

describe('audioLinkFor', () => {
  it('is an https address for that one file, and its token opens it for six hours', () => {
    const link = new URL(audioLinkFor({ secret, origin: 'https://api.example.test', interviewId: 'int-1', blobPath, linkId, nowMs: now }));
    expect(`${link.origin}${link.pathname}`).toBe('https://api.example.test/api/public/interview-audio/int-1/upload-1.mp3');
    const token = link.searchParams.get('t');
    expect(verify(token)).toBe(linkId);
    expect(verify(token, { nowMs: now + AUDIO_LINK_TTL_MS - 1 })).toBe(linkId);
    expect(verify(token, { nowMs: now + AUDIO_LINK_TTL_MS })).toBeNull();
  });

  it('makes no link without a secret, an address, a real link id, or a path of this interview', () => {
    const good = { secret, origin: 'https://api.example.test', interviewId: 'int-1', blobPath, linkId, nowMs: now };
    for (const bad of [{ secret: '' }, { origin: '' }, { linkId: 'x' }, { linkId: undefined }, { blobPath: 'audio/int-2/upload-1.mp3' }, { blobPath: 'transcripts/int-1/v1.json' }, { blobPath: undefined }]) {
      expect(audioLinkFor({ ...good, ...bad }), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('verifyAudioToken', () => {
  const token = signAudioToken(secret, args);

  it('refuses a token that was altered anywhere', () => {
    expect(verify(token)).toBe(linkId);
    const [exp, id, mac] = token.split('.');
    const flipped = `${mac.slice(0, -1)}${mac.endsWith('0') ? '1' : '0'}`;
    for (const altered of [
      `${Number(exp) + 1000}.${id}.${mac}`,
      `${exp}.00000000-0000-0000-0000-000000000002.${mac}`,
      `${exp}.${id}.${flipped}`,
      `${exp}.${id}`,
      `${token}0`,
      '',
      null,
      undefined,
    ]) {
      expect(verify(altered), String(altered)).toBeNull();
    }
  });

  it('refuses it for another file, another interview, another secret, and no secret', () => {
    expect(verify(token, { blobPath: 'audio/int-1/upload-2.mp3' })).toBeNull();
    expect(verify(token, { interviewId: 'int-2' })).toBeNull();
    expect(verifyAudioToken('other', { interviewId: 'int-1', blobPath, token, nowMs: now })).toBeNull();
    expect(verifyAudioToken('', { interviewId: 'int-1', blobPath, token, nowMs: now })).toBeNull();
  });

  it('refuses an expired one, and one signed to last longer than a link may, give or take five minutes between two clocks', () => {
    expect(verify(signAudioToken(secret, { ...args, expMs: now }))).toBeNull();
    expect(verify(signAudioToken(secret, { ...args, expMs: now + AUDIO_LINK_TTL_MS + CLOCK_DIFFERENCE_MS }))).toBe(linkId);
    expect(verify(signAudioToken(secret, { ...args, expMs: now + AUDIO_LINK_TTL_MS + CLOCK_DIFFERENCE_MS + 1 }))).toBeNull();
  });

  it('and a staging preview’s token cannot stand in for each other, though one secret signs both', () => {
    expect(verify(buildPreviewToken(secret, 'int-1', { now: () => now }))).toBeNull();
    const [previewExp, previewMac] = signPreviewToken(secret, JSON.stringify(['int-1', blobPath, linkId]), args.expMs).split('.');
    expect(verify(`${previewExp}.${linkId}.${previewMac}`)).toBeNull();
    expect(verifyPreviewToken(secret, 'int-1', token, now)).toBe(false);
  });
});

describe('blobPathOf', () => {
  it('names a recording and nothing else in the container', () => {
    expect(blobPathOf('int-1', 'upload-1.m4a')).toBe('audio/int-1/upload-1.m4a');
    for (const file of ['v1.json', '../../transcripts/int-1/v1.json', 'a/b.mp3', 'a%2Fb.mp3', '..mp3', '.mp3', 'a.mp3.exe', '', undefined]) {
      expect(blobPathOf('int-1', file), String(file)).toBeNull();
    }
    expect(blobPathOf('../int-1', 'a.mp3')).toBeNull();
    expect(blobPathOf(undefined, 'a.mp3')).toBeNull();
  });
});

describe('publicApiOrigin', () => {
  it('takes an https origin and nothing else', () => {
    expect(publicApiOrigin({ PUBLIC_API_ORIGIN: ' https://api.example.test/ ' })).toBe('https://api.example.test');
    for (const value of ['http://api.example.test', 'https://api.example.test/path', '', undefined]) {
      expect(publicApiOrigin({ PUBLIC_API_ORIGIN: value })).toBe('');
    }
    expect(publicApiOrigin(undefined)).toBe('');
  });
});
