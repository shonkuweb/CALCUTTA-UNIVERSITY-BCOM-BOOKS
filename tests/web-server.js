import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';

const data = await mkdtemp(join(tmpdir(), 'cu-library-browser-'));
Object.assign(process.env, {
  DATA_DIR: data, COOKIE_SECURE: 'false',
  LIBRARY_PASSWORD: 'test-library-password-only', ADMIN_PASSWORD: 'test-admin-password-only',
});
const { app, close } = await createApp({ storage: null, databaseUrl: '' });
const server = app.listen(4178, '127.0.0.1');
function shutdown() {
  server.close(async () => {
    close();
    await rm(data, { recursive: true, force: true });
  });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
