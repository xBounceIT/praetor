import { useRef } from 'react';
import { createBrowserUuid } from '@/utils/browserUuid';

// One pending submit per dialog. A lost response leaves the key available
// until the user changes the submitted data or starts a new draft.
export function useInventoryIntent() {
  const pending = useRef<{ input: string; key: string } | null>(null);
  return {
    key(value: unknown) {
      const input = JSON.stringify(value);
      if (pending.current?.input !== input) pending.current = { input, key: createBrowserUuid() };
      return pending.current.key;
    },
    reset() {
      pending.current = null;
    },
  };
}
