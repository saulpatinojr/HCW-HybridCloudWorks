/**
 * A card that opens nothing has nothing to press.
 *
 * The Terraform and Ansible tools pages describe tools the site recommends;
 * only the card for something on this site opens a page. Until 2026-12-30
 * every card's title was a button, so most of them did nothing when pressed.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ContentListingTemplate } from './ContentListingTemplate';
import AnsibleToolsPage from '@/pages/ansible/ToolsPage';
import TerraformToolsPage from '@/pages/terraform/ToolsPage';

const inPage = (ui) =>
  render(
    <HelmetProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </HelmetProvider>
  );

describe('a listing card', () => {
  it('is a button when it opens something and plain text when marked as opening nothing', () => {
    const onItemClick = vi.fn();
    inPage(
      <ContentListingTemplate
        title="Example tools"
        description="An example list."
        itemType="guide"
        onItemClick={onItemClick}
        items={[
          { title: 'Opens a page', description: 'One.' },
          { title: 'Describes a tool', description: 'Two.', opens: false },
        ]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Opens a page' }));
    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Describes a tool' })).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: 'Describes a tool' })).toBeInTheDocument();
  });

  it.each([
    ['Terraform', <TerraformToolsPage key="terraform" />, ['Landing Zone Builder']],
    ['Ansible', <AnsibleToolsPage key="ansible" />, ['Ansible Syntax Check Lab']],
  ])('on the %s tools page only the card that opens a page is a button', (_name, page, opening) => {
    inPage(page);
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles.length).toBeGreaterThan(opening.length);
    const pressable = titles.filter((title) => screen.queryByRole('button', { name: title }));
    expect(pressable).toEqual(opening);
  });
});
