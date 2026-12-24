/**
 * BrandChip: a chip that names a brand carries the brand's logo and colour;
 * a name the logo table does not have is the same chip, grey, words alone.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import BrandChip from './BrandChip';
import { LogoMark, logoIcon } from './OrganisationLogo';

describe('BrandChip', () => {
  it('draws the logo before the words, and puts both colours on the chip', () => {
    render(<BrandChip name="Docker" />);
    const chip = screen.getByText('Docker');
    expect(chip).toHaveClass('org-chip');
    expect(chip.style.getPropertyValue('--org-accent')).toMatch(/^#[0-9A-F]{6}$/i);
    expect(chip.style.getPropertyValue('--org-accent-dark')).toMatch(/^#[0-9A-F]{6}$/i);
    const mark = chip.querySelector('[data-testid="logo-mark"]');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('is a span, so it may sit inside a paragraph or a label', () => {
    render(
      <p>
        <BrandChip name="Docker" />
      </p>
    );
    expect(screen.getByText('Docker').tagName).toBe('SPAN');
  });

  it('shows the words it is given, and looks the brand up by the name', () => {
    render(<BrandChip name="aws">AWS</BrandChip>);
    expect(screen.getByText('AWS')).toHaveClass('org-chip');
  });

  it('is a grey chip with no picture for a name the table does not have', () => {
    render(<BrandChip name="Example Organisation" />);
    const chip = screen.getByText('Example Organisation');
    expect(chip).not.toHaveClass('org-chip');
    expect(chip.querySelector('img')).toBeNull();
    expect(chip.getAttribute('style')).toBeNull();
  });
});

describe('LogoMark and logoIcon', () => {
  it('draws nothing for a name with no logo', () => {
    const { container } = render(<LogoMark name="Example Organisation" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('gives a near-black mark one picture for each theme', () => {
    const { container } = render(<LogoMark name="github" />);
    const [light, dark] = container.querySelectorAll('img');
    expect(light).toHaveClass('dark:hidden');
    expect(dark).toHaveClass('hidden', 'dark:inline');
  });

  it('answers the same icon component for the same name, sized by className', () => {
    expect(logoIcon('azure')).toBe(logoIcon('azure'));
    const Icon = logoIcon('azure');
    const { container } = render(<Icon className="h-5 w-5" />);
    expect(container.querySelector('img')).toHaveClass('h-5', 'w-5');
  });
});
