import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ORGANISATION_LOGOS } from '@/lib/organisationLogos';
import OrganisationLogo from './OrganisationLogo';

const entries = Object.entries(ORGANISATION_LOGOS);
const [oneFileName, oneFile] = entries.find(([, logo]) => logo.light === logo.dark);
const [twoFileName, twoFiles] = entries.find(([, logo]) => logo.light !== logo.dark);

describe('OrganisationLogo', () => {
  it('draws one picture for a logo that reads on both themes', () => {
    render(<OrganisationLogo name={oneFileName} />);
    const images = [...screen.getByTestId('organisation-logo').querySelectorAll('img')];
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('src')).toBe(oneFile.light);
  });

  it('draws both files for a logo with two, and lets .dark pick one', () => {
    render(<OrganisationLogo name={twoFileName} />);
    const [light, dark] = screen.getByTestId('organisation-logo').querySelectorAll('img');
    expect(light.getAttribute('src')).toBe(twoFiles.light);
    expect(light.className.split(' ')).toContain('dark:hidden');
    expect(dark.getAttribute('src')).toBe(twoFiles.dark);
    expect(dark.className.split(' ')).toEqual(expect.arrayContaining(['hidden', 'dark:inline']));
  });

  it('draws the first letter, and no picture, for a name with no logo', () => {
    render(<OrganisationLogo name="Example Organisation" />);
    const tile = screen.getByTestId('organisation-logo');
    expect(tile.querySelector('img')).toBeNull();
    expect(tile).toHaveTextContent('E');
  });

  it('is the same size with a logo and without one, and is hidden from a screen reader', () => {
    const { rerender } = render(<OrganisationLogo name={oneFileName} />);
    const withLogo = screen.getByTestId('organisation-logo').className;
    rerender(<OrganisationLogo name="Example Organisation" />);
    const tile = screen.getByTestId('organisation-logo');
    expect(tile.className).toBe(withLogo);
    expect(tile).toHaveAttribute('aria-hidden', 'true');
  });
});
