/** The home page's landing zone: what goes with a part, and what is left to pay. */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BUILD_FLOOR_USD } from '@/lib/landingZone/defaultFloor';
import LandingZoneStage from './LandingZoneStage';

const part = (name) => screen.getByRole('button', { name });
const pressed = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent);

describe('LandingZoneStage', () => {
  it('opens on the Builder’s default build and its cost', () => {
    render(<LandingZoneStage />);
    expect(pressed()).toHaveLength(7);
    expect(screen.getByRole('status')).toHaveTextContent(
      `$${DEFAULT_BUILD_FLOOR_USD.toLocaleString('en-US')}`
    );
  });

  it('takes out what needs the hub when the hub goes', () => {
    render(<LandingZoneStage />);
    fireEvent.click(part('Hub'));
    expect(pressed()).toEqual(['Policy', 'Management']);
    expect(screen.getByRole('status')).toHaveTextContent('$35 each month');
  });

  it('brings the hub back with a network that needs it', () => {
    render(<LandingZoneStage />);
    fireEvent.click(part('Hub'));
    fireEvent.click(part('Corp'));
    expect(pressed()).toEqual(['Corp', 'Policy', 'Management', 'Hub']);
  });

  it('takes one part out and leaves the rest', () => {
    render(<LandingZoneStage />);
    fireEvent.click(part('Firewall'));
    expect(pressed()).toHaveLength(6);
    expect(screen.getByRole('status')).toHaveTextContent('$239 each month');
  });
});
