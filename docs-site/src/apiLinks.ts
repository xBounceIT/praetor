import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

export const onRequest = defineRouteMiddleware(({ locals }) => {
  const { sidebar, pagination } = locals.starlightRoute;
  // Starlight localizes internal links, but the SPA serves one API page for both guides.
  const links = sidebar.flatMap((item) => (item.type === 'group' ? item.entries : [item]));
  for (const link of [...links, pagination.prev, pagination.next]) {
    if (link?.type === 'link' && link.href === '/docs/en/api/') link.href = '/docs/api/';
  }
});
