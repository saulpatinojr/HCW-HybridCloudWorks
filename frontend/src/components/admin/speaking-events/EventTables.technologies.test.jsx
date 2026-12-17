/**
 * A talk's technologies in the Speaking Page's tables and on Future Events
 * (#1967): chips under the talk's name, in the words the form's tick boxes
 * use ('AWS', not the stored 'Aws'), and nothing at all for a talk that
 * names none.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import TechnologyChips from '@/components/admin/shared/TechnologyChips';
import TechnologiesField from '@/components/admin/shared/TechnologiesField';
import { LinksCell, ManualEntriesTable, SessionizeEventsTable } from './EventTables';
import { ManualRow } from './ManualRows';
import { manualRow } from './manualOpportunities';

const editor = {
  editingEvent: null,
  deleting: null,
  openEnrich: vi.fn(),
  openEditManual: vi.fn(),
  requestRemove: vi.fn(),
};

/** The chips drawn under one row's name, as the words a reader sees. */
const chipsIn = (scope) => {
  const list = within(scope).queryByRole('list', { name: 'Technologies' });
  return list
    ? within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    : [];
};

const manualTalk = (name, technologies) => ({
  _docId: name.toLowerCase().replace(/\s+/g, '-'),
  eventName: name,
  date: '2099-03-01',
  status: 'idea',
  ...(technologies === undefined ? {} : { technologies }),
});

describe('TechnologyChips', () => {
  it('draws nothing for a talk that names no technologies', () => {
    const { container } = render(
      <>
        <TechnologyChips values={[]} />
        <TechnologyChips values={undefined} />
        <TechnologyChips values="Azure" />
      </>
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('draws one chip for one technology', () => {
    render(<TechnologyChips values={['Azure']} />);
    expect(chipsIn(document.body)).toEqual(['Azure']);
  });

  it('draws several in the form’s order, each once, leaving out a name not on the list', () => {
    render(<TechnologyChips values={['Terraform', 'Aws', 'Azure', 'Aws', 'Not a technology']} />);
    expect(chipsIn(document.body)).toEqual(['Azure', 'AWS', 'Terraform']);
  });

  it('uses the same words as the form’s tick boxes', () => {
    const stored = ['Aws', 'Gcp', 'Github', 'Finops', 'Vmware'];
    const { unmount } = render(<TechnologiesField value={stored} onChange={() => {}} />);
    const ticked = screen
      .getAllByRole('checkbox')
      .filter((box) => box.checked)
      .map((box) => box.closest('label').textContent);
    unmount();
    render(<TechnologyChips values={stored} />);
    expect(chipsIn(document.body)).toEqual(ticked);
    expect(ticked).toEqual(['AWS', 'GCP', 'GitHub', 'FinOps', 'VMware']);
  });
});

describe('the Speaking tables', () => {
  it('shows each manual entry’s technologies under its name: none, one and several', () => {
    render(
      <ManualEntriesTable
        editor={editor}
        rows={[
          manualTalk('No Tech Talk'),
          manualTalk('Empty Tech Talk', []),
          manualTalk('One Tech Talk', ['Aws']),
          manualTalk('Several Tech Talk', ['Docker', 'Azure', 'Github']),
        ]}
      />
    );
    const rowOf = (name) => screen.getByText(name).closest('tr');
    expect(chipsIn(rowOf('No Tech Talk'))).toEqual([]);
    expect(chipsIn(rowOf('Empty Tech Talk'))).toEqual([]);
    expect(chipsIn(rowOf('One Tech Talk'))).toEqual(['AWS']);
    expect(chipsIn(rowOf('Several Tech Talk'))).toEqual(['Azure', 'GitHub', 'Docker']);
    // In the name's cell, not a column of their own.
    const nameCell = screen.getByText('Several Tech Talk').closest('td');
    expect(chipsIn(nameCell)).toEqual(['Azure', 'GitHub', 'Docker']);
    expect(screen.queryByRole('columnheader', { name: /technolog/i })).toBeNull();
  });

  it('shows a Sessionize talk’s stored technologies under its name, and none without a stored record', () => {
    render(
      <SessionizeEventsTable
        editor={editor}
        rows={[
          { id: 101, name: 'Directory Only Talk', date: '2099-03-01' },
          {
            id: 102,
            name: 'Enriched Talk',
            date: '2099-03-02',
            _storedDoc: { _docId: 's-102', technologies: ['Gcp', 'Terraform'] },
          },
        ]}
      />
    );
    expect(chipsIn(screen.getByText('Directory Only Talk').closest('td'))).toEqual([]);
    expect(chipsIn(screen.getByText('Enriched Talk').closest('td'))).toEqual(['GCP', 'Terraform']);
  });
});

describe('the owner’s own rows on Future Events', () => {
  const draw = (entry) =>
    render(
      <MemoryRouter>
        <ul>
          <ManualRow event={manualRow(entry)} overlap={null} today="2099-01-01" />
        </ul>
      </MemoryRouter>
    );

  it('shows none, one and several technologies under the title', () => {
    draw(manualTalk('Idea Without Tech'));
    draw(manualTalk('Idea With One', ['Vmware']));
    draw(manualTalk('Idea With Several', ['Ansible', 'Aws']));
    const rowOf = (name) => screen.getByText(name).closest('li[data-event]');
    expect(chipsIn(rowOf('Idea Without Tech'))).toEqual([]);
    expect(chipsIn(rowOf('Idea With One'))).toEqual(['VMware']);
    expect(chipsIn(rowOf('Idea With Several'))).toEqual(['AWS', 'Ansible']);
  });
});

describe('the links a stored talk shows in the tables', () => {
  const hidden = {
    title: 'Proposed Session',
    status: 'proposed',
    slidesUrl: 'https://example.com/hidden-slides',
    videoUrl: 'https://example.com/hidden-video',
  };
  const shown = {
    title: 'Accepted Session',
    status: 'accepted',
    slidesUrl: 'https://example.com/slides',
    videoUrl: 'https://example.com/video',
  };

  it('come from the first session a visitor may see, never from a session its own status hides', () => {
    render(<LinksCell fd={{ sessions: [hidden, shown] }} />);
    expect(screen.getByRole('link', { name: /Slides/ })).toHaveAttribute(
      'href',
      'https://example.com/slides'
    );
    expect(screen.getByRole('link', { name: /Recording/ })).toHaveAttribute(
      'href',
      'https://example.com/video'
    );
  });

  it('are none when the only session is hidden', () => {
    render(<LinksCell fd={{ sessions: [hidden] }} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it("pass over the talk's own slides link when a session is held back", () => {
    const own = 'https://example.com/own-slides';
    const { unmount } = render(<LinksCell fd={{ presentationUrl: own, sessions: [hidden] }} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    unmount();
    render(<LinksCell fd={{ presentationUrl: own, sessions: [shown] }} />);
    expect(screen.getByRole('link', { name: /Slides/ })).toHaveAttribute('href', own);
  });
});
