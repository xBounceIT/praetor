import { useMemo, useRef } from 'react';
import { createBrowserUuid } from '../utils/browserUuid';

export type SupplierQuoteIntent = {
  key: string;
  expectedUpdatedAt?: number;
  expectedAttachmentIds?: string;
  expectedTitle?: string | null;
};
export function useSupplierIntent() {
  const state = useRef<{ signature: string; key: string } | null>(null);
  return useMemo(
    () => ({
      reset() {
        state.current = null;
      },
      current(key: string) {
        return state.current?.key === key;
      },
      forInput(input: unknown, expectedUpdatedAt?: number): SupplierQuoteIntent {
        const signature = JSON.stringify([input, expectedUpdatedAt]);
        if (state.current?.signature !== signature)
          state.current = { signature, key: createBrowserUuid() };
        return { key: state.current.key, expectedUpdatedAt };
      },
    }),
    [],
  );
}
