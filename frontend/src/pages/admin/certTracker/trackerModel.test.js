/**
 * The Cert tracker Page's rules (#2436, T3a). That its fixed lists are the
 * server's is held by functions/src/lib/cert-tracker/lists-mirror.test.js.
 * How a record becomes the form, and the form a save, is trackerForm.js.
 * Every record here is made up (Example Cloud Associate, EX-100, Example Vendor).
 */
import { describe, expect, it } from 'vitest';
import {
  emptyForm,
  emptyVoucher,
  formFromItem,
  isDirty,
  payloadFromForm,
  splitResources,
  splitTags,
  statusChoices,
} from './trackerForm';
import {
  addDays,
  daysBetween,
  deadlineTone,
  latestToday,
  lapsedVouchers,
  portalCheckRows,
  queueRows,
  passedRows,
  renewalOf,
  closedRows,
  voucherRows,
  sourceLine,
} from './trackerModel';

const TODAY = '2026-03-01';

describe('today on a page left open', () => {
  const noon = (day) => new Date(`${day}T12:00:00`);
  it('is the later of the day the list came with and the day on this computer', () => {
    expect(latestToday('2026-02-28', noon('2026-03-01'))).toBe('2026-03-01');
    expect(latestToday('2026-03-02', noon('2026-03-01'))).toBe('2026-03-02');
    expect(latestToday(null, noon('2026-03-01'))).toBe('2026-03-01');
  });
});

const voucher = (over = {}) => ({
  id: 'v_00000000-0000-4000-8000-000000000001',
  label: 'Example grant',
  obtainedVia: 'voucher',
  source: {
    kind: 'mailbox',
    mailbox: 'Example inbox',
    folder: 'Certs',
    portal: '',
    portalUrl: '',
    hint: '',
  },
  bookingDeadline: null,
  expires: null,
  portalCheckDate: null,
  portalCheckedAt: null,
  status: 'live',
  ...over,
});

const row = (over = {}) => ({
  id: 'cert_tracker_00000000-0000-4000-8000-000000000001',
  kind: 'earn',
  name: 'Example Cloud Associate',
  vendor: 'Example Vendor',
  examCode: 'EX-100',
  status: 'holding',
  vouchers: [],
  dates: { courseAccessExpiry: null, examDate: null },
  nearestDeadline: null,
  updatedAt: '2026-02-01T00:00:00.000Z',
  ...over,
});

describe('days', () => {
  it('adds days and counts between them across a month end', () => {
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
    expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
    expect(daysBetween('2026-03-02', '2026-02-27')).toBe(-3);
  });
});

describe('deadlineTone', () => {
  it('is red at seven days or less', () => {
    expect(deadlineTone({ kind: 'bookingDeadline', daysLeft: 7 })).toBe('urgent');
    expect(deadlineTone({ kind: 'examDate', daysLeft: 0 })).toBe('urgent');
  });

  it("is amber inside each kind's own warning time", () => {
    // Book by warns 21 days ahead, the voucher's expiry 30, a renewal 60.
    expect(deadlineTone({ kind: 'bookingDeadline', daysLeft: 21 })).toBe('warning');
    expect(deadlineTone({ kind: 'bookingDeadline', daysLeft: 22 })).toBe('calm');
    expect(deadlineTone({ kind: 'eligibilityExpiry', daysLeft: 30 })).toBe('warning');
    expect(deadlineTone({ kind: 'renewalDue', daysLeft: 60 })).toBe('warning');
    expect(deadlineTone({ kind: 'renewalDue', daysLeft: 61 })).toBe('calm');
  });

  it('is quiet for an exam more than seven days away (its warning time is seven)', () => {
    expect(deadlineTone({ kind: 'examDate', daysLeft: 8 })).toBe('calm');
  });
});

describe('the Queue', () => {
  it('lists open records only, the nearest dated deadline first', () => {
    const rows = queueRows([
      row({ id: 'late', name: 'Late', nearestDeadline: { kind: 'examDate', date: '2026-05-01' } }),
      row({
        id: 'soon',
        name: 'Soon',
        nearestDeadline: { kind: 'bookingDeadline', date: '2026-03-10' },
      }),
      row({ id: 'passed', status: 'passed' }),
      row({ id: 'closed', status: 'expired-unused' }),
      row({ id: 'failed', name: 'Failed', status: 'failed' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['soon', 'late', 'failed']);
  });

  it('never sorts a record with only a portal check among the dated ones', () => {
    const rows = queueRows([
      row({ id: 'plain', name: 'A plain one' }),
      row({
        id: 'portal',
        name: 'Z portal one',
        vouchers: [voucher({ portalCheckDate: '2026-01-01' })],
      }),
      row({
        id: 'dated',
        name: 'M dated',
        nearestDeadline: { kind: 'examDate', date: '2027-01-01' },
      }),
    ]);
    // Dated first however far away; then the portal check, ahead of a record with nothing.
    expect(rows.map((r) => r.id)).toEqual(['dated', 'portal', 'plain']);
  });
});

describe('lapsedVouchers', () => {
  const withVoucher = (status, over) => row({ status, vouchers: [voucher(over)] });

  it('finds a live voucher whose last day has passed on an open record', () => {
    expect(lapsedVouchers(withVoucher('holding', { expires: '2026-02-28' }), TODAY)).toHaveLength(
      1
    );
  });

  it('is quiet on the last day itself, and for a used voucher or a closed record', () => {
    expect(lapsedVouchers(withVoucher('holding', { expires: '2026-03-01' }), TODAY)).toEqual([]);
    expect(
      lapsedVouchers(withVoucher('holding', { expires: '2026-02-28', status: 'used' }), TODAY)
    ).toEqual([]);
    expect(lapsedVouchers(withVoucher('passed', { expires: '2026-02-28' }), TODAY)).toEqual([]);
  });

  it("says nothing until the server's day is known", () => {
    expect(lapsedVouchers(withVoucher('holding', { expires: '2026-02-28' }), null)).toEqual([]);
  });
});

describe('Passed and Closed', () => {
  it('splits the records by status', () => {
    const items = [
      row({ id: 'p', status: 'passed' }),
      row({ id: 'x', status: 'expired-unused' }),
      row(),
    ];
    expect(passedRows(items).map((r) => r.id)).toEqual(['p']);
    expect(closedRows(items).map((r) => r.id)).toEqual(['x']);
  });
});

describe('renewalOf', () => {
  it('finds the record that says it came from a passed one, and nothing once it is gone', () => {
    const renewal = { id: 'r', previousId: 'p', status: 'holding' };
    expect(renewalOf({ id: 'p' }, [{ id: 'p' }, renewal])).toBe(renewal);
    expect(renewalOf({ id: 'p' }, [{ id: 'p' }])).toBeNull();
  });
});

describe('Portal checks', () => {
  it('lists live vouchers with a check day on open records, oldest first, marking the due ones', () => {
    const items = [
      row({
        id: 'a',
        name: 'Example A',
        vouchers: [
          voucher({ id: 'v1', portalCheckDate: '2026-03-10' }),
          voucher({ id: 'v2', portalCheckDate: '2026-02-20', status: 'used' }),
        ],
      }),
      row({
        id: 'b',
        name: 'Example B',
        vouchers: [voucher({ id: 'v3', portalCheckDate: '2026-02-25' })],
      }),
      row({
        id: 'c',
        status: 'passed',
        vouchers: [voucher({ id: 'v4', portalCheckDate: '2026-01-01' })],
      }),
    ];
    const rows = portalCheckRows(items, TODAY);
    expect(rows.map((r) => r.voucher.id)).toEqual(['v3', 'v1']);
    expect(rows.map((r) => r.due)).toEqual([true, false]);
    expect(rows[1].daysLeft).toBe(9);
  });
});

describe('Vouchers view', () => {
  const items = [
    row({ id: 'a', name: 'Example A', vouchers: [voucher({ id: 'v1', expires: '2026-06-01' })] }),
    row({
      id: 'b',
      name: 'Example B',
      status: 'passed',
      vouchers: [
        voucher({ id: 'v2', status: 'used', bookingDeadline: '2026-01-01' }),
        voucher({ id: 'v3', status: 'expired' }),
      ],
    }),
  ];

  it('filters by status', () => {
    expect(voucherRows(items, 'live').map((r) => r.voucher.id)).toEqual(['v1']);
    expect(voucherRows(items, 'used').map((r) => r.voucher.id)).toEqual(['v2']);
    expect(voucherRows(items, 'expired').map((r) => r.voucher.id)).toEqual(['v3']);
  });

  it('shows every voucher, earliest day first, when no status is chosen', () => {
    expect(voucherRows(items, '').map((r) => r.voucher.id)).toEqual(['v2', 'v1', 'v3']);
  });

  it('says where a grant is in one line', () => {
    expect(sourceLine(voucher().source)).toBe('Example inbox › Certs');
    expect(sourceLine({ kind: 'vendor-portal', portal: 'Example portal' })).toBe('Example portal');
  });
});

describe('the form', () => {
  it('gives a new voucher a portal check day 14 days ahead', () => {
    const v = emptyVoucher(TODAY);
    expect(v.portalCheckDate).toBe('2026-03-15');
    expect(v.status).toBe('live');
    expect(v.id).toBe('');
  });

  it('round-trips a stored record without changing it', () => {
    const item = {
      ...row({
        vouchers: [voucher({ expires: '2026-06-01', portalCheckedAt: '2026-02-01' })],
        dates: { courseAccessExpiry: '2026-05-01', examDate: null },
      }),
      notionUrl: 'https://www.notion.so/example-page',
      study: {
        targetDate: '2026-04-01',
        lastStudiedAt: '2026-02-28',
        domains: ['Networking', 'Identity'],
        resources: [{ label: 'Example guide', url: 'https://example.com/guide' }],
        sparks: [{ id: 's_x', day: '2026-02-28', text: 'Example spark' }],
      },
      contentHooks: {
        blogDraft: { done: true, note: 'Example' },
        socialPost: { done: false, note: '' },
        brainNotes: { done: false, note: '' },
      },
      ambassadorProgramId: null,
      certificationId: null,
      notes: 'Example notes',
    };
    const payload = payloadFromForm(formFromItem(item));
    expect(payload.vouchers).toEqual([
      {
        id: item.vouchers[0].id,
        label: 'Example grant',
        obtainedVia: 'voucher',
        source: item.vouchers[0].source,
        bookingDeadline: null,
        expires: '2026-06-01',
        portalCheckDate: null,
        status: 'live',
      },
    ]);
    expect(payload.study).toEqual({
      targetDate: '2026-04-01',
      lastStudiedAt: '2026-02-28',
      domains: ['Networking', 'Identity'],
      resources: [{ label: 'Example guide', url: 'https://example.com/guide' }],
    });
    expect(payload.contentHooks.blogDraft).toEqual({ done: true, note: 'Example' });
    expect(payload.dates).toEqual({ courseAccessExpiry: '2026-05-01', examDate: null });
    // A server from before the exam's hours would refuse a save that names them.
    expect(payload.exam).toMatchObject({ startTime: '', timeZone: '', onOutlook: false });
    expect(payloadFromForm(formFromItem(item), null, { keepsExam: false })).not.toHaveProperty(
      'exam'
    );
    expect(payload.notes).toBe('Example notes');
  });

  it('never sends the sparks, the attempts, the transition or when a portal was checked', () => {
    const payload = payloadFromForm(
      formFromItem({
        ...row({ vouchers: [voucher({ portalCheckedAt: '2026-02-01' })] }),
        attempts: [{ id: 'a' }],
      })
    );
    expect(payload).not.toHaveProperty('attempts');
    expect(payload).not.toHaveProperty('transition');
    expect(payload).not.toHaveProperty('previousId');
    expect(payload.study).not.toHaveProperty('sparks');
    expect(payload.vouchers[0]).not.toHaveProperty('portalCheckedAt');
    expect(payload.vouchers[0]).not.toHaveProperty('key');
  });

  it('sends a new voucher without an id, so the server makes one', () => {
    const form = { ...emptyForm(), name: 'Example', vouchers: [emptyVoucher(TODAY)] };
    expect(payloadFromForm(form).vouchers[0]).not.toHaveProperty('id');
  });

  it('never sends a box hidden by changing where a voucher is (review fix)', () => {
    const form = {
      ...emptyForm(),
      name: 'Example',
      vouchers: [
        {
          ...emptyVoucher(TODAY),
          source: {
            kind: 'vendor-portal',
            mailbox: 'Old inbox',
            folder: 'Old folder',
            portal: 'Example portal',
            portalUrl: 'https://portal.example.com/',
            hint: 'Example hint',
          },
        },
      ],
    };
    expect(payloadFromForm(form).vouchers[0].source).toEqual({
      kind: 'vendor-portal',
      mailbox: '',
      folder: '',
      portal: 'Example portal',
      portalUrl: 'https://portal.example.com/',
      hint: 'Example hint',
    });
  });

  it('sends a Certifications link only on a renewal; otherwise the stored one (review fix)', () => {
    const typedThenHidden = {
      ...emptyForm(),
      name: 'Example',
      kind: 'earn',
      certificationId: 'cert-example',
    };
    expect(payloadFromForm(typedThenHidden).certificationId).toBeNull();
    expect(
      payloadFromForm(typedThenHidden, { certificationId: 'cert-stored' }).certificationId
    ).toBe('cert-stored');
    expect(payloadFromForm({ ...typedThenHidden, kind: 'renewal' }).certificationId).toBe(
      'cert-example'
    );
  });

  it('reads tags and resources typed one per line', () => {
    expect(splitTags('A, B\nC,,')).toEqual(['A', 'B', 'C']);
    expect(splitResources('Example | https://example.com/a\nhttps://example.com/b\n')).toEqual([
      { label: 'Example', url: 'https://example.com/a' },
      { label: '', url: 'https://example.com/b' },
    ]);
  });

  it('counts a change only when a value changed', () => {
    const a = formFromItem(row());
    expect(isDirty(a, formFromItem(row()))).toBe(false);
    expect(isDirty({ ...a, name: 'Other' }, a)).toBe(true);
  });
});

describe('statusChoices', () => {
  it('offers a new record its starting statuses', () => {
    expect(statusChoices(null)).toEqual(['holding', 'studying', 'scheduled']);
  });

  it('never offers Passed or Failed, which only the T4 actions set', () => {
    for (const from of ['holding', 'studying', 'scheduled', 'failed', 'expired-unused']) {
      const offered = statusChoices(from).filter((s) => s !== from);
      expect(offered).not.toContain('passed');
      expect(offered).not.toContain('failed');
    }
    expect(statusChoices('passed')).toEqual(['passed']);
  });
});
