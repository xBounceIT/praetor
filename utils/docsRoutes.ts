export const getTechnicalDocsViewFromPathname = (pathname: string): 'docs/api' | null =>
  /^\/docs(?:\/[^/]+)?\/api(?:\/|$)/.test(pathname) ? 'docs/api' : null;
