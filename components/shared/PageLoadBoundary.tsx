import type { ReactNode } from 'react';
import { PagePendingContext, pendingScreen } from '@/contexts/PagePendingContext';
import { useIsMobile } from '@/hooks/use-mobile';

// Module requests must finish before mounting the route. Page requests start
// inside the mounted route, so provide the same screen in its content slot.
export default function PageLoadBoundary({
  pending,
  children,
}: {
  pending: boolean;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  if (pending) return pendingScreen;
  return <PagePendingContext value={mobile ? null : pendingScreen}>{children}</PagePendingContext>;
}
