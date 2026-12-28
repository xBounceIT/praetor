import { describe, expect, test } from 'bun:test';
import { screen } from '@testing-library/react';
import PageLoadBoundary from '@/components/shared/PageLoadBoundary';
import { usePagePending } from '@/contexts/PagePendingContext';
import { installI18nMock } from '../helpers/i18n';
import { render } from '../helpers/render';

installI18nMock();

function Page({ pending, request }: { pending: boolean; request: string }) {
  const screen = usePagePending(pending, request);
  return (
    <>
      <h1>Controls</h1>
      {screen ?? (pending ? 'Local progress' : 'Ready')}
    </>
  );
}

function route(modulePending: boolean, requests: number, request = 'first', page = 'A') {
  return (
    <PageLoadBoundary pending={modulePending}>
      <Page key={page} request={request} pending={requests > 0} />
    </PageLoadBoundary>
  );
}

describe('PageLoadBoundary', () => {
  test('uses one screen across module and page loads, keeping page controls mounted', () => {
    const { rerender } = render(route(true, 2));
    expect(screen.queryByRole('heading')).toBeNull();
    const label = 'common:states.loading';
    const spinner = screen.getByText(label).parentElement?.outerHTML;
    rerender(route(false, 2));
    const controls = screen.getByRole('heading');
    expect(screen.getByText(label).parentElement?.outerHTML).toBe(spinner);
    rerender(route(false, 1));
    expect(screen.getByText(label)).toBeInTheDocument();
    rerender(route(false, 0));
    expect(screen.getByText('Ready')).toBeInTheDocument();
    rerender(route(false, 1));
    expect(screen.getByText('Local progress')).toBeInTheDocument();
    expect(screen.queryByText(label)).toBeNull();
    expect(screen.getByRole('heading')).toBe(controls);
  });

  test('treats a changed request as local and resets on page navigation', () => {
    const { rerender } = render(route(false, 1));
    rerender(route(false, 1, 'other'));
    expect(screen.getByText('Local progress')).toBeInTheDocument();
    rerender(route(false, 1, 'first', 'B'));
    expect(screen.getByText('common:states.loading')).toBeInTheDocument();
    rerender(route(false, 0, 'first', 'B'));
    expect(screen.queryByText('common:states.loading')).toBeNull();
  });
});
