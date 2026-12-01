/**
 * The one-line boxes on the blog and Coder Corner forms, which visitors use
 * (#1958). Each box is read out by its label, and the label keeps the gap the
 * paragraph it replaced had, so the page looks as it did.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TextField, TitleProviderRow } from './SubmissionFields';

const form = { title: '', provider: 'Azure', tags: '' };

describe('the shared one-line fields on the submission forms', () => {
  it('names the title box by its label, not by its example text', () => {
    render(
      <TitleProviderRow
        form={form}
        onChange={() => {}}
        titlePlaceholder="Enter a title"
        providerLabel="Cloud Provider"
        providers={['Azure']}
      />
    );
    const box = screen.getByRole('textbox', { name: 'Title' });
    expect(box).toHaveAttribute('placeholder', 'Enter a title');
    expect(box).not.toHaveAttribute('aria-label');
  });

  it('names each text field by its own label, two on one page', () => {
    const onChange = vi.fn();
    render(
      <>
        <TextField form={form} onChange={onChange} name="tags" label="Tags" placeholder="a, b" />
        <TextField form={form} onChange={onChange} name="link" label="Link" placeholder="https" />
      </>
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Link' }), { target: { value: 'x' } });
    expect(onChange).toHaveBeenCalledWith('link', 'x');
    expect(screen.getByRole('textbox', { name: 'Tags' })).toHaveAttribute('placeholder', 'a, b');
  });

  it('keeps the gap under each label that the paragraph it replaced had', () => {
    // A paragraph on this site has 1rem under it (index.css, the base rule
    // for `p`) and a label has none. Without `mb-4` each box moves up 16 px
    // on a page visitors see. This environment loads no stylesheet, so the
    // class is what can be held here; the gap itself was measured in a
    // browser when the class was added.
    render(
      <>
        <TitleProviderRow
          form={form}
          onChange={() => {}}
          titlePlaceholder="Enter a title"
          providerLabel="Cloud Provider"
          providers={['Azure']}
        />
        <TextField form={form} onChange={() => {}} name="tags" label="Tags" placeholder="a, b" />
      </>
    );
    for (const name of ['Title', 'Tags']) {
      const label = screen.getByText(name, { selector: 'label' });
      expect(label, name).toHaveClass('mb-4', 'block', 'text-sm', 'font-medium');
    }
  });
});
