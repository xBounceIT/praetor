import { createBrowserUuid } from '../../utils/browserUuid';
import type { CreateViewBody, SavedViewDto, viewsApi } from './views';

// Keep this closure local to one editor. A completed save consumes its UUID,
// so even an identical submission from a fresh form creates a new view.
export function viewCreation(owner: string | undefined, create: typeof viewsApi.create) {
  let current:
    | { session?: object; payload: string; key: string; pending?: Promise<SavedViewDto> }
    | undefined;
  return (body: CreateViewBody, session?: object) => {
    const payload = JSON.stringify(body);
    if (current?.payload !== payload || current.session !== session)
      current = { session, payload, key: createBrowserUuid() };
    const intent = current;
    if (intent.pending) return intent.pending;
    intent.pending = create(body, { owner, key: intent.key })
      .then((dto) => {
        if (current === intent) current = undefined;
        return dto;
      })
      .finally(() => {
        intent.pending = undefined;
      });
    return intent.pending;
  };
}
