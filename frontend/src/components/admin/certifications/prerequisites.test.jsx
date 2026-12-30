/**
 * The certification editor's Prerequisites section and the Public ticks on
 * its evidence: what the form keeps, what a save sends, and what the section
 * lets the owner pick. Every certification here is made up.
 */
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Prerequisites, { prerequisiteChoices, prerequisiteIds } from './Prerequisites';
import {
  docRows,
  evidenceFilesChange,
  notViewableReason,
  prerequisitesChange,
  prerequisitesRefused,
  publicTicksDropped,
  publishRoleRefused,
  withoutPublicTicks,
  withPublic,
} from './evidenceDocsModel';

const CERTS = [
  { _docId: 'a', name: 'Example Architect Expert', issuer: 'Example Issuer', code: 'EX-300' },
  {
    _docId: 'b',
    name: 'Example Administrator Associate',
    issuer: 'Example Issuer',
    code: 'EX-100',
  },
  {
    _docId: 'c',
    name: 'Example Fundamentals',
    issuer: 'Other Issuer',
    code: 'EX-900',
    display: false,
  },
];

function Section({ start = [], ownId = 'a' }) {
  const [ids, setIds] = useState(start);
  return (
    <MemoryRouter>
      <Prerequisites ids={ids} onChange={setIds} allCerts={CERTS} ownId={ownId} />
      <output data-testid="ids">{ids.join(',')}</output>
    </MemoryRouter>
  );
}
const ids = () => screen.getByTestId('ids').textContent;
const search = (text) =>
  fireEvent.change(screen.getByLabelText('Add a prerequisite'), { target: { value: text } });

afterEach(cleanup);

describe('the form', () => {
  it('keeps prerequisite ids as text, each once', () => {
    expect(prerequisiteIds(['b', 'b', '', 3, 'c'])).toEqual(['b', 'c']);
    expect(prerequisiteIds(undefined)).toEqual([]);
  });

  it('sends prerequisites only when they changed', () => {
    expect(prerequisitesChange({ prerequisites: ['b'] }, { prerequisites: ['b'] })).toEqual({});
    expect(prerequisitesChange({ prerequisites: [] }, {})).toEqual({});
    expect(prerequisitesChange({ prerequisites: ['b', 'c'] }, { prerequisites: ['b'] })).toEqual({
      prerequisites: ['b', 'c'],
    });
    expect(prerequisitesChange({ prerequisites: [] }, { prerequisites: ['b'] })).toEqual({
      prerequisites: [],
    });
  });

  it('knows the two refusals it explains in words', () => {
    expect(prerequisitesRefused(new Error('Unknown field(s): prerequisites'))).toBe(true);
    expect(prerequisitesRefused(new Error('Unknown field(s): other'))).toBe(false);
    const ticked = {
      evidenceFiles: [{ name: 'x', vault: { documentId: 'd', attachmentId: '0_a' }, public: true }],
    };
    expect(publishRoleRefused({ status: 403 }, ticked)).toBe(true);
    expect(publishRoleRefused({ status: 400 }, ticked)).toBe(false);
    // A 403 on a save with no document ticked is some other refusal.
    expect(publishRoleRefused({ status: 403 }, { evidenceFiles: [] })).toBe(false);
  });

  it('notices when the server kept fewer Public ticks than the save sent', () => {
    const link = { label: 'Page', url: 'https://example.com/p' };
    const sent = { name: 'x', evidence: [{ ...link, public: true }] };
    expect(publicTicksDropped(sent, { evidence: [link] })).toBe(true);
    expect(publicTicksDropped(sent, { evidence: [{ ...link, public: true }] })).toBe(false);
    // No certification in the answer: nothing to compare, nothing claimed.
    expect(publicTicksDropped(sent, undefined)).toBe(false);
    // A list the save did not send is not compared.
    expect(publicTicksDropped({ name: 'x' }, { evidence: [] })).toBe(false);
    expect(withoutPublicTicks(sent)).toEqual({ name: 'x', evidence: [link] });
  });
});

describe('the choices', () => {
  it('never offers the certification itself or one already listed', () => {
    const offered = prerequisiteChoices(CERTS, { ownId: 'a', held: ['b'], search: 'example' });
    expect(offered.map((cert) => cert._docId)).toEqual(['c']);
  });

  it('searches the name, the code and the issuer', () => {
    const find = (text) =>
      prerequisiteChoices(CERTS, { ownId: 'a', held: [], search: text }).map((c) => c._docId);
    expect(find('administrator')).toEqual(['b']);
    expect(find('ex-900')).toEqual(['c']);
    expect(find('other issuer')).toEqual(['c']);
    expect(find('nothing like this')).toEqual([]);
  });
});

describe('the section', () => {
  it('adds a certification found by search, and removes it again', () => {
    render(<Section />);
    expect(screen.getByText('None yet.')).toBeTruthy();
    search('admin');
    fireEvent.click(screen.getByRole('button', { name: /Example Administrator Associate/ }));
    expect(ids()).toBe('b');
    const row = within(screen.getByRole('list', { name: 'Prerequisites' })).getByRole('listitem');
    expect(within(row).getByRole('link').getAttribute('href')).toBe(
      '/admin/certifications?certification=b'
    );
    // Listed once: it is not offered again.
    search('admin');
    expect(screen.getByText('No other certification matches.')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove prerequisite Example Administrator Associate' })
    );
    expect(ids()).toBe('');
  });

  it('does not offer the certification being edited', () => {
    render(<Section ownId="b" />);
    search('administrator');
    expect(screen.getByText('No other certification matches.')).toBeTruthy();
  });

  it('says when a listed certification was deleted, and when one is hidden from visitors', () => {
    render(<Section start={['gone', 'c']} />);
    expect(screen.getByText('It was deleted. Remove this row.')).toBeTruthy();
    expect(screen.getByText(/hidden from the public page/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Remove prerequisite A certification that is no longer here',
      })
    );
    expect(ids()).toBe('c');
  });
});

describe('the Public tick on evidence documents', () => {
  const file = (attachmentId, extra = {}) => ({
    name: 'Example file',
    vault: { documentId: 'doc-1', attachmentId },
    ...extra,
  });

  it('is kept only when it is exactly true', () => {
    expect(docRows([file('0_a', { public: true }), file('1_b', { public: 'yes' })])).toEqual([
      file('0_a', { public: true }),
      file('1_b'),
    ]);
  });

  it('is set and taken off one row at a time', () => {
    const rows = [file('0_a'), file('1_b')];
    const ticked = withPublic(rows, 'doc-1/0_a', true);
    expect(ticked).toEqual([file('0_a', { public: true }), file('1_b')]);
    expect(withPublic(ticked, 'doc-1/0_a', false)).toEqual(rows);
  });

  it('counts as a change, so a save sends the list', () => {
    const stored = { evidenceFiles: [file('0_a')] };
    expect(evidenceFilesChange({ evidenceFiles: [file('0_a')] }, stored)).toEqual({});
    expect(evidenceFilesChange({ evidenceFiles: [file('0_a', { public: true })] }, stored)).toEqual(
      { evidenceFiles: [file('0_a', { public: true })] }
    );
  });

  it('cannot be set on a file a browser cannot show, or on a text document', () => {
    expect(notViewableReason(file('0_a'), 'pdf')).toBe('');
    expect(notViewableReason(file('0_a'), 'png')).toBe('');
    expect(notViewableReason(file('0_a'), 'docx')).toMatch(/Save it as a PDF/);
    expect(notViewableReason({ name: 'Notes', vault: { documentId: 'doc-1' } }, 'md')).toMatch(
      /text document/
    );
  });
});
