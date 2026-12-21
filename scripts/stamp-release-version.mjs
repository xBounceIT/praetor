// Only stamp the build-stage copies. The sidebar supplies its own "v" prefix.
const tag = process.env.RELEASE_TAG;
if (tag) {
  const version = tag.replace(/^v/, '');
  for (const path of ['package.json', 'server/package.json', 'docs/api/openapi.json']) {
    const data = await Bun.file(path).json();
    if (path === 'docs/api/openapi.json') data.info.version = version;
    else data.version = version;
    await Bun.write(path, JSON.stringify(data, null, 2));
  }
}
