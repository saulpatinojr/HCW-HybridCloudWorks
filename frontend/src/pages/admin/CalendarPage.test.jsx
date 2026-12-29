import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import CalendarPage from './CalendarPage';

vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady: true }),
}));

// What the page hands the grid, the panel and the alerts hook, captured for the assertions.
const seen = vi.hoisted(() => ({
  grid: null,
  panel: null,
  hookOptions: null,
  reloadAlerts: () => {},
  refreshUnscheduled: () => {},
}));

vi.mock('@/components/admin/calendar/useUnscheduledContent', () => ({
  default: () => ({
    data: [
      { id: 'item-1', title: 'Unscheduled Post 1', contentStatus: 'approved' },
      { id: 'item-2', title: 'Forge Ready Post', contentStatus: 'forge_ready' },
    ],
    loading: false,
    error: null,
    refresh: (...args) => seen.refreshUnscheduled(...args),
  }),
}));

vi.mock('@/components/admin/calendar-alerts/useCalendarAlerts', () => ({
  default: (options) => {
    seen.hookOptions = options;
    return {
      alerts: [],
      status: 'ready',
      today: '2026-10-26',
      reload: (...args) => seen.reloadAlerts(...args),
    };
  },
}));

vi.mock('@/components/admin/calendar-alerts/CalendarAlertsPanel', () => ({
  default: ({ state }) => {
    seen.panel = state;
    return <div data-testid="alerts-panel">Calendar alerts panel ({state.status})</div>;
  },
}));

vi.mock('@/components/admin/calendar/SharedCalendar', () => ({
  default: (props) => {
    seen.grid = props;
    return <div data-testid="shared-calendar">Shared Calendar Grid</div>;
  },
}));

vi.mock('@/components/admin/calendar/UnscheduledPanel', () => ({
  default: ({ onSchedule, items }) => (
    <div data-testid="unscheduled-panel">
      <span>Unscheduled items count: {items.length}</span>
      <button onClick={() => onSchedule(items[0])}>Schedule First</button>
    </div>
  ),
}));

vi.mock('@/components/admin/calendar/outside/useOutlook', async (importActual) => ({
  ...(await importActual()),
  default: (enabled) => {
    seen.outlook = enabled;
    return { connection: null, missing: true };
  },
}));

vi.mock('@/components/admin/calendar/AddDate', () => ({
  default: ({ onSaved }) => <button onClick={onSaved}>Add a date</button>,
}));

const renderPage = (at = '/admin/calendar') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <CalendarPage />
    </MemoryRouter>
  );

describe('CalendarPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seen.reloadAlerts = vi.fn();
    seen.refreshUnscheduled = vi.fn();
  });

  it('opens on the calendar, with the waiting content on a tab of its own', () => {
    renderPage();
    expect(screen.getByTestId('shared-calendar')).toBeInTheDocument();
    expect(seen.grid.beside).toBe(true);
    expect(screen.queryByTestId('unscheduled-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Waiting for a date' }));
    expect(screen.getByText('Unscheduled items count: 2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ready to publish now' })).toHaveAttribute(
      'href',
      '/admin/review-queue?status=ready_to_publish'
    );
  });

  it('goes back to the calendar with the schedule dialog asked for', () => {
    renderPage('/admin/calendar?tab=waiting');
    fireEvent.click(screen.getByText('Schedule First'));
    expect(screen.getByTestId('shared-calendar')).toBeInTheDocument();
    expect(seen.grid.scheduleRequest.content.id).toBe('item-1');
  });

  it('reads the calendar again when a date was added', () => {
    renderPage();
    const first = seen.grid.refreshToken;
    fireEvent.click(screen.getByText('Add a date'));
    expect(seen.grid.refreshToken).toBe(first + 1);
  });
});

describe("CalendarPage and the owner's alerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seen.reloadAlerts = vi.fn();
    seen.refreshUnscheduled = vi.fn();
  });

  it.each(['/admin/calendar#alerts', '/admin/calendar?tab=alerts'])(
    "opens the alerts tab at %s, fed by the page's one alerts hook",
    (at) => {
      renderPage(at);
      expect(screen.getByTestId('alerts-panel')).toHaveTextContent('Calendar alerts panel (ready)');
      expect(seen.panel.status).toBe('ready');
      expect(seen.hookOptions.enabled).toBe(true);
      // And the calendar is one press away.
      fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
      expect(screen.getByTestId('shared-calendar')).toBeInTheDocument();
    }
  );

  it('has no separate Calendar Alerts page or menu entry: the alerts live on this page', () => {
    renderPage();
    expect(screen.queryByRole('link', { name: /Calendar Alerts/i })).not.toBeInTheDocument();
  });

  it('makes the grid read again when the panel changes an alert, and only then', () => {
    renderPage();
    const first = seen.grid.refreshToken;
    expect(first).toBe(0);
    act(() => seen.hookOptions.onChanged());
    expect(seen.grid.refreshToken).toBe(first + 1);
    act(() => seen.hookOptions.onChanged());
    expect(seen.grid.refreshToken).toBe(first + 2);
  });

  it('makes the panel and the unscheduled list read again when the grid changes something', () => {
    renderPage();
    act(() => seen.grid.onChanged());
    expect(seen.refreshUnscheduled).toHaveBeenCalledTimes(1);
    expect(seen.reloadAlerts).toHaveBeenCalledTimes(1);
  });

  it.each(['editor', 'publisher', 'super_admin'])('uses the alerts for the %s role', (role) => {
    render(
      <AdminRoleProvider value={role}>
        <MemoryRouter initialEntries={['/admin/calendar#alerts']}>
          <CalendarPage />
        </MemoryRouter>
      </AdminRoleProvider>
    );
    expect(seen.hookOptions.enabled).toBe(true);
    expect(screen.getByTestId('alerts-panel')).toBeInTheDocument();
  });

  it('asks nothing of the alerts and shows no panel to a viewer, whose role the server would refuse', () => {
    render(
      <AdminRoleProvider value="viewer">
        <MemoryRouter>
          <CalendarPage />
        </MemoryRouter>
      </AdminRoleProvider>
    );
    expect(seen.hookOptions.enabled).toBe(false);
    expect(screen.queryByTestId('alerts-panel')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Alerts' })).not.toBeInTheDocument();
    act(() => seen.grid.onChanged());
    expect(seen.refreshUnscheduled).toHaveBeenCalledTimes(1);
    expect(seen.reloadAlerts).not.toHaveBeenCalled();
  });

  it.each([
    ['super_admin', 1],
    ['editor', 0],
    ['viewer', 0],
  ])('offers Your other calendars to the owner alone (%s)', (role, shown) => {
    render(
      <AdminRoleProvider value={role}>
        <MemoryRouter initialEntries={['/admin/calendar?tab=outside']}>
          <CalendarPage />
        </MemoryRouter>
      </AdminRoleProvider>
    );
    expect(screen.queryAllByRole('tab', { name: 'Your other calendars' })).toHaveLength(shown);
    expect(seen.outlook).toBe(shown === 1);
  });

  it('names alerts in the page help; the Calendar alerts card explains them (#1951)', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /How this works/ }));
    expect(screen.getByText(/and your own alerts\./)).toBeInTheDocument();
    // The shapes are explained; a colour is named only where it is a mark (#2041).
    expect(screen.getByText(/A solid block takes your time/)).toBeInTheDocument();
    // What an alert is and when it pops up moved to the alerts card's question mark.
    expect(screen.queryByText(/pop up when you sign in/)).not.toBeInTheDocument();
  });
});
