/** The homepage's "Assessment tools" strip: its words and where its links go. */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { availableAddons, addonPanePath } from '@/data/addons/catalogue';
import ToolsStrip from './ToolsStrip';

function renderStrip(props = {}) {
  return render(
    <MemoryRouter>
      <ToolsStrip {...props} />
    </MemoryRouter>
  );
}

describe('the homepage tools strip', () => {
  it('has its heading and the line under it', () => {
    renderStrip();
    expect(screen.getByRole('heading', { level: 2, name: 'Assessment tools' })).toBeInTheDocument();
    expect(
      screen.getByText('Upload an export, read the findings. Lab editions, free to use.')
    ).toBeInTheDocument();
  });

  it('links the four assessment tools to their pages, and "All tools" to the Tools page', () => {
    renderStrip();
    expect(availableAddons).toHaveLength(4);
    for (const addon of availableAddons) {
      expect(screen.getByRole('link', { name: addon.title })).toHaveAttribute(
        'href',
        addonPanePath(addon)
      );
    }
    expect(screen.getByRole('link', { name: 'All tools' })).toHaveAttribute('href', '/tools');
    expect(screen.getAllByRole('link')).toHaveLength(5);
  });

  it('shows nothing at all when there is no tool to list', () => {
    const { container } = renderStrip({ tools: [] });
    expect(container).toBeEmptyDOMElement();
  });
});
