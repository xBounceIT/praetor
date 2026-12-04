import { buildApp } from './app.ts';
import { startServer } from './index.ts';

await startServer(await buildApp(), Number(process.env.PORT ?? 3001));
