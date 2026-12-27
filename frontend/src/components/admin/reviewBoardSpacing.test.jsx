/**
 * The review board's spacing pass (#2054, items 17 and 18), held by class.
 * The browser tests measure the same things on a real page: the phone layout
 * in e2e/narrow-screens.spec.js and the focus ring and the Infrastructure box
 * in e2e/review-board-layout.spec.js.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { CardSize } from '@/components/ui/card';
import ReviewBoardShell, { TAB_PANEL, TextareaCard } from './ReviewBoardShell';
import ArchitectureReviewBoard from './ArchitectureReviewBoard';
import FrameworkReviewBoard from './FrameworkReviewBoard';
import { ScheduleCard } from './blog-review/BlogReviewHeader';

const admin = (ui) => render(<CardSize size="admin">{ui}</CardSize>);

const shell = (props = {}) =>
  admin(
    <ReviewBoardShell
      title="A made-up title"
      summary="A made-up summary"
      onTitleChange={vi.fn()}
      onSummaryChange={vi.fn()}
      onSave={vi.fn()}
      onPublish={vi.fn()}
      onDelete={vi.fn()}
      aside={<p>Aside</p>}
      tabs={[
        { value: 'one', label: 'One', content: <p>First</p> },
        { value: 'two', label: 'Two', content: <p>Second</p> },
        { value: 'three', label: 'Three', content: <p>Third</p> },
      ]}
      {...props}
    />
  );

/** Radix tabs switch on a mouse press, which jsdom does not send for a click. */
const openTab = (name) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false });

describe('the review board shell on a phone (#2054, item 17)', () => {
  it('stacks its two columns below md and sets the fixed height only from md up', () => {
    const { container } = shell();
    const root = container.firstElementChild;
    expect(root).toHaveClass('flex-col', 'md:flex-row', 'md:h-[calc(100vh-10rem)]', 'gap-4');
    expect(root.className).not.toMatch(/(^|\s)h-\[calc/);
    const [aside, main] = root.children;
    expect(aside).toHaveClass('md:w-1/3', 'md:overflow-y-auto');
    expect(aside.className).not.toMatch(/(^|\s)(w-1\/3|overflow-y-auto)(\s|$)/);
    expect(main).toHaveClass('min-w-0', 'md:overflow-hidden');
    expect(main.className).not.toMatch(/(^|\s)overflow-hidden(\s|$)/);
  });

  it('wraps Delete, Save Draft and Publish so none is pushed past the screen', () => {
    shell();
    const row = screen.getByRole('button', { name: /publish/i }).parentElement;
    expect(row).toHaveClass('flex-wrap');
    expect(row.parentElement).toHaveClass('flex-wrap');
  });

  it('puts two tabs a row on a phone and all of them in one row from sm up', () => {
    shell();
    expect(screen.getByRole('tablist')).toHaveClass('grid-cols-2', 'sm:grid-cols-3', 'h-auto');
  });
});

describe('the scrolling tab panel leaves room for the focus ring (#2054)', () => {
  it('has 4px of padding inside the scrolling box, offset so the cards stay put', () => {
    for (const cls of ['p-1', '-ml-1', 'mt-3', 'md:overflow-y-auto']) {
      expect(TAB_PANEL.split(' ')).toContain(cls);
    }
    shell();
    expect(screen.getByRole('tabpanel').parentElement.className).toBe(TAB_PANEL);
  });
});

describe('card headings on the boards use the shared CardHeading', () => {
  it('draws a text box card with the shared heading row and no stray space under its hint', () => {
    admin(
      <TextareaCard title="Made-up list" value="" onChange={vi.fn()} ariaLabel="List" help="Hint" />
    );
    const heading = screen.getByText('Made-up list');
    expect(heading).toHaveAttribute('title', 'Made-up list');
    expect(heading.closest('.pb-4')).not.toBeNull();
    expect(screen.getByText('Hint')).toHaveClass('mb-0');
  });

  it('has the text box named its hint, so a screen reader reads the hint with the box', () => {
    admin(
      <TextareaCard title="Made-up list" value="" onChange={vi.fn()} ariaLabel="List" help="Hint" />
    );
    const box = screen.getByRole('textbox', { name: 'List' });
    expect(box).toHaveAttribute('aria-describedby', screen.getByText('Hint').id);
    expect(box).toHaveAccessibleDescription('Hint');
  });

  it('names no description on a text box card that has no hint', () => {
    admin(<TextareaCard title="Made-up list" value="" onChange={vi.fn()} ariaLabel="List" />);
    expect(screen.getByRole('textbox', { name: 'List' })).not.toHaveAttribute('aria-describedby');
  });

  it('puts the hotspots Add button in the heading row as its action', () => {
    admin(<ArchitectureReviewBoard blog={{ id: 'a1' }} onSave={vi.fn()} onPublish={vi.fn()} />);
    const title = screen.getByText('Interactive Hotspots');
    const row = title.closest('.pb-4');
    expect(within(row).getByRole('button', { name: /add/i })).toBeInTheDocument();
    expect(screen.getByText('No hotspots defined yet.')).toHaveClass('last:mb-0');
  });

  it('gives the diagram source card the shared heading and no stray space under its hint', () => {
    admin(<ArchitectureReviewBoard blog={{ id: 'a1' }} onSave={vi.fn()} onPublish={vi.fn()} />);
    expect(screen.getByText('Diagram source (.drawio)').closest('.pb-4')).not.toBeNull();
    expect(screen.getByText(/Upload the diagram's source file/)).toHaveClass('last:mb-0');
  });
});

describe('the Infrastructure box fits its card (#2054, item 17)', () => {
  it('lays the card out as a column, the box taking only the height under the heading', () => {
    admin(<ArchitectureReviewBoard blog={{ id: 'a1' }} onSave={vi.fn()} onPublish={vi.fn()} />);
    openTab('Infrastructure');
    const box = screen.getByRole('textbox', { name: 'Terraform code' });
    const content = box.parentElement;
    expect(content).toHaveClass('flex-1', 'min-h-0', 'p-0');
    expect(content).not.toHaveClass('h-full');
    expect(content.parentElement).toHaveClass('flex', 'flex-col', 'h-full');
  });
});

describe('framework preview card', () => {
  it('has no extra 16px under the chart', () => {
    admin(
      <FrameworkReviewBoard
        blog={{ id: 'f1', type: 'framework' }}
        onSave={vi.fn()}
        onPublish={vi.fn()}
      />
    );
    const card = screen.getByText('Framework Preview').closest('.rounded-xl');
    expect(card.querySelector('.h-62\\.5')).not.toHaveClass('mb-4');
  });
});

describe('the blog board schedule card', () => {
  it('uses the shared heading and ends without a stray 16px', () => {
    admin(
      <ScheduleCard
        state={{
          instantPublish: true,
          scheduledDate: '',
          scheduledTime: '',
          savingSchedule: false,
          scheduleMessage: null,
        }}
        hasProvider
        patch={vi.fn()}
        onSave={vi.fn()}
      />
    );
    const title = screen.getByText('Publish Queue Schedule');
    expect(title.closest('.pb-4')).not.toBeNull();
    const card = title.closest('.rounded-xl');
    const paragraphs = card.querySelectorAll('p');
    expect(paragraphs[paragraphs.length - 1]).toHaveClass('last:mb-0');
  });
});
