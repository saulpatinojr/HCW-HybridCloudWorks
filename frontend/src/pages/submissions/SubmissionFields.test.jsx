/**
 * The fields the blog and Coder Corner forms share, which visitors use
 * (#1958). Each field is read out by its label, and the label keeps the gap
 * the paragraph it replaced had, so the page looks as it did.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TextAreaField, TextField, TitleProviderRow } from './SubmissionFields';

const form = { title: '', provider: 'Azure', tags: '', summary: '' };

function renderRow(onChange = () => {}) {
  return render(
    <TitleProviderRow
      form={form}
      onChange={onChange}
      titlePlaceholder="Enter a title"
      providerLabel="Cloud Provider"
      providers={['Azure', 'Docker']}
    />
  );
}

describe('the shared fields on the blog and Coder Corner forms', () => {
  it('names the title box by its label, not by its example text', () => {
    renderRow();
    const box = screen.getByRole('textbox', { name: 'Title' });
    expect(box).toHaveAttribute('placeholder', 'Enter a title');
    expect(box).not.toHaveAttribute('aria-label');
  });

  it('names the provider list by the label beside the title', () => {
    // Fails if: the label goes back to a paragraph. The list then has no
    // name, which the accessibility scan reported on both forms.
    const onChange = vi.fn();
    renderRow(onChange);
    const list = screen.getByRole('combobox', { name: 'Cloud Provider' });
    fireEvent.change(list, { target: { value: 'Docker' } });
    expect(onChange).toHaveBeenCalledWith('provider', 'Docker');
  });

  it('names each text field and text area by its own label, several on one page', () => {
    const onChange = vi.fn();
    render(
      <>
        <TextField form={form} onChange={onChange} name="tags" label="Tags" placeholder="a, b" />
        <TextField form={form} onChange={onChange} name="link" label="Link" placeholder="https" />
        <TextAreaField form={form} onChange={onChange} name="summary" label="Summary" rows={3} />
        <TextAreaField form={form} onChange={onChange} name="content" label="Content" rows={9} />
      </>
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Link' }), { target: { value: 'x' } });
    expect(onChange).toHaveBeenCalledWith('link', 'x');
    expect(screen.getByRole('textbox', { name: 'Tags' })).toHaveAttribute('placeholder', 'a, b');
    fireEvent.change(screen.getByRole('textbox', { name: 'Content' }), { target: { value: 'y' } });
    expect(onChange).toHaveBeenCalledWith('content', 'y');
    expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveAttribute('rows', '3');
  });

  it('keeps the gap under each label that the paragraph it replaced had', () => {
    // A paragraph on this site has 1rem under it (index.css, the base rule
    // for `p`) and a label has none. Without `mb-4` each field moves up 16 px
    // on a page visitors see. This environment loads no stylesheet, so the
    // class is what can be held here; the gap itself was measured in a
    // browser when the class was added.
    renderRow();
    render(
      <>
        <TextField form={form} onChange={() => {}} name="tags" label="Tags" placeholder="a, b" />
        <TextAreaField form={form} onChange={() => {}} name="summary" label="Summary" rows={3} />
      </>
    );
    for (const name of ['Title', 'Cloud Provider', 'Tags', 'Summary']) {
      const label = screen.getByText(name, { selector: 'label' });
      expect(label, name).toHaveClass('mb-4', 'block', 'text-sm', 'font-medium');
    }
  });
});
