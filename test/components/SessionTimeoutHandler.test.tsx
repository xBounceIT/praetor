import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { installI18nMock } from '../helpers/i18n';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';

installI18nMock();

const recordActivity = mock(() => Promise.resolve());

mock.module('../../services/api', () => ({
  default: {
    auth: {
      recordActivity: () => recordActivity(),
    },
  },
}));

clearSpyStateAfterAll();

const SessionTimeoutHandler = (await import('../../components/SessionTimeoutHandler')).default;

const ACTIVITY_EVENTS = [
  'praetor-session-expiry',
  'mousedown',
  'mousemove',
  'keydown',
  'scroll',
  'touchstart',
] as const;

const dispatch = (event: (typeof ACTIVITY_EVENTS)[number]) =>
  act(() => {
    window.dispatchEvent(new Event(event));
  });

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('<SessionTimeoutHandler />', () => {
  beforeEach(() => {
    recordActivity.mockReset();
    recordActivity.mockImplementation(() => Promise.resolve());
  });

  afterEach(() => {
    cleanup();
  });

  test('attaches each activity listener exactly once on mount', () => {
    const addSpy = spyOn(window, 'addEventListener');
    addSpy.mockClear();

    render(
      <SessionTimeoutHandler onLogout={() => {}} warnAfterMs={60_000} logoutAfterMs={120_000} />,
    );

    for (const eventName of ACTIVITY_EVENTS) {
      const calls = addSpy.mock.calls.filter((call) => call[0] === eventName);
      expect(calls.length).toBe(1);
    }

    addSpy.mockRestore();
  });

  test('does not re-attach listeners when parent re-renders with a new onLogout reference', () => {
    let triggerParentRender: (() => void) | null = null;

    const Parent = () => {
      const [, setTick] = useState(0);
      triggerParentRender = () => setTick((n) => n + 1);
      // Fresh arrow on every parent render — mirrors App.tsx's `() => handleLogout('inactivity')`.
      return (
        <SessionTimeoutHandler onLogout={() => {}} warnAfterMs={60_000} logoutAfterMs={120_000} />
      );
    };

    const addSpy = spyOn(window, 'addEventListener');
    addSpy.mockClear();

    render(<Parent />);

    const countAttachments = (eventName: string) =>
      addSpy.mock.calls.filter((call) => call[0] === eventName).length;

    for (const eventName of ACTIVITY_EVENTS) {
      expect(countAttachments(eventName)).toBe(1);
    }

    // Trigger several parent re-renders, which used to make resetTimers' deps shift
    // and the listener effect re-run on every render.
    act(() => {
      triggerParentRender?.();
      triggerParentRender?.();
      triggerParentRender?.();
    });

    for (const eventName of ACTIVITY_EVENTS) {
      expect(countAttachments(eventName)).toBe(1);
    }

    addSpy.mockRestore();
  });

  test('resets warning and logout timers when thresholds change', async () => {
    const view = render(
      <SessionTimeoutHandler onLogout={() => {}} warnAfterMs={100} logoutAfterMs={1_000} />,
    );

    await wait(70);
    view.rerender(
      <SessionTimeoutHandler onLogout={() => {}} warnAfterMs={120} logoutAfterMs={1_000} />,
    );
    await wait(60);

    expect(screen.queryByText('sessionTimeout.title')).toBeNull();

    await waitFor(() => {
      expect(screen.getByText('sessionTimeout.title')).toBeInTheDocument();
    });
  });

  test('warning appears after warnAfterMs of inactivity', async () => {
    render(<SessionTimeoutHandler onLogout={() => {}} warnAfterMs={60} logoutAfterMs={10_000} />);

    expect(screen.queryByText('sessionTimeout.title')).toBeNull();

    await waitFor(() => {
      expect(screen.getByText('sessionTimeout.title')).toBeInTheDocument();
    });
  });

  test('focuses the stay-logged-in action when the warning appears', async () => {
    render(<SessionTimeoutHandler onLogout={() => {}} warnAfterMs={60} logoutAfterMs={10_000} />);

    const stayLoggedInButton = await screen.findByRole('button', {
      name: 'sessionTimeout.stayLoggedIn',
    });
    const dialogButtons = within(screen.getByRole('dialog')).getAllByRole('button');

    expect(dialogButtons[0]).toBe(stayLoggedInButton);
    await waitFor(() => expect(stayLoggedInButton).toHaveFocus());
  });

  test('a server expiry update resets the warning timer', async () => {
    render(<SessionTimeoutHandler onLogout={() => {}} warnAfterMs={150} logoutAfterMs={10_000} />);

    // Wait < warnAfterMs, then poke the page — warning should not fire for another full window.
    await wait(80);
    await dispatch('praetor-session-expiry');
    await wait(100);

    expect(screen.queryByText('sessionTimeout.title')).toBeNull();

    // Eventually, with no further activity, the warning still surfaces.
    await waitFor(
      () => {
        expect(screen.getByText('sessionTimeout.title')).toBeInTheDocument();
      },
      { timeout: 500 },
    );
  });

  test('reports browser interaction without a request for every event', async () => {
    render(
      <SessionTimeoutHandler onLogout={() => {}} warnAfterMs={60_000} logoutAfterMs={120_000} />,
    );
    await dispatch('mousemove');
    await dispatch('keydown');
    expect(recordActivity).toHaveBeenCalledTimes(1);
  });

  test('onLogout fires after logoutAfterMs of inactivity', async () => {
    const onLogout = mock(() => {});

    render(<SessionTimeoutHandler onLogout={onLogout} warnAfterMs={20} logoutAfterMs={80} />);

    await waitFor(() => expect(onLogout).toHaveBeenCalledWith('inactivity'), { timeout: 500 });
  });

  test('uses the server expiry with a configured idle policy', async () => {
    const onLogout = mock(() => {});
    const expiry = Date.now() + 75;
    render(
      <SessionTimeoutHandler
        onLogout={onLogout}
        sessionIdleTimeoutMinutes={30}
        expiryProvider={() => expiry}
      />,
    );
    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1));
  });

  test('caps logout timers to the absolute session expiry when it is sooner', async () => {
    const onLogout = mock(() => {});

    render(
      <SessionTimeoutHandler
        onLogout={onLogout}
        warnAfterMs={1_000}
        logoutAfterMs={5_000}
        absoluteSessionExpiresAtMs={Date.now() + 80}
      />,
    );

    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1), { timeout: 500 });
  });

  test('removes all activity listeners on unmount', () => {
    const removeSpy = spyOn(window, 'removeEventListener');
    removeSpy.mockClear();

    const view = render(
      <SessionTimeoutHandler onLogout={() => {}} warnAfterMs={60_000} logoutAfterMs={120_000} />,
    );

    view.unmount();

    for (const eventName of ACTIVITY_EVENTS) {
      const calls = removeSpy.mock.calls.filter((call) => call[0] === eventName);
      expect(calls.length).toBeGreaterThanOrEqual(1);
    }

    removeSpy.mockRestore();
  });
});

test('continuing until absolute expiry dismisses the notice without extending the session', async () => {
  const onLogout = mock();
  recordActivity.mockClear();
  render(
    <SessionTimeoutHandler onLogout={onLogout} absoluteSessionExpiresAtMs={Date.now() + 800} />,
  );
  await screen.findByText('sessionTimeout.absoluteMessage');
  await act(async () => screen.getByRole('button', { name: 'sessionTimeout.continue' }).click());
  await dispatch('praetor-session-expiry');
  await act(async () => wait(25));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(recordActivity).not.toHaveBeenCalled();
  await waitFor(() => expect(onLogout).toHaveBeenCalledWith('expired'));
});

test('explicit logout from a warning is voluntary', async () => {
  const onLogout = mock();
  render(<SessionTimeoutHandler onLogout={onLogout} warnAfterMs={0} />);
  const button = await screen.findByRole('button', { name: 'sessionTimeout.logout' });
  await act(async () => button.click());
  expect(onLogout).toHaveBeenCalledWith();
});

test('idle warnings still renew activity and close after a successful refresh', async () => {
  recordActivity.mockClear();
  let deadline = Date.now() + 15_000;
  render(
    <SessionTimeoutHandler
      onLogout={() => {}}
      sessionIdleTimeoutMinutes={30}
      expiryProvider={() => deadline}
    />,
  );
  const stay = await screen.findByRole('button', { name: 'sessionTimeout.stayLoggedIn' });
  deadline = Date.now() + 30 * 60_000;
  await act(async () => stay.click());
  expect(recordActivity).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
