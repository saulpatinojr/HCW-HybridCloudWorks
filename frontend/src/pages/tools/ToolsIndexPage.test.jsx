/** The Tools page (`/tools`): what a visitor reads and where each link goes. */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router';
import { availableAddons } from '@/data/addons/catalogue';
import {
  ASSESS_NOTE,
  BUILT_IN_TOOLS,
  SAMPLE_DATA_SENTENCE,
  addonToolRows,
  toolsIndex,
} from '@/data/tools/toolsIndex';
import { PLANNED_NOTE, PLANNED_TOOLS } from '@/data/tools/plannedTools';
import ToolsIndexPage from './ToolsIndexPage';

function renderPage(props = {}) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={['/tools']}>
        <ToolsIndexPage {...props} />
      </MemoryRouter>
    </HelmetProvider>
  );
}

describe('the Tools page', () => {
  it('has the heading Tools, the opening line and the four group headings in order', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Tools' })).toBeInTheDocument();
    expect(screen.getByText('Tools you can use in the browser.')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'AI',
      'Design',
      'Assess',
      'Planned',
    ]);
  });

  it('links each of the seven tools by name, and again with an Open link, to the tool’s own page', () => {
    renderPage();
    expect(toolsIndex).toHaveLength(7);
    for (const tool of toolsIndex) {
      expect(screen.getByRole('link', { name: tool.title })).toHaveAttribute('href', tool.path);
      expect(screen.getByRole('link', { name: `Open ${tool.title}` })).toHaveAttribute(
        'href',
        tool.path
      );
      expect(screen.getByTestId(`tool-card-${tool.id}`)).toHaveTextContent(tool.summary);
    }
    expect(screen.getAllByRole('link')).toHaveLength(14);
  });

  it('puts Agent Packs under AI, the design tools under Design and the assessment tools under Assess', () => {
    renderPage();
    const namesUnder = (heading) =>
      within(screen.getByRole('region', { name: heading }))
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent);
    expect(namesUnder('AI')).toEqual(
      BUILT_IN_TOOLS.filter((tool) => tool.group === 'ai').map((tool) => tool.title)
    );
    expect(namesUnder('Design')).toEqual(
      BUILT_IN_TOOLS.filter((tool) => tool.group === 'design').map((tool) => tool.title)
    );
    expect(namesUnder('Assess')).toEqual(availableAddons.map((addon) => addon.title));
  });

  it('shows the Lab edition chip and the sample-data sentence on the four assessment tools only', () => {
    renderPage();
    expect(screen.getAllByTestId('lab-edition-chip')).toHaveLength(4);
    for (const addon of availableAddons) {
      const card = within(screen.getByTestId(`tool-card-${addon.id}`));
      const chip = card.getByTestId('lab-edition-chip');
      expect(chip).toHaveTextContent('Lab edition');
      expect(chip).toHaveAttribute('title', 'A learning tool, not a production service');
      expect(card.getByText(SAMPLE_DATA_SENTENCE)).toBeInTheDocument();
    }
    for (const tool of BUILT_IN_TOOLS) {
      const card = within(screen.getByTestId(`tool-card-${tool.id}`));
      expect(card.queryByTestId('lab-edition-chip')).toBeNull();
      expect(card.queryByText(SAMPLE_DATA_SENTENCE)).toBeNull();
    }
  });

  it('says the upload-only, two-hour sentence under Assess and not under Design', () => {
    renderPage();
    expect(ASSESS_NOTE).toBe(
      'The assessment tools read a file you upload, never your cloud account, and keep nothing beyond two hours.'
    );
    expect(within(screen.getByRole('region', { name: 'Assess' })).getByText(ASSESS_NOTE)).toBe(
      screen.getByTestId('tools-group-note-assess')
    );
    expect(
      within(screen.getByRole('region', { name: 'Design' })).queryByText(ASSESS_NOTE)
    ).toBeNull();
  });

  it('does not list a tool that is still coming', () => {
    const rows = [
      ...BUILT_IN_TOOLS,
      ...addonToolRows([
        { id: 'example-tool', title: 'Example tool', summary: 'An example.', status: 'available' },
        { id: 'example-later', title: 'Example later', summary: 'Later.', status: 'coming' },
      ]),
    ];
    renderPage({ tools: rows });
    expect(screen.getByRole('link', { name: 'Example tool' })).toBeInTheDocument();
    expect(screen.queryByText('Example later')).toBeNull();
  });

  it('leaves a group out, heading and all, when it has no tool', () => {
    renderPage({ tools: BUILT_IN_TOOLS, plannedTools: [] });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'AI',
      'Design',
    ]);
  });

  it('lists the planned tools last, each labelled Planned, at /tools#planned', () => {
    renderPage();
    const planned = screen.getByRole('region', { name: 'Planned' });
    expect(planned).toHaveAttribute('id', 'planned');
    expect(within(planned).getByText(PLANNED_NOTE)).toBeInTheDocument();
    expect(PLANNED_NOTE).toBe(
      'These tools are not built yet. Each line says what the tool will do.'
    );
    expect(
      within(planned)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent)
    ).toEqual(PLANNED_TOOLS.map((tool) => tool.title));
    for (const tool of PLANNED_TOOLS) {
      const card = within(screen.getByTestId(`planned-tool-${tool.id}`));
      expect(card.getByText('Planned')).toBeInTheDocument();
      expect(card.getByText(tool.summary)).toBeInTheDocument();
      expect(card.getByText(tool.area)).toBeInTheDocument();
    }
  });

  it('gives a planned tool nothing to press and no figure: no link, no button, no list of values', () => {
    renderPage();
    const planned = screen.getByRole('region', { name: 'Planned' });
    expect(within(planned).queryAllByRole('link')).toEqual([]);
    expect(within(planned).queryAllByRole('button')).toEqual([]);
    expect(planned.querySelectorAll('dl, dt, dd, table, svg, pre')).toHaveLength(0);
    // The page has no button at all: every tool that works is a link.
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('sets its title, description and its own address in the page head', async () => {
    renderPage();
    await vi.waitFor(() => expect(document.title).toBe('Tools | Hybrid Cloud Works'));
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://hybridcloudworks.com/tools'
    );
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toMatch(
      /^Tools you can use in the browser/
    );
  });
});
