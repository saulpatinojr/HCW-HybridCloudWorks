/**
 * The study guide form's Pick button (#1984). What must hold:
 *
 *   - the list of certifications is asked for, with exam codes and study
 *     guide links, only when Pick is pressed, through the shared picker;
 *   - a pick fills the exam code, the study guide link the certification
 *     stores, the title and (when it can be told) the platform, where the
 *     owner has not typed or chosen their own;
 *   - the study guide link is never taken from the certification's verify
 *     link, and a certification that stores none leaves the box empty and
 *     says none came;
 *   - what the owner typed is never replaced by a pick, and the line under
 *     Exam code says what was filled and what was left; that line describes
 *     the Pick button, so a screen reader reads it when focus comes back;
 *   - a certification with no verify link, no study guide link or no exam
 *     code can still be picked;
 *   - every box can still be typed in, the link that will be fetched is in
 *     its box before the run starts, and a run is started with the same four
 *     fields as before;
 *   - nothing in the list can send the form.
 *
 * The rules themselves are tested in generateForm.test.js; the page's shell
 * and the run are tested in pages/admin/ListenAndLearnPage.test.jsx.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: vi.fn(),
  sendJSON: vi.fn(),
}));
vi.mock('react-router', () => ({
  Link: ({ to, children }) => <a href={to}>{children}</a>,
}));
// The panel under the form has tests of its own; here it only shows what the form hands it.
vi.mock('@/pages/admin/SourceGroundingPanel', () => ({
  default: ({ platform, examCode, certTitle }) => (
    <p data-testid="grounding">{[platform, examCode, certTitle].join('|')}</p>
  ),
}));

const { default: GenerateTab } = await import('./GenerateTab');

const CERT = {
  id: 'cert-1',
  title: 'Example Certification One',
  date: '2026-01-10',
  url: 'https://example.com/verify/one',
  technology: 'Amazon Web Services',
  examCode: 'EX-100',
  studyGuideUrl: 'https://example.com/study-guides/ex-100',
};
// No link to prove it, which the form does not need.
const NO_LINK = {
  id: 'cert-2',
  title: 'Example Certification Two',
  date: '2026-02-01',
  url: null,
  technology: 'Microsoft',
  examCode: 'EX-200',
  studyGuideUrl: 'https://example.com/study-guides/ex-200',
};
const NO_CODE = {
  id: 'cert-3',
  title: 'Example Certification Three',
  date: null,
  url: null,
  technology: 'Example Vendor',
  examCode: '',
  studyGuideUrl: '',
};
// A link that proves it, and no study guide link stored.
const NO_GUIDE = {
  id: 'cert-4',
  title: 'Example Certification Four',
  date: '2026-03-01',
  url: 'https://example.com/verify/four',
  technology: 'Microsoft',
  examCode: 'EX-400',
  studyGuideUrl: '',
};
const CERTS = [CERT, NO_LINK, NO_CODE, NO_GUIDE];

const PICK = 'Pick a certification';
const picker = () => within(screen.getByRole('dialog', { name: PICK }));
const certRow = (title) => picker().findByRole('button', { name: new RegExp(`^${title}`) });
const examCode = () => screen.getByRole('textbox', { name: 'Exam code' });
// By its label on screen, which is the same name the certification editor gives the link.
const guideLink = () => screen.getByRole('textbox', { name: 'Study guide link' });
const certTitle = () => screen.getByPlaceholderText('Azure Administrator Associate');
const platform = () => screen.getByRole('combobox', { name: 'Platform' });
const note = () => document.getElementById('generate-pick-note');

function renderTab() {
  const hub = {
    generating: false,
    progress: '',
    catalog: null,
    loadSets: vi.fn(),
    openSet: vi.fn(),
    generate: vi.fn(),
  };
  render(<GenerateTab hub={hub} />);
  return hub;
}

async function openCertifications() {
  fireEvent.click(screen.getByRole('button', { name: PICK }));
  await screen.findByRole('dialog', { name: PICK });
}

async function pick(title) {
  await openCertifications();
  fireEvent.click(await certRow(title));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: PICK })).not.toBeInTheDocument());
}

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue({ rows: CERTS, total: CERTS.length, technologies: [] });
});

describe('the study guide form’s Pick button', () => {
  it('is named for what it picks, and asks the server for nothing until it is pressed', () => {
    renderTab();
    const button = screen.getByRole('button', { name: PICK });
    expect(button).toHaveTextContent('Pick');
    expect(button).toHaveAttribute('type', 'button');
    expect(examCode()).toBeVisible();
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('names the Exam code box by the label on screen, with no second name of its own', () => {
    // The box had an aria-label because the shared text box used to name
    // itself by its example text ("AZ-104"). It no longer does (#1958), so
    // the label is the one name, and a change to its wording reaches both.
    renderTab();
    expect(examCode()).toHaveAttribute('placeholder', 'AZ-104');
    expect(examCode()).not.toHaveAttribute('aria-label');
  });

  it('asks the shared list for certifications with their exam codes and study guide links, once', async () => {
    renderTab();
    await openCertifications();
    await certRow('Example Certification One');
    expect(getJSON.mock.calls).toEqual([
      ['cms/records/certifications?limit=50&fields=examCode%2CstudyGuideUrl'],
    ]);
  });

  it('shows each certification’s exam code under its name, and says what the search looks in', async () => {
    renderTab();
    await openCertifications();
    const row = await certRow('Example Certification One');
    expect(within(row).getByText('EX-100')).toBeInTheDocument();
    // The link is not drawn on the row: the code is what tells two certifications apart.
    expect(within(row).queryByText(/study-guides/)).not.toBeInTheDocument();
    expect(
      picker().getByRole('searchbox', {
        name: 'Search titles, exam codes and guide links',
      })
    ).toBeInTheDocument();
  });

  it('fills the exam code, the study guide link, the title and the platform, and says so', async () => {
    renderTab();
    await pick('Example Certification One');
    expect(examCode()).toHaveValue('EX-100');
    expect(guideLink()).toHaveValue('https://example.com/study-guides/ex-100');
    expect(certTitle()).toHaveValue('Example Certification One');
    expect(platform()).toHaveValue('aws');
    expect(note()).toHaveTextContent(
      'Filled from the certification: exam code, study guide link, title, platform.'
    );
    expect(note()).toHaveAttribute('role', 'status');
    // The panel under the form reads the same three values.
    expect(screen.getByTestId('grounding')).toHaveTextContent(
      'aws|EX-100|Example Certification One'
    );
  });

  it('takes the study guide link from the certification’s study guide link, never from its verify link', async () => {
    renderTab();
    await pick('Example Certification One');
    expect(guideLink()).not.toHaveValue(CERT.url);
    expect(guideLink()).toHaveValue(CERT.studyGuideUrl);
  });

  it('leaves the link box empty for a certification that stores no study guide link, and says none came', async () => {
    renderTab();
    await pick('Example Certification Four');
    expect(examCode()).toHaveValue('EX-400');
    // It has a verify link; that is not a study guide, so it is not used.
    expect(guideLink()).toHaveValue('');
    expect(note()).toHaveTextContent(
      'Filled from the certification: exam code, title, platform. No study guide link came with it.'
    );
    // The box was empty before, so nothing was taken out of it.
    expect(note()).not.toHaveTextContent('The earlier link was removed.');
  });

  it('does not replace a study guide link the owner typed, and says it was left', async () => {
    renderTab();
    fireEvent.change(guideLink(), { target: { value: 'https://example.com/my-own-guide' } });
    await pick('Example Certification One');
    expect(guideLink()).toHaveValue('https://example.com/my-own-guide');
    expect(note()).toHaveTextContent(
      'Filled from the certification: exam code, title, platform. Left as you had it: study guide link.'
    );
  });

  it('does not leave the first certification’s link in the box when the next one stores none', async () => {
    renderTab();
    await pick('Example Certification One');
    await pick('Example Certification Four');
    expect(examCode()).toHaveValue('EX-400');
    expect(guideLink()).toHaveValue('');
    // The line says the link was taken out, not only that none came.
    expect(note().textContent).toBe(
      'Filled from the certification: exam code, title, platform. No study guide link came with it. The earlier link was removed.'
    );
  });

  it('calls the link box "Study guide link", the name the certification editor uses, with no second name', () => {
    renderTab();
    expect(guideLink()).toHaveAttribute('id', 'generate-guide');
    expect(guideLink()).not.toHaveAttribute('aria-label');
    expect(screen.queryByText('Study guide URL')).not.toBeInTheDocument();
  });

  it('treats the link as the owner’s once they type in its box, even the very link a pick wrote', async () => {
    renderTab();
    await pick('Example Certification One');
    // Typed over, then typed back to exactly what the pick had written.
    fireEvent.change(guideLink(), { target: { value: 'https://example.com/another-guide' } });
    fireEvent.change(guideLink(), { target: { value: CERT.studyGuideUrl } });
    await pick('Example Certification Two');
    expect(examCode()).toHaveValue('EX-200');
    expect(guideLink()).toHaveValue(CERT.studyGuideUrl);
    expect(note()).toHaveTextContent(
      'Filled from the certification: exam code, title, platform. Left as you had it: study guide link.'
    );
  });

  it('returns focus to the Pick button when the list closes', async () => {
    renderTab();
    await pick('Example Certification One');
    await waitFor(() => expect(screen.getByRole('button', { name: PICK })).toHaveFocus());
  });

  it('lets a certification with no link be picked: the form takes its code, not its link', async () => {
    renderTab();
    await openCertifications();
    const row = await certRow('Example Certification Two');
    expect(row).not.toHaveAttribute('aria-disabled');
    expect(picker().getByRole('status')).toHaveTextContent('4 available');
    fireEvent.click(row);
    await waitFor(() => expect(examCode()).toHaveValue('EX-200'));
    expect(platform()).toHaveValue('azure');
  });

  it('lets a certification with no exam code be picked: it fills the title and says no code came', async () => {
    renderTab();
    fireEvent.change(examCode(), { target: { value: 'MY-001' } });
    fireEvent.change(platform(), { target: { value: 'aws' } });
    await pick('Example Certification Three');
    expect(certTitle()).toHaveValue('Example Certification Three');
    // The owner's own code and platform stay.
    expect(examCode()).toHaveValue('MY-001');
    expect(platform()).toHaveValue('aws');
    expect(note()).toHaveTextContent(
      'Filled from the certification: title. Left as you had it: exam code. No study guide link came with it.'
    );
  });

  it('does not replace an exam code, a link and a title the owner typed, or a platform they chose', async () => {
    renderTab();
    fireEvent.change(examCode(), { target: { value: 'MY-001' } });
    fireEvent.change(guideLink(), { target: { value: 'https://example.com/my-own-guide' } });
    fireEvent.change(certTitle(), { target: { value: 'My own title' } });
    // Chosen, then chosen back to what the form opened on: it is still the owner's choice.
    fireEvent.change(platform(), { target: { value: 'aws' } });
    fireEvent.change(platform(), { target: { value: 'azure' } });
    await pick('Example Certification One');
    expect(examCode()).toHaveValue('MY-001');
    expect(guideLink()).toHaveValue('https://example.com/my-own-guide');
    expect(certTitle()).toHaveValue('My own title');
    expect(platform()).toHaveValue('azure');
    expect(note()).toHaveTextContent(
      'Nothing was filled from the certification. Left as you had it: exam code, study guide link, title, platform.'
    );
  });

  it('replaces what a first pick wrote when a second certification is picked', async () => {
    renderTab();
    await pick('Example Certification One');
    await pick('Example Certification Two');
    expect(examCode()).toHaveValue('EX-200');
    expect(guideLink()).toHaveValue('https://example.com/study-guides/ex-200');
    expect(certTitle()).toHaveValue('Example Certification Two');
    expect(platform()).toHaveValue('azure');
  });

  it('keeps a box the owner changed after a first pick when a second is picked', async () => {
    renderTab();
    await pick('Example Certification One');
    fireEvent.change(examCode(), { target: { value: 'EX-100-B' } });
    await pick('Example Certification Two');
    expect(examCode()).toHaveValue('EX-100-B');
    expect(certTitle()).toHaveValue('Example Certification Two');
    expect(note()).toHaveTextContent(
      'Filled from the certification: study guide link, title, platform. Left as you had it: exam code.'
    );
  });

  it('describes the Pick button by the line that says what was filled', async () => {
    renderTab();
    const button = screen.getByRole('button', { name: PICK });
    // Before any pick the line is there, empty, and the button points at it.
    expect(note()).toBeEmptyDOMElement();
    expect(button).toHaveAttribute('aria-describedby', note().id);
    await pick('Example Certification One');
    expect(button).toHaveAccessibleDescription(
      'Filled from the certification: exam code, study guide link, title, platform.'
    );
    expect(button).toHaveAccessibleName(PICK);
  });

  it('starts a run with the same four fields as before, each still typed by hand after a pick', async () => {
    const hub = renderTab();
    await pick('Example Certification One');
    fireEvent.change(examCode(), { target: { value: 'EX-101' } });
    fireEvent.change(guideLink(), { target: { value: 'https://example.com/a-study-guide' } });
    fireEvent.submit(examCode().closest('form'));
    expect(hub.generate).toHaveBeenCalledTimes(1);
    expect(hub.generate).toHaveBeenCalledWith({
      platform: 'aws',
      examCode: 'EX-101',
      studyGuideUrl: 'https://example.com/a-study-guide',
      certTitle: 'Example Certification One',
    });
    expect(Object.keys(hub.generate.mock.calls[0][0])).toHaveLength(4);
  });

  it('starts a run on the picked link with exactly the four fields, the link being the one shown in its box', async () => {
    const hub = renderTab();
    await pick('Example Certification One');
    // What will be fetched is on screen before the run starts.
    const shown = guideLink().value;
    expect(shown).toBe('https://example.com/study-guides/ex-100');
    fireEvent.submit(examCode().closest('form'));
    expect(hub.generate).toHaveBeenCalledTimes(1);
    const [[sent]] = hub.generate.mock.calls;
    expect(Object.keys(sent).sort()).toEqual([
      'certTitle',
      'examCode',
      'platform',
      'studyGuideUrl',
    ]);
    expect(sent).toEqual({
      platform: 'aws',
      examCode: 'EX-100',
      studyGuideUrl: shown,
      certTitle: 'Example Certification One',
    });
  });

  it('does not start a run when Enter is pressed in the list’s search box, or when a row is pressed', async () => {
    const hub = renderTab();
    fireEvent.change(examCode(), { target: { value: 'EX-100' } });
    fireEvent.change(guideLink(), { target: { value: 'https://example.com/a-study-guide' } });
    await openCertifications();
    const search = picker().getByRole('searchbox');
    // The list is drawn outside the form, so its search box belongs to none.
    expect(search.form).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    search.form?.requestSubmit();
    fireEvent.click(await certRow('Example Certification One'));
    expect(hub.generate).not.toHaveBeenCalled();
  });

  it('says the list could not be read, and the form can still be typed and sent', async () => {
    getJSON.mockRejectedValue(new Error('the service is busy'));
    const hub = renderTab();
    await openCertifications();
    expect(await picker().findByRole('alert')).toHaveTextContent(
      'Could not read the list: could not reach the server.'
    );
    fireEvent.click(picker().getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.change(examCode(), { target: { value: 'EX-100' } });
    fireEvent.submit(examCode().closest('form'));
    expect(hub.generate).toHaveBeenCalledWith(expect.objectContaining({ examCode: 'EX-100' }));
  });

  it('reads what a run does out with the Generate button', () => {
    renderTab();
    expect(screen.getByRole('button', { name: 'Generate' })).toHaveAccessibleDescription(
      /A run takes several minutes and saves each lesson as it finishes/
    );
  });
});
