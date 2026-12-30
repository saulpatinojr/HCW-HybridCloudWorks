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

describe('scores on the board (FWK-02)', () => {
  it('fills in no score, and sends none when the editor did not touch them', () => {
    const onSave = renderBoard(framework());
    expect(screen.queryByLabelText('Score')).not.toBeInTheDocument();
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
    const names = [...screen.getByLabelText('Pillar').options].map((option) => option.text);
    expect(names).toContain('Reliability');
    // Azure defines no Sustainability pillar.
    expect(names).not.toContain('Sustainability');
    expect(screen.getByLabelText('Score')).toHaveValue('');
  });

  it('saves a score with its source and date, and says when a row is not shown yet', () => {
    const onSave = renderBoard(framework({ cloudProvider: 'Azure' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a score' }));
    type('Pillar', 'security');
    type('Score', '4');
    expect(screen.getByText(/Not shown on the site yet/)).toHaveTextContent(
      'It still needs a source link, the date it was checked.'
    );
    type('Source link', 'https://example.com/source');
    type('Checked on', '2026-12-30');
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
    expect(screen.getByLabelText('Score')).toHaveValue('4');
    save();
    expect(sentBy(onSave)).not.toHaveProperty('maturityScores');
  });

  it('clears the field when the last score is removed, and stores no row that has no score', () => {
    const stored = [
      {
        pillar: 'security',
        score: 4,
        source: 'https://example.com/source',
        checkedOn: '2026-12-30',
      },
    ];
    const onSave = renderBoard(framework({ cloudProvider: 'Azure', maturityScores: stored }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove score 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a score' }));
    type('Source link', 'https://example.com/other');
    save();
    expect(sentBy(onSave).maturityScores).toBeNull();
  });

  it('offers no score for a provider with no vendor pillar set on file', () => {
    renderBoard(framework({ cloudProvider: 'Docker' }));
    expect(screen.getByText(/No vendor pillar set is on file/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a score' })).not.toBeInTheDocument();
  });
});
