type ToastExports = {
  [Name in keyof typeof import('../../utils/toast')]: (message: string) => unknown;
};

// Bun module mocks are process-wide. Always replace the whole public module
// surface so another test cannot lose a named export when loading later.
export const toastMock = (overrides: Partial<ToastExports>): ToastExports => ({
  toastError: () => undefined,
  toastSuccess: () => undefined,
  toastWarning: () => undefined,
  ...overrides,
});
