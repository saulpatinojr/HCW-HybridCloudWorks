import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RetiringCertifications from './RetiringCertifications';

const TODAY = '2026-12-29';
const AZ400 = {
  code: 'AZ-400',
  title: 'Azure DevOps Engineer Expert',
  status: 'retired',
  expiryDate: '2027-02-01',
  statusReadDate: TODAY,
  learnUrl: 'https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/',
};
const show = (props) =>
  render(
    <RetiringCertifications
      provider="azure"
      certifications={[AZ400]}
      live={null}
      today={TODAY}
      asOf="2026-12-28"
      {...props}
    />
  );

describe('RetiringCertifications', () => {
  it('says which one, its last day, how long that is, and where the provider says so', () => {
    show();
    const section = screen.getByRole('region', { name: 'Retiring certifications' });
    expect(section).toHaveAttribute('id', 'retiring');
    const row = within(section).getByRole('listitem');
    expect(row).toHaveTextContent('Azure DevOps Engineer Expert (AZ-400)');
    expect(row).toHaveTextContent('Last day to take it: Feb 1, 2027, in 34 days');
    expect(
      within(row).getByRole('link', { name: /Read it on the provider’s page for AZ-400/ })
    ).toHaveAttribute('href', AZ400.learnUrl);
  });

  it('says when the pages were read: the server’s day, or the catalogue’s without an answer', () => {
    const { rerender } = show();
    expect(screen.getByText('Dec 28, 2026')).toBeInTheDocument();
    rerender(
      <RetiringCertifications
        provider="azure"
        certifications={[AZ400]}
        live={{ items: [], checkedOn: '2026-12-29', unread: 0 }}
        today={TODAY}
        asOf="2026-12-28"
      />
    );
    expect(screen.getByText('Dec 29, 2026')).toBeInTheDocument();
  });

  it('says that nothing is announced, and how this provider announces', () => {
    show({ provider: 'gcp', certifications: [], live: { items: [], checkedOn: TODAY, unread: 2 } });
    expect(
      screen.getByText('No retirement is announced for these certifications.')
    ).toBeInTheDocument();
    expect(screen.getByText(/Google Cloud keeps no list of coming retirements/)).toHaveTextContent(
      '2 pages could not be read the last time.'
    );
  });

  it('counts no days on the pre-rendered page, whose today is the catalogue’s own day', () => {
    show({ today: '2026-12-28' });
    expect(screen.getByRole('listitem')).toHaveTextContent(/Last day to take it: Feb 1, 2027$/);
  });
});
