/**
 * The framework board: its Address topic dropdown (#1628), the parts it saves
 * in the shape the publish check accepts, and its scores, which start empty.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FrameworkReviewBoard from './FrameworkReviewBoard';
import boardSave from '../../../../functions/src/lib/cms/__fixtures__/framework-board-save.json';
import {
  CONTRACTS,
  getMissingContractFields,
} from '../../../../functions/src/lib/cms/publish-contracts.js';

/** What the board handed to its first save. */
const sentBy = (onSave) => onSave.mock.calls.at(0).at(0);

const framework = (over = {}) => ({
  id: 'f1',
  type: 'framework',
  title: 'Landing zone readiness',
  summary: 'A framework.',
  contentStatus: 'inspected',
  ...over,
});

describe('FrameworkReviewBoard address topic (#1628)', () => {
  it('saves the chosen topic with the form', () => {
    const onSave = vi.fn();
    render(<FrameworkReviewBoard blog={framework()} onSave={onSave} onPublish={vi.fn()} />);
    const select = screen.getByLabelText('Address topic');
    expect(select).toHaveValue('');
    fireEvent.change(select, { target: { value: 'governance' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ topic: 'governance' }));
  });

  it('sends no topic when the editor did not touch it, so a save cannot clear one stored meanwhile', () => {
    const onSave = vi.fn();
    render(<FrameworkReviewBoard blog={framework()} onSave={onSave} onPublish={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(sentBy(onSave).topic).toBeUndefined();
  });

  it('is locked once the page has been published', () => {
    render(
      <FrameworkReviewBoard
        blog={framework({ contentStatus: 'published', topic: 'ai', slug: 'ai-f1' })}
        onSave={vi.fn()}
        onPublish={vi.fn()}
      />
    );
    const select = screen.getByLabelText('Address topic');
    expect(select).toHaveValue('ai');
    expect(select).toBeDisabled();
    expect(select).toHaveAccessibleDescription(/its address is fixed/);
  });
});

/** Radix tabs switch on a mouse press, which jsdom does not send for a click. */
const openTab = (name) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false });
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }));
const renderBoard = (blog) => {
  const onSave = vi.fn();
  render(<FrameworkReviewBoard blog={blog} onSave={onSave} onPublish={vi.fn()} />);
  return onSave;
};

describe('a framework written on the board publishes with no bypass (FWK-01)', () => {
  it('saves the record the server fixture holds, which passes the publish check', () => {
    const onSave = renderBoard({
      id: 'f1',
      type: 'framework',
      title: boardSave.title,
      summary: boardSave.summary,
      overviewHtml: boardSave.overviewHtml,
    });

    openTab('Pillars');
    boardSave.frameworkConcepts.forEach((part, index) => {
      fireEvent.click(screen.getByRole('button', { name: 'Add a part' }));
      type(`Part ${index + 1} name`, part.label);
      type(`Part ${index + 1} summary`, part.summary);
    });
    save();

    // What reaches the server: the save is sent as JSON, which leaves out a
    // field that is not set (the untouched address topic).
    const sent = JSON.parse(JSON.stringify(sentBy(onSave)));
    // functions/src/lib/cms/framework-board-save.test.js runs this same record
    // through the save's validation and the whole publish check.
    expect(sent).toEqual(boardSave);
    expect(Object.keys(sent).sort()).toEqual(Object.keys(boardSave).sort());
    expect(getMissingContractFields(sent, CONTRACTS.framework)).toEqual([]);
  });

  it('says what publishing still needs while a part has no summary', () => {
    renderBoard(framework({ keyPillars: ['One', 'Two', 'Three'] }));
    openTab('Pillars');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Publishing needs a summary on every part. 3 parts have none yet.'
    );
    screen.getAllByLabelText(/^Part \d+ summary$/).forEach((box, index) => {
      fireEvent.change(box, { target: { value: `Summary ${index + 1}.` } });
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('reads a record in the older shape and saves it in the agreed one, folding the two lists into one', () => {
    const onSave = renderBoard(
      framework({ keyPillars: ['One', 'Two'], frameworkConcepts: ['Two', 'Three'] })
    );
    save();
    const sent = sentBy(onSave);
    expect(sent.frameworkConcepts).toEqual([
      { label: 'Two', summary: '', details: '' },
      { label: 'Three', summary: '', details: '' },
      { label: 'One', summary: '', details: '' },
    ]);
    // The older list is cleared once its rows are in the one field.
    expect(sent.keyPillars).toBeNull();
  });

  it('keeps the other keys of a part it did not write, such as its sources', () => {
    const stored = {
      id: 'p1',
      label: 'One',
      summary: 'Text.',
      sources: ['https://example.com/a'],
    };
    const onSave = renderBoard(framework({ frameworkConcepts: [stored] }));
    save();
    const sent = sentBy(onSave);
    expect(sent.frameworkConcepts).toEqual([{ ...stored, details: '' }]);
    expect(sent).not.toHaveProperty('keyPillars');
  });

  it('drops a row that was added and left empty', () => {
    const onSave = renderBoard(framework());
    openTab('Pillars');
    fireEvent.click(screen.getByRole('button', { name: 'Add a part' }));
    save();
    expect(sentBy(onSave).frameworkConcepts).toEqual([]);
  });
});

describe('what the owner clears stays cleared, and nothing is deleted unseen (review of #2530)', () => {
  it('saves an emptied summary as empty when the part was stored under older key names', () => {
    const onSave = renderBoard(
      framework({
        frameworkConcepts: [
          {
            title: 'A',
            description: 'old a',
            implementation: 'impl a',
            sources: ['https://example.com/a'],
          },
        ],
      })
    );
    openTab('Pillars');
    expect(screen.getByLabelText('Part 1 summary')).toHaveValue('old a');
    type('Part 1 summary', '');
    save();
    // The older keys are gone, so the next read cannot bring "old a" back.
    expect(sentBy(onSave).frameworkConcepts).toEqual([
      { label: 'A', summary: '', details: 'impl a', sources: ['https://example.com/a'] },
    ]);
  });

  it('lets go of every older key name once its text is in the three boxes', () => {
    const onSave = renderBoard(
      framework({ frameworkConcepts: [{ name: 'B', description: 'desc', guidance: 'guide' }] })
    );
    save();
    expect(sentBy(onSave).frameworkConcepts).toEqual([
      { label: 'B', summary: 'desc', details: 'guide' },
    ]);
  });

  it('fills a part from the key pillar of the same name before that list is cleared', () => {
    const onSave = renderBoard(
      framework({
        frameworkConcepts: ['C1'],
        keyPillars: [{ label: 'c1', summary: 'kp text', details: 'kp detail' }],
      })
    );
    save();
    const sent = sentBy(onSave);
    expect(sent.frameworkConcepts).toEqual([
      { label: 'C1', summary: 'kp text', details: 'kp detail' },
    ]);
    // Every word of the older list is in the rows, so it can go.
    expect(sent.keyPillars).toBeNull();
  });

  const twoTexts = () =>
    framework({
      frameworkConcepts: [{ label: 'C1', summary: 'the part says this' }],
      keyPillars: [{ label: 'C1', summary: 'the key pillar says that' }],
    });

  it('does not delete the key pillars on a save that only changes the title, when they hold text the rows do not', () => {
    const onSave = renderBoard(twoTexts());
    type('Title', 'A new title');
    save();
    const sent = sentBy(onSave);
    expect(sent.title).toBe('A new title');
    expect(sent).not.toHaveProperty('keyPillars');
    expect(sent.frameworkConcepts).toEqual([
      { label: 'C1', summary: 'the part says this', details: '' },
    ]);
  });

  it('clears them once the owner has edited the parts', () => {
    const onSave = renderBoard(twoTexts());
    openTab('Pillars');
    type('Part 1 summary', 'the owner settles it');
    save();
    expect(sentBy(onSave).keyPillars).toBeNull();
  });

  it('moves the keyboard to the row that took the place of a removed part, or to Add after the last', () => {
    renderBoard(framework({ frameworkConcepts: ['One', 'Two'] }));
    openTab('Pillars');
    fireEvent.click(screen.getByRole('button', { name: 'Remove part 1' }));
    expect(screen.getByLabelText('Part 1 name')).toHaveFocus();
    expect(screen.getByLabelText('Part 1 name')).toHaveValue('Two');
    fireEvent.click(screen.getByRole('button', { name: 'Remove part 1' }));
    expect(screen.getByRole('button', { name: 'Add a part' })).toHaveFocus();
  });
});

describe('scores on the board (FWK-02)', () => {
  const stored = {
    pillar: 'security',
    score: 4,
    source: 'https://example.com/source',
    checkedOn: '2026-12-30',
  };

  it('fills in no score, and sends none when the editor did not touch them', () => {
    const onSave = renderBoard(framework());
    expect(screen.queryByLabelText(/^Score \d+ value$/)).not.toBeInTheDocument();
    save();
    expect(sentBy(onSave)).not.toHaveProperty('maturityScores');
  });

  it('leaves older scores with no source alone, and says the site does not show them', () => {
    const onSave = renderBoard(framework({ maturityScores: { Security: 3, Cost: 3 } }));
    expect(screen.getByText(/holds 2 older scores with no source/)).toBeInTheDocument();
    save();
    expect(sentBy(onSave)).not.toHaveProperty('maturityScores');
  });

  it('offers only the pillars the vendor defines for the provider', () => {
    renderBoard(framework({ cloudProvider: 'Azure' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a score' }));
    const names = [...screen.getByLabelText('Score 1 pillar').options].map((option) => option.text);
    expect(names).toContain('Reliability');
    // Azure defines no Sustainability pillar.
    expect(names).not.toContain('Sustainability');
    expect(screen.getByLabelText('Score 1 value')).toHaveValue('');
  });

  it('saves a score with its source and date, and says when a row is not shown yet', () => {
    const onSave = renderBoard(framework({ cloudProvider: 'Azure' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a score' }));
    type('Score 1 pillar', 'security');
    type('Score 1 value', '4');
    expect(screen.getByText(/Not shown on the site yet/)).toHaveTextContent(
      'It still needs a source link, the date it was checked.'
    );
    type('Score 1 source link', 'https://example.com/source');
    type('Score 1 checked on', '2026-12-30');
    expect(screen.getByText('Shown on the site with its source and date.')).toBeInTheDocument();
    save();
    expect(sentBy(onSave).maturityScores).toEqual([
      {
        pillar: 'security',
        score: 4,
        source: 'https://example.com/source',
        checkedOn: '2026-12-30',
      },
    ]);
  });

  it('keeps a score the owner entered with a source when the scores are not touched', () => {
    const stored = [
      {
        pillar: 'security',
        score: 4,
        source: 'https://example.com/source',
        checkedOn: '2026-12-30',
      },
    ];
    const onSave = renderBoard(framework({ cloudProvider: 'Azure', maturityScores: stored }));
    expect(screen.getByLabelText('Score 1 value')).toHaveValue('4');
    save();
    expect(sentBy(onSave)).not.toHaveProperty('maturityScores');
  });

  it('clears the field when the last score is removed and a row added after it is left empty', () => {
    const onSave = renderBoard(framework({ cloudProvider: 'Azure', maturityScores: [stored] }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove score 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a score' }));
    save();
    expect(sentBy(onSave).maturityScores).toBeNull();
  });

  it('keeps a row that was started and has no score yet, as the editor says it does', () => {
    const onSave = renderBoard(framework({ cloudProvider: 'Azure' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a score' }));
    type('Score 1 pillar', 'security');
    type('Score 1 source link', 'https://example.com/other');
    type('Score 1 checked on', '2026-12-30');
    expect(screen.getByText(/A row you have started is saved as it is/)).toBeInTheDocument();
    save();
    expect(sentBy(onSave).maturityScores).toEqual([
      {
        pillar: 'security',
        score: null,
        source: 'https://example.com/other',
        checkedOn: '2026-12-30',
      },
    ]);
  });

  it("names each row's boxes by its number and ties the row's note to them", () => {
    renderBoard(
      framework({
        cloudProvider: 'Azure',
        maturityScores: [stored, { ...stored, pillar: 'reliability' }],
      })
    );
    for (const name of ['pillar', 'value', 'source link', 'checked on']) {
      expect(screen.getByLabelText(`Score 1 ${name}`)).toHaveAccessibleDescription(
        'Shown on the site with its source and date.'
      );
      expect(screen.getByLabelText(`Score 2 ${name}`)).toBeInTheDocument();
    }
  });

  it('moves the keyboard to the row that took the place of a removed one, or to Add after the last', () => {
    renderBoard(
      framework({
        cloudProvider: 'Azure',
        maturityScores: [stored, { ...stored, pillar: 'reliability' }],
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove score 1' }));
    // The second row is now the first, and keeps what it held.
    expect(screen.getByLabelText('Score 1 pillar')).toHaveFocus();
    expect(screen.getByLabelText('Score 1 pillar')).toHaveValue('reliability');
    fireEvent.click(screen.getByRole('button', { name: 'Remove score 1' }));
    expect(screen.getByRole('button', { name: 'Add a score' })).toHaveFocus();
  });

  it('offers no score for a provider with no vendor pillar set on file', () => {
    renderBoard(framework({ cloudProvider: 'Docker' }));
    expect(screen.getByText(/No vendor pillar set is on file/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a score' })).not.toBeInTheDocument();
  });
});

describe('the provider, the structure and the code box choose nothing for the owner (FWK-04, FWK-07)', () => {
  it('fills in no provider, and a save sends none', () => {
    const onSave = renderBoard(framework());
    expect(screen.getByLabelText('Cloud provider')).toHaveValue('');
    expect(screen.getByLabelText('Cloud provider').options[0]).toHaveTextContent(
      'Choose a provider'
    );
    save();
    expect(sentBy(onSave)).not.toHaveProperty('cloudProvider');
  });

  it('shows the provider a record names, in the spelling the server stores', () => {
    const onSave = renderBoard(framework({ cloudProvider: 'GCP' }));
    expect(screen.getByLabelText('Cloud provider')).toHaveValue('Gcp');
    save();
    expect(sentBy(onSave).cloudProvider).toBe('Gcp');
  });

  it('offers VMware, which has a Frameworks page and was not on the old list of four', () => {
    const onSave = renderBoard(framework());
    type('Cloud provider', 'Vmware');
    save();
    expect(sentBy(onSave).cloudProvider).toBe('Vmware');
  });

  it('sends no structure until one is chosen, then the choice', () => {
    const onSave = renderBoard(framework());
    expect(screen.getByLabelText('Structure')).toHaveValue('');
    save();
    expect(sentBy(onSave)).not.toHaveProperty('structure');
    type('Structure', 'lifecycle');
    save();
    expect(onSave.mock.calls.at(-1).at(0).structure).toBe('lifecycle');
  });

  it('keeps a stored structure, and clears it with a null when the owner unsets it', () => {
    const onSave = renderBoard(framework({ structure: 'domains' }));
    expect(screen.getByLabelText('Structure')).toHaveValue('domains');
    save();
    expect(sentBy(onSave).structure).toBe('domains');
    type('Structure', '');
    save();
    expect(onSave.mock.calls.at(-1).at(0).structure).toBeNull();
  });

  it('starts the code box empty and stores no filler text', () => {
    const onSave = renderBoard(framework());
    openTab('IaC');
    expect(screen.getByLabelText('Terraform code')).toHaveValue('');
    save();
    expect(sentBy(onSave).terraformCode).toBe('');
  });

  it('reads the filler text an older save stored as no code, so the next save clears it', () => {
    const onSave = renderBoard(framework({ terraformCode: '# IaC example' }));
    openTab('IaC');
    expect(screen.getByLabelText('Terraform code')).toHaveValue('');
    save();
    expect(sentBy(onSave).terraformCode).toBe('');
  });

  it('keeps code the owner typed', () => {
    const onSave = renderBoard(framework({ terraformCode: 'resource "example" "mine" {}' }));
    save();
    expect(sentBy(onSave).terraformCode).toBe('resource "example" "mine" {}');
  });
});
