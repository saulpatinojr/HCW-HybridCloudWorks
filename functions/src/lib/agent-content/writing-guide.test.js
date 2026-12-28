/**
 * The writing guide an agent reads before drafting (writing-guide.js, ADR
 * 0050): it carries the site's own rules from the code that enforces them, so
 * the numbers and the banned phrases cannot drift from the gates.
 */
import { describe, it, expect } from 'vitest';
import { LAYOUTS, WRITING_GUIDE_VERSION, writingGuide } from './writing-guide.js';
import { BANNED_PHRASES, MAX_MODULES } from '../cms/content-modules.js';
import { OBJECT_NAMES } from '../cover-style/kit/objects.js';
import { STYLES } from '../cover-style/kit/values.js';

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

  it('names the two picture styles and every object of the library, from the kit itself', () => {
    for (const name of [...Object.values(STYLES), ...OBJECT_NAMES]) expect(guide).toContain(name);
  });

  it('writes no dashes of its own', () => {
    expect(guide).not.toMatch(/[–—]/);
  });
});
