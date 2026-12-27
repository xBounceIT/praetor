import { useLayoutEffect, useRef, useState } from 'react';

// A confirmation owns the snapshot and document version visible when it opened.
// Only the most recent preview in this document may change the selection.
export function useCustomerVersionPreview(
  documentId: string,
  updatedAt: number,
  selectedVersionId: string | null,
) {
  const sequence = useRef({ request: 0 });
  const [confirmation, setConfirmation] = useState<{
    documentId: string;
    updatedAt: number;
    versionId: string;
  } | null>(null);

  useLayoutEffect(() => {
    const current = sequence.current;
    return () => {
      current.request++;
    };
  }, [documentId, selectedVersionId]);

  return {
    confirmation: confirmation?.documentId === documentId ? confirmation : null,
    startPreview() {
      const request = ++sequence.current.request;
      return () => sequence.current.request === request;
    },
    confirm() {
      sequence.current.request++;
      if (selectedVersionId)
        setConfirmation({ documentId, updatedAt, versionId: selectedVersionId });
    },
    cancel() {
      setConfirmation(null);
    },
  };
}
