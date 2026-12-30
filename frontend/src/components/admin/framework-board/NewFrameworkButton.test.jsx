/**
 * "New framework" on the admin Frameworks page: it creates one draft through
 * the create route with a title and a provider the owner chose, opens it on
 * the board, never creates twice, and stays usable when the create fails.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import newFramework from '../../../../../functions/src/lib/cms/__fixtures__/framework-new-create.json';
import NewFrameworkButton from './NewFrameworkButton';
import { FRAMEWORK_PROVIDER_OPTIONS } from './frameworkChoices';
import { canCreateFramework, frameworkBoardPath, newFrameworkPayload } from './newFramework';

const mockPost = vi.fn();
vi.mock('@/lib/api', () => ({ postJSON: (...args) => mockPost(...args) }));
const mockNavigate = vi.fn();
vi.mock('react-router', async (original) => ({
  ...(await original()),
  useNavigate: () => mockNavigate,
}));

const openBox = () => {
  render(
    <MemoryRouter>
      <NewFrameworkButton />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByRole('button', { name: 'New framework' }));
};
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = ({ title = newFramework.title, provider = 'Azure', structure } = {}) => {
  type('Title', title);
  type('Cloud provider', provider);
  if (structure) type('Structure', structure);
};
const createButton = () => screen.getByRole('button', { name: 'Create framework' });
const press = () => fireEvent.click(createButton());

/** A create whose answer the test gives when it chooses to. */
function pendingCreate() {
  let settle;
  mockPost.mockReturnValue(new Promise((resolve, reject) => (settle = { resolve, reject })));
  return settle;
}

beforeEach(() => {
  mockPost.mockReset();
  mockNavigate.mockReset();
});

describe('what the box asks for', () => {
  it('chooses no provider: the box starts on "Choose a provider" and cannot be sent', () => {
    openBox();
    expect(screen.getByLabelText('Cloud provider')).toHaveValue('');
    expect(screen.getByLabelText('Cloud provider')).toBeRequired();
    expect(screen.getByLabelText('Structure')).toHaveValue('');
    type('Title', 'Example Readiness Framework');
    expect(createButton()).toBeDisabled();
    press();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('offers the providers that have a Frameworks page, from the one provider list', () => {
    openBox();
    const offered = [...screen.getByLabelText('Cloud provider').options].map((o) => o.value);
    expect(offered).toEqual(['', ...FRAMEWORK_PROVIDER_OPTIONS.map((option) => option.value)]);
  });

  it('needs a title that is more than spaces', () => {
    expect(canCreateFramework({ title: '   ', provider: 'Azure' })).toBe(false);
    expect(canCreateFramework({ title: 'A', provider: '' })).toBe(false);
    expect(canCreateFramework({ title: 'A', provider: 'Azure' })).toBe(true);
  });
});

describe('creating a framework', () => {
  it('sends the record the server fixture holds, once, and opens it on the board', async () => {
    mockPost.mockResolvedValue({ success: true, contentId: 'new-id' });
    openBox();
    fill({ structure: 'lifecycle' });
    press();

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockNavigate).toHaveBeenCalledWith(frameworkBoardPath('new-id'));
    expect(frameworkBoardPath('new-id')).toBe('/admin/review-queue/new-id?source=content');
    expect(mockPost).toHaveBeenCalledTimes(1);
    // functions/src/lib/cms/framework-new.test.js runs this same record
    // through the server's create.
    expect(mockPost).toHaveBeenCalledWith('createContentItem', { data: newFramework });
  });

  it('sends no structure when none was chosen, and trims the title', () => {
    const { structure: _structure, ...withoutStructure } = newFramework;
    expect(
      newFrameworkPayload({ title: `  ${newFramework.title} `, provider: 'Azure', structure: '' })
    ).toEqual(withoutStructure);
  });

  it('does not create a second record on a second press while the first is out', async () => {
    const settle = pendingCreate();
    openBox();
    fill();
    press();
    expect(createButton()).toBeDisabled();
    press();
    fireEvent.submit(createButton().closest('form'));
    expect(mockPost).toHaveBeenCalledTimes(1);

    settle.resolve({ success: true, contentId: 'new-id' });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    // Still held while the board opens.
    expect(createButton()).toBeDisabled();
    press();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('offers the first record when the server already holds one with this title', async () => {
    mockPost.mockRejectedValue(
      Object.assign(new Error('Duplicate content detected'), {
        status: 409,
        existingId: 'first-id',
      })
    );
    openBox();
    fill();
    press();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A piece with this title already exists.'
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open it' }));
    expect(mockNavigate).toHaveBeenCalledWith(frameworkBoardPath('first-id'));
  });

  it('says why a create failed, keeps what was typed, and can be tried again', async () => {
    mockPost.mockRejectedValueOnce(
      Object.assign(new Error('The store did not answer.'), { status: 503 })
    );
    openBox();
    fill();
    press();

    expect(await screen.findByRole('alert')).toHaveTextContent('The store did not answer.');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Title')).toHaveValue(newFramework.title);
    expect(screen.getByLabelText('Cloud provider')).toHaveValue('Azure');
    expect(createButton()).toBeEnabled();

    mockPost.mockResolvedValue({ success: true, contentId: 'new-id' });
    press();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(frameworkBoardPath('new-id')));
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('does not show the last try’s outcome again when the box is opened afresh', async () => {
    mockPost.mockRejectedValue(
      Object.assign(new Error('Duplicate content detected'), {
        status: 409,
        existingId: 'first-id',
      })
    );
    openBox();
    fill();
    press();
    expect(await screen.findByRole('button', { name: 'Open it' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'New framework' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open it' })).not.toBeInTheDocument();
    // What was typed is kept.
    expect(screen.getByLabelText('Title')).toHaveValue(newFramework.title);
  });

  it('describes the box to a screen reader in the labels’ own words', () => {
    openBox();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Title, Cloud provider, Structure'
    );
  });

  it('treats an answer with no record id as a failure, not as created', async () => {
    mockPost.mockResolvedValue({ success: true });
    openBox();
    fill();
    press();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server did not say which record it made.'
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
