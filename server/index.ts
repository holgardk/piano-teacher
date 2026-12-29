import { existsSync } from 'node:fs';
import { buildApp } from './app';

const port = Number(process.env.PORT ?? 8080);
const webRoot = 'dist/web';
const { app, db } = await buildApp({
  dbPath: process.env.DB_PATH ?? 'data/piano.db',
  contentDir: 'content',
  webRoot,
  nodeToken: process.env.NODE_TOKEN,
});
if (!existsSync(webRoot)) console.log('The app is not built yet: run npm run build and start again, or use npm run dev:web while you work on it.');
if (!process.env.NODE_TOKEN) console.log('NODE_TOKEN is not set, so no Piano Node can connect. A piano plugged into the device that shows the app works without it.');
await app.listen({ host: '0.0.0.0', port });
// closing the database puts everything into the one file, so that a copy of piano.db is complete
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    db.close();
    process.exit(0);
  });
console.log(`Piano Teacher is running: http://localhost:${port}`);
