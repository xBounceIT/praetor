import { afterEach, expect, mock, setSystemTime, spyOn, test } from 'bun:test';
import { screen } from '@testing-library/react';
import App from '../App';
import { render } from './helpers/render';

afterEach(() => {
  mock.restore();
  setSystemTime();
  window.location.hash = '';
  localStorage.removeItem('i18nextLng');
});

test.each([
  ['it', 'lunedì', '28 dic 2026', 'Attività per 28 dicembre'],
  ['en', 'Monday', 'Dec 28, 2026', 'Activity for December 28'],
])(
  'daily tracker uses the saved %s language for the selected date',
  async (language, weekday, date, title) => {
    setSystemTime(new Date(2026, 11, 28, 12));
    window.location.hash = '#/timesheets/tracker';
    spyOn(globalThis, 'fetch').mockImplementation((async (url) => {
      switch (String(url).split('?')[0]) {
        case '/api/auth/me':
          return Response.json({
            id: 'u1',
            name: 'Tracker User',
            role: 'user',
            permissions: ['timesheets.tracker.view'],
          });
        case '/api/settings':
          return Response.json({ language });
        case '/api/notifications':
          return Response.json({ notifications: [], unreadCount: 0 });
        case '/api/entries':
          return Response.json({ entries: [], nextCursor: null });
        case '/api/entries/recurring/generate':
          return Response.json({ generated: [] });
        case '/api/users':
        case '/api/clients':
        case '/api/projects':
        case '/api/tasks':
          return Response.json([]);
        default:
          return Response.json({});
      }
    }) as typeof fetch);

    render(<App />);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(weekday)).toBeInTheDocument();
    expect(screen.getByText(date)).toBeInTheDocument();
  },
);
