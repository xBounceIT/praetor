import { useCallback, useRef, useState } from 'react';

/**
 * Dialog open state for secondary save-version history.
 * Closing clears an active *version* preview (not inline revision previews) and ignores
 * late `getVersion` results so the form cannot stay read-only without a visible exit.
 */
export function useVersionHistoryDialogOpen(
  selectedVersionId: string | null,
  onClearVersionPreview: () => void,
) {
  const [open, setOpenState] = useState(false);
  const openRef = useRef(false);

  const setOpen = useCallback((next: boolean) => {
    openRef.current = next;
    setOpenState(next);
  }, []);

  const onOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next && selectedVersionId) {
        onClearVersionPreview();
      }
    },
    [onClearVersionPreview, selectedVersionId, setOpen],
  );

  const bindPreview = useCallback(<T>(onPreview: (value: T) => void) => {
    return (value: T) => {
      if (!openRef.current) return;
      onPreview(value);
    };
  }, []);

  return { open, onOpenChange, setOpen, bindPreview } as const;
}
