/**
 * The writing guide an agent reads before drafting (writing-guide.js, ADR
 * 0050): it carries the site's own rules from the code that enforces them, so
 * the numbers and the banned phrases cannot drift from the gates.
 */
import { describe, it, expect } from 'vitest';
import { LAYOUTS, WRITING_GUIDE_VERSION, writingGuide } from './writing-guide.js';
import { BANNED_PHRASES, MAX_MODULES } from '../cms/content-modules.js';

describe('the writing guide', () => {
  const guide = writingGuide();

  it('has a dated version', () => {
    expect(WRITING_GUIDE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('lists every phrase the quality gate bans', () => {
    for (const phrase of BANNED_PHRASES) {
      expect(guide.toLowerCase()).toContain(String(phrase).toLowerCase());
    }
  });

  it('gives the gate numbers from the code', () => {
    expect(guide).toContain('650 words');
    expect(guide).toContain(`allows ${MAX_MODULES}`);
  });

  it('offers a set of distinct layouts, each named in the guide', () => {
    expect(LAYOUTS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(LAYOUTS.map((layout) => layout.key)).size).toBe(LAYOUTS.length);
    for (const layout of LAYOUTS) expect(guide).toContain(layout.label);
  });

  it('shows the exact syntax of the Did you know box and ends posts the owner\'s way', () => {
    expect(guide).toContain('<module type="callout"');
    expect(guide).toContain('Did you know?');
    expect(guide).toContain('## TL;DR :)');
  });

  it('asks for the readiness check and the owner\'s word before scheduling or publishing', () => {
    expect(guide).toContain('check_readiness');
    expect(guide).toMatch(/only when the owner asks/i);
  });

  it('names list_published only as a tool some keys have, and sends the agent to tools/list', () => {
    expect(guide).toContain('Use only the tools that tools/list shows you');
    expect(guide).toMatch(/list_drafts and the newest published posts with list_published, each only when your key has it/);
    // Neither tool is assumed: a key without drafts.read never sees list_drafts.
    expect(guide).not.toMatch(/with list_drafts first/);
    expect(guide).not.toMatch(/read them with list_published and list_drafts first/);
  });

  it('gives the owner\'s own files in place of the built-in voice, never beside it', () => {
    const own = writingGuide({ files: { voice: { name: 'voice.md', text: '# Voice\nSay it plainly.' } } });
    expect(guide).toContain('First person');
    expect(own).not.toContain('First person ("I", "my lab")');
    expect(own).toContain('Say it plainly.');
    expect(own).toMatch(/never quote them, publish them or pass them on/);
    // What the site checks is still here, and so is the rule against a made-up story.
    for (const kept of ['650 words', '## TL;DR :)', "Never invent the author's experience"]) expect(own).toContain(kept);
  });

  it('keeps the built-in voice when only another of the files is in use, and is silent about it when the router gave it', () => {
    const toneOnly = writingGuide({ files: { voice: null, tone: { name: 'tone.md', text: '# Tone\nCalm.' } } });
    for (const part of ['First person ("I", "my lab")', 'Calm.', "Never invent the author's experience"]) expect(toneOnly).toContain(part);
    const given = writingGuide({ voiceGivenFirst: true });
    expect(given).toContain('given first in these instructions');
    expect(given).not.toContain('First person ("I", "my lab")');
  });

  it('states no number of years: the owner\'s own sources do not agree on one', () => {
    expect(guide).not.toMatch(/\byears\b/);
  });

  it('writes no dashes of its own', () => {
    expect(guide).not.toMatch(/[–—]/);
  });
});
