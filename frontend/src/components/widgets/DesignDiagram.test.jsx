import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DesignDiagram from './DesignDiagram';

const DIAGRAM = {
  width: 1000,
  height: 500,
  picture: '/diagrams/azure/example.svg',
  alt: 'Users reach a gateway, which passes them to an app.',
  caption: 'Two hops, both checked.',
  steps: [
    { at: [100, 50], parts: [[10, 20, 30, 40]], lines: [[40, 30, 60, 10]] },
    {
      at: [500, 250],
      parts: [
        [400, 200, 50, 50],
        [600, 200, 50, 50],
      ],
      lines: [],
    },
  ],
};
const STEPS = ['Users reach the gateway.', 'The gateway passes them to the app.'];

const show = () =>
  render(<DesignDiagram diagram={DIAGRAM} steps={STEPS} title="An example design" />);

describe('DesignDiagram', () => {
  it('shows the picture with its words, and nothing dimmed', () => {
    show();
    expect(screen.getByRole('region', { name: 'Diagram of An example design' })).toBeVisible();
    expect(screen.getByAltText(DIAGRAM.alt)).toHaveAttribute('src', DIAGRAM.picture);
    expect(screen.getByText(DIAGRAM.caption)).toBeInTheDocument();
    expect(screen.queryByTestId('diagram-spotlight')).not.toBeInTheDocument();
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Press a number');
  });

  it('starts at step 1 each time it gets a new walkKey', () => {
    const diagram = (walkKey) => (
      <DesignDiagram diagram={DIAGRAM} steps={STEPS} id="how-it-works" walkKey={walkKey} />
    );
    const { rerender } = render(diagram(''));
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Press a number');
    rerender(diagram('first visit'));
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Step 1 of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Step 2' }));
    rerender(diagram('first visit'));
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Step 2 of 2');
    rerender(diagram('second visit'));
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Step 1 of 2');
  });

  it('lights up a step and reads it out, and clears it when pressed again', () => {
    show();
    const second = screen.getByRole('button', { name: 'Step 2' });
    fireEvent.click(second);
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('diagram-step')).toHaveTextContent(`Step 2 of 2: ${STEPS[1]}`);
    // Two parts cut out of the dimming, and a line around each.
    const spotlight = screen.getByTestId('diagram-spotlight');
    expect(spotlight.querySelectorAll('mask rect')).toHaveLength(3);
    expect(spotlight.querySelectorAll('rect[stroke]')).toHaveLength(2);

    fireEvent.click(second);
    expect(second).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('diagram-spotlight')).not.toBeInTheDocument();
  });

  it('walks from the first step to the last, then finishes', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Walk through it' }));
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Step 1 of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Step 2 of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.queryByTestId('diagram-spotlight')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Walk through it' })).toBeInTheDocument();
  });

  it('puts the pressable numbers on the numbers in the picture, for a mouse only', () => {
    show();
    const numbers = screen.getByTestId('diagram-numbers');
    const [first] = numbers.querySelectorAll('circle');
    expect(first).toHaveAttribute('cx', String(DIAGRAM.steps[0].at[0]));
    expect(first).toHaveAttribute('cy', String(DIAGRAM.steps[0].at[1]));
    expect(numbers).toHaveAttribute('aria-hidden', 'true');
    // Each distinct style on a built page takes room in the security policy.
    expect(numbers.outerHTML).not.toContain('style=');
    fireEvent.click(first);
    expect(screen.getByTestId('diagram-step')).toHaveTextContent('Step 1 of 2');
  });
});
