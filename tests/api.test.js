import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createApp } from '../server/index.js';
import { createStorage } from '../server/storage.js';

test('roles protect the catalog and PDF bytes, and admin uploads pass through encrypted storage', async t => {
  const data = await mkdtemp(join(tmpdir(), 'cu-library-api-'));
  Object.assign(process.env, {
    DATA_DIR: data, COOKIE_SECURE: 'false',
    LIBRARY_PASSWORD: 'test-library-password-only', ADMIN_PASSWORD: 'test-admin-password-only',
    R2_ACCOUNT_ID: '0'.repeat(32), R2_ACCESS_KEY_ID: 'placeholder',
    R2_SECRET_ACCESS_KEY: 'placeholder', R2_BUCKET_NAME: 'test', R2_ENCRYPTION_KEY: '1'.repeat(64),
    R2_OBJECT_PREFIX: 'cu-bcom-library/v1/',
  });
  const testUrl = process.env.CU_TEST_POSTGRES_URL;
  let databaseUrl = '';
  if (testUrl) {
    const sql = postgres(testUrl, { onnotice() {} });
    const schema = `cu_test_${randomUUID().replaceAll('-', '')}`;
    await sql`CREATE SCHEMA ${sql(schema)}`;
    const scoped = new URL(testUrl);
    scoped.searchParams.set('options', `-c search_path=${schema}`);
    databaseUrl = scoped.href;
    t.after(async () => {
      await sql`DROP SCHEMA ${sql(schema)} CASCADE`;
      await sql.end();
    });
  }
  const objects = new Map();
  const client = {
    async send(command) {
      const { Key, Body } = command.input;
      if (command instanceof PutObjectCommand) objects.set(Key, Buffer.from(Body));
      if (command instanceof DeleteObjectCommand) objects.delete(Key);
      if (command instanceof GetObjectCommand) {
        const bytes = objects.get(Key);
        return { ContentLength: bytes.length, Body: { transformToByteArray: async () => bytes } };
      }
    },
  };
  const { app, close } = await createApp({ storage: createStorage({ client }), databaseUrl });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await close();
    await rm(data, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const get = (path, cookie) => fetch(base + path, { headers: cookie ? { cookie } : {} });
  const post = (path, body, cookie, header = true) => {
    const headers = cookie ? { cookie } : {};
    if (header) headers['X-CU-Request'] = '1';
    if (!(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    return fetch(base + path, { method: 'POST', headers, body });
  };
  assert.equal((await get('/books')).status, 401);
  assert.equal((await get('/chapters/guide-1-1')).status, 401);
  assert.equal((await post('/login/admin', { password: process.env.ADMIN_PASSWORD }, null, false)).status, 403);
  assert.equal((await post('/login/admin', { password: process.env.LIBRARY_PASSWORD })).status, 401);

  const libraryLogin = await post('/login/library', { password: process.env.LIBRARY_PASSWORD });
  assert.equal(libraryLogin.status, 200);
  assert.match(libraryLogin.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/i);
  const libraryCookie = libraryLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/admin/books', libraryCookie)).status, 401);
  assert.equal((await post('/admin/books', {}, libraryCookie)).status, 401);
  const guides = await (await get('/books', libraryCookie)).json();
  assert.equal(guides.length, 6);
  const guide = await get('/chapters/guide-1-1', libraryCookie);
  assert.equal(guide.status, 200);
  const pdf = Buffer.from(await guide.arrayBuffer());
  assert.match(pdf.toString('latin1'), /^%PDF-/);
  assert.match(pdf.toString('latin1'), /%%EOF\s*$/);

  const adminLogin = await post('/login/admin', { password: process.env.ADMIN_PASSWORD });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];
  const newBook = await post('/admin/books', { title: 'Exam review', subject: 'Commerce', semester: 7, color: 'green' }, adminCookie);
  assert.equal(newBook.status, 201);
  const book = await newBook.json();
  const upload = new FormData();
  upload.append('title', 'Revision chapter');
  upload.append('pdf', new Blob([pdf], { type: 'application/pdf' }), 'revision.pdf');
  assert.equal((await post(`/admin/books/${book.id}/chapters`, upload, libraryCookie)).status, 401);
  const invalid = new FormData();
  invalid.append('title', 'Invalid chapter');
  invalid.append('pdf', new Blob(['this is text']), 'invalid.pdf');
  assert.equal((await post(`/admin/books/${book.id}/chapters`, invalid, adminCookie)).status, 400);
  const saved = await post(`/admin/books/${book.id}/chapters`, upload, adminCookie);
  assert.equal(saved.status, 201);
  const { id } = await saved.json();
  assert.equal(objects.size, 1);
  const [[key, encrypted]] = objects;
  assert.match(key, /^cu-bcom-library\/v1\/.+\.bin$/);
  assert.equal(encrypted.includes(pdf), false);
  assert.equal((await get(`/chapters/${id}`)).status, 401);

  const downloaded = await get(`/chapters/${id}`, libraryCookie);
  assert.equal(downloaded.status, 200);
  assert.match(downloaded.headers.get('content-disposition'), /^attachment;/);
  assert.equal(downloaded.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf);
  const catalog = await (await get('/books', libraryCookie)).json();
  assert.deepEqual(catalog.find(record => record.id === book.id).chapters, [{ id, title: 'Revision chapter' }]);
  if (testUrl) {
    const { maxPdfBytes, uploadPartBytes } = await (await get('/admin/books', adminCookie)).json();
    const bigPdf = Buffer.concat([pdf.subarray(0, -6), Buffer.alloc(5 * 1024 * 1024, 10), pdf.subarray(-6)]);
    assert.ok(bigPdf.length > uploadPartBytes && bigPdf.length <= maxPdfBytes);
    const path = `/admin/books/${book.id}/uploads/${randomUUID()}`;
    const headers = { cookie: adminCookie, 'Content-Type': 'application/octet-stream', 'X-CU-Request': '1' };
    const put = (index, body, cookie = adminCookie) => fetch(base + `${path}/${index}`, {
      method: 'PUT', body, headers: { ...headers, cookie },
    });
    assert.equal((await put(0, bigPdf.subarray(0, uploadPartBytes), libraryCookie)).status, 401);
    assert.equal((await put(0, bigPdf.subarray(0, uploadPartBytes))).status, 200);
    assert.equal((await put(1, bigPdf.subarray(uploadPartBytes))).status, 200);
    const finished = await post(path, { title: 'Large chapter', parts: 2 }, adminCookie);
    assert.equal(finished.status, 201);
    const chapter = await finished.json();
    assert.equal((await post(path, { title: 'Large chapter', parts: 2 }, adminCookie)).status, 409);
    const bigDownload = await get(`/chapters/${chapter.id}`, libraryCookie);
    assert.equal(bigDownload.status, 200);
    assert.deepEqual(Buffer.from(await bigDownload.arrayBuffer()), bigPdf);
  }

  assert.equal((await post('/logout/library', {}, libraryCookie)).status, 200);
  assert.equal((await get(`/chapters/${id}`, libraryCookie)).status, 401);
});
