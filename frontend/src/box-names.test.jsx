/**
 * The boxes #2029 named, read the way a screen reader reads them.
 *
 * `inputs-have-names.test.js` reads the code and fails on any box that is
 * written without a name. These render a few of the boxes it found and ask
 * for each by its spoken name, so a name that is written but not tied to the
 * box (a label pointing at the wrong id, say) fails too. They also hold the
 * scrolling list on the education pages to taking Tab itself, since it holds
 * nothing else the keyboard can reach.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AiPromptInputs } from '@/components/admin/ai-engine/PlaygroundParts';
import { ModuleTypeInputs } from '@/features/editor/components/ModuleTypeInputs';
import FeaturedCertSection from '@/components/education/FeaturedCertSection';
import { LiveTester } from '@/components/admin/KeywordMatrixParts';
import KeywordMatrixPanel from '@/components/admin/KeywordMatrixPanel';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useImagePrompts', () => ({
  useImagePrompts: () => ({
    fetchKeywordSynonyms: async () => [{ id: 'db', canonical: 'Database', patterns: ['mysql'] }],
    saveKeywordSynonym: vi.fn(),
    deleteKeywordSynonym: vi.fn(),
    fetchKeywordAugmentations: async () => [
      { id: 'kiro', label: 'Kiro', patterns: ['kiro'], directive: 'Show the Kiro icon.' },
    ],
    saveKeywordAugmentation: vi.fn(),
    deleteKeywordAugmentation: vi.fn(),
  }),
}));

describe('the AI Engine playground', () => {
  it('names its two pull-downs and two boxes after their visible labels', () => {
    const providers = [{ id: 'p1', name: 'Provider one', models: ['m1'] }];
    render(
      <AiPromptInputs
        providers={providers}
        enabledProviders={providers}
        selectedProvider={providers[0]}
        provider="p1"
        setProvider={vi.fn()}
        model="m1"
        setModel={vi.fn()}
        systemPrompt=""
        setSystemPrompt={vi.fn()}
        userPrompt=""
        setUserPrompt={vi.fn()}
      />
    );
    expect(screen.getByRole('combobox', { name: 'Provider' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Model' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'System Prompt (optional)' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'User Message *' })).toBeTruthy();
  });
});

describe('the editor module form', () => {
  const show = (type) =>
    render(
      <ModuleTypeInputs
        form={{ type, content: '', attribution: '', eyebrow: '', title: '' }}
        setModuleFormField={vi.fn()}
        imageCandidates={[]}
      />
    );

  it.each([
    ['text', 'Module content'],
    ['code', 'Code snippet'],
    ['links', 'Links, one per line'],
    ['pull_quote', 'Quote'],
    ['stat_board', 'Stats, one per line'],
    ['comparison', 'Comparison table'],
    ['timeline', 'Timeline steps, one per line'],
    ['callout', 'Callout detail'],
    ['design', 'Diagram source'],
  ])('names the %s module’s content box "%s"', (type, name) => {
    show(type);
    expect(screen.getByRole('textbox', { name })).toBeTruthy();
  });
});

describe('the keyword matrix', () => {
  it('names its two icon-only buttons Add, and Save while a row is being edited', async () => {
    render(<KeywordMatrixPanel />);
    await screen.findByRole('button', { name: 'Delete augmentation Kiro' });
    expect(screen.getByRole('button', { name: 'Add synonym group' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add augmentation' })).toBeTruthy();

    const [editSynonym, editAugmentation] = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editSynonym);
    expect(screen.getByRole('button', { name: 'Save synonym group' })).toBeTruthy();
    fireEvent.click(editAugmentation);
    expect(screen.getByRole('button', { name: 'Save augmentation' })).toBeTruthy();
  });
});

describe('the keyword matrix live test', () => {
  it('names its box', () => {
    render(
      <LiveTester
        testInput=""
        setTestInput={vi.fn()}
        testResult={{ canonical: [], augmentations: [] }}
      />
    );
    expect(screen.getByRole('textbox', { name: 'Live test text' })).toBeTruthy();
  });
});

describe('the education pages’ certification list', () => {
  it('is a named region that takes Tab, because it scrolls and holds nothing focusable', () => {
    render(
      <FeaturedCertSection
        featuredCert={null}
        certifications={[{ id: 'c1', code: 'EX-100', title: 'Example', level: 'Foundational' }]}
        levelMeta={{ Foundational: { dot: 'bg-ok' } }}
        allCerts={[]}
        gettingStarted={{ text: 'Start here', href: 'https://example.com', label: 'Start' }}
        tone={{}}
      />
    );
    const list = screen.getByRole('region', { name: 'All certifications' });
    expect(list).toHaveAttribute('tabindex', '0');
    expect(list).toHaveTextContent('EX-100');
  });
});
