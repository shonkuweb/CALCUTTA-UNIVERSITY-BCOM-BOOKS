import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { openDatabase, postgresLoginLimits } from './database.js';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { createStorage, maxPdfBytes, pdfPartBytes } from './storage.js';
import { starterBooks, starterChapter } from './starter.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const derive = promisify(scrypt);
const sessionCookie = { library: 'cu_library', admin: 'cu_admin' };
const sessionLifetime = { library: 12 * 60 * 60 * 1000, admin: 2 * 60 * 60 * 1000 };
const digest = token => createHash('sha256').update(token).digest('hex');

async function configuredPassword(password) {
  const salt = randomBytes(16);
  return { salt, key: await derive(password, salt, 64) };
}

function downloadHeaders(res, title) {
  const name = title.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
  res.attachment(`${name || 'chapter'}.pdf`).type('application/pdf');
}

function field(value, limit) {
  return typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';
}

export async function createApp({
  storage = createStorage(),
  serverless = false,
  databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL,
} = {}) {
  const { LIBRARY_PASSWORD, ADMIN_PASSWORD } = process.env;
  if (!LIBRARY_PASSWORD || !ADMIN_PASSWORD || LIBRARY_PASSWORD === ADMIN_PASSWORD ||
      [LIBRARY_PASSWORD, ADMIN_PASSWORD].some(value => value.length < 12 || Buffer.byteLength(value) > 512)) {
    throw new Error('Set distinct LIBRARY_PASSWORD and ADMIN_PASSWORD values, each at least 12 characters and at most 512 bytes.');
  }

  const [library, admin] = await Promise.all([configuredPassword(LIBRARY_PASSWORD), configuredPassword(ADMIN_PASSWORD)]);
  const passwords = { library, admin };
  const secure = serverless || process.env.COOKIE_SECURE !== 'false';
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
  const app = express();
  app.disable('x-powered-by');
  if (serverless || process.env.TRUST_SINGLE_PROXY === 'true') app.set('trust proxy', 1);

  const dataDir = resolve(process.env.DATA_DIR || resolve(root, 'data'));
  const db = await openDatabase({ dataDir, serverless, connection: databaseUrl });
  const query = db.query;

  function tokenFor(req, role) {
    for (const pair of (req.headers.cookie ?? '').split(';')) {
      const [name, token] = pair.trim().split('=');
      if (name === sessionCookie[role] && /^[a-f\d]{64}$/.test(token ?? '')) return token;
    }
    return null;
  }

  async function signedIn(req, role) {
    const token = tokenFor(req, role);
    if (!token) return false;
    const rows = await query('SELECT 1 FROM sessions WHERE token_hash = ? AND role = ? AND expires_at > ?', digest(token), role, Date.now());
    return rows.length > 0;
  }

  function requireRole(role) {
    return async (req, res, next) => {
      if (!(await signedIn(req, role)) && !(role === 'library' && await signedIn(req, 'admin'))) {
        return res.status(401).json({ error: 'Unlock this area to continue.' });
      }
      next();
    };
  }

  async function listBooks() {
    const rows = await query(`SELECT b.id, b.title, b.author, b.subject, b.semester, b.description, b.color,
      c.id AS chapter_id, c.title AS chapter_title
      FROM books b LEFT JOIN chapters c ON c.book_id = b.id
      ORDER BY b.created_at DESC, b.id, c.created_at, ${db.hosted ? 'c.id' : 'c.rowid'}`);
    const books = new Map();
    for (const { chapter_id, chapter_title, ...book } of rows) {
      if (!books.has(book.id)) books.set(book.id, { ...book, chapters: [] });
      if (chapter_id) books.get(book.id).chapters.push({ id: chapter_id, title: chapter_title });
    }
    return [...books.values()];
  }

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    next();
  });

  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-CU-Request') !== '1') {
      return res.status(403).json({ error: 'Use the library interface to submit this request.' });
    }
    next();
  });
  api.use(express.json({ limit: '16kb' }));
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.get('/session', async (req, res) => {
    const [library, admin] = await Promise.all([signedIn(req, 'library'), signedIn(req, 'admin')]);
    res.json({ library, admin });
  });

  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 12, skipSuccessfulRequests: true, standardHeaders: 'draft-8',
    legacyHeaders: false, ...(db.hosted ? { store: postgresLoginLimits(db) } : {}), message: { error: 'Too many attempts. Try again in 15 minutes.' },
  });
  function roleParam(req, res, next) {
    if (!Object.hasOwn(sessionCookie, req.params.role)) return res.status(404).json({ error: 'Unknown area.' });
    next();
  }

  api.post('/login/:role', roleParam, loginLimit, async (req, res) => {
    const { role } = req.params;
    const { password } = req.body ?? {};
    if (typeof password !== 'string' || !password.length || Buffer.byteLength(password) > 512) {
      return res.status(400).json({ error: 'Enter your access password.' });
    }
    const { key, salt } = passwords[role];
    if (!timingSafeEqual(key, await derive(password, salt, 64))) {
      return res.status(401).json({ error: 'That password did not match. Please try again.' });
    }
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    const previous = tokenFor(req, role);
    if (previous) await query('DELETE FROM sessions WHERE token_hash = ? AND role = ?', digest(previous), role);
    await query('DELETE FROM sessions WHERE expires_at <= ?', now);
    if (db.hosted) await query('DELETE FROM cu_login_limits WHERE expires_at <= ?', now);
    await query('INSERT INTO sessions VALUES (?, ?, ?)', digest(token), role, now + sessionLifetime[role]);
    res.cookie(sessionCookie[role], token, { ...cookieOptions, maxAge: sessionLifetime[role] }).json({ ok: true });
  });

  api.post('/logout/:role', roleParam, async (req, res) => {
    const token = tokenFor(req, req.params.role);
    if (token) await query('DELETE FROM sessions WHERE token_hash = ? AND role = ?', digest(token), req.params.role);
    res.clearCookie(sessionCookie[req.params.role], cookieOptions).json({ ok: true });
  });

  api.get('/books', requireRole('library'), async (_req, res) => res.json([...await listBooks(), ...starterBooks]));
  api.get('/admin/books', requireRole('admin'), async (_req, res) => {
    res.json({
      books: await listBooks(),
      storageReady: Boolean(storage),
      uploadPartBytes: db.hosted ? pdfPartBytes : null,
      maxPdfBytes,
    });
  });
  api.post('/admin/books', requireRole('admin'), async (req, res) => {
    const title = field(req.body?.title, 120);
    const author = field(req.body?.author, 100);
    const subject = field(req.body?.subject, 60);
    const semester = Number(req.body?.semester);
    const description = field(req.body?.description, 500);
    const color = req.body?.color;
    if (!title || !subject || !Number.isInteger(semester) || semester < 1 || semester > 8 ||
        !['green', 'rust', 'blue', 'gold'].includes(color)) {
      return res.status(400).json({ error: 'Enter a title, subject, semester, and cover colour.' });
    }
    const id = randomUUID();
    await query('INSERT INTO books VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, title, author, subject, semester, description, color, Date.now());
    res.status(201).json({ id, title, author, subject, semester, description, color, chapters: [] });
  });

  let activeTransfers = 0;
  function transferSlot(_req, res, next) {
    if (activeTransfers >= 4) return res.status(503).json({ error: 'The library is busy. Try again shortly.' });
    activeTransfers += 1;
    res.once('close', () => { activeTransfers -= 1; });
    next();
  }

  const receivePdf = multer({
    storage: multer.memoryStorage(), limits: { fileSize: maxPdfBytes, files: 1, fields: 1, fieldSize: 1024 },
  }).single('pdf');

  async function requireBookForUpload(req, res, next) {
    if (!storage) return res.status(503).json({ error: 'R2 storage needs to be configured before uploading.' });
    const [book] = await query('SELECT id FROM books WHERE id = ?', req.params.id);
    if (!book) return res.status(404).json({ error: 'Book not found.' });
    next();
  }

  async function saveChapter(req, res, title, pdf) {
    if (!title || !pdf || pdf.length > maxPdfBytes || !pdf.subarray(0, 9).toString('ascii').match(/^%PDF-\d\.\d[\r\n]/) ||
        !/%%EOF\s*$/.test(pdf.subarray(-1024).toString('latin1'))) {
      return res.status(400).json({ error: 'Enter a chapter title and upload a valid PDF.' });
    }
    const id = randomUUID();
    let key;
    try {
      key = await storage.put(id, pdf);
      await query('INSERT INTO chapters VALUES (?, ?, ?, ?, ?)', id, req.params.id, title, key, Date.now());
    } catch (error) {
      if (key) await storage.remove(key).catch(() => console.error('Could not roll back an R2 upload.'));
      console.error('Chapter upload failed', { name: error.name, status: error.$metadata?.httpStatusCode });
      return res.status(502).json({ error: 'The chapter could not be saved. The PDF is still on your device.' });
    }
    res.status(201).json({ id, title });
    return true;
  }

  api.post('/admin/books/:id/chapters', requireRole('admin'), requireBookForUpload, transferSlot, receivePdf, (req, res) => {
    return saveChapter(req, res, field(req.body?.title, 120), req.file?.buffer);
  });

  if (db.hosted) {
    const partsLimit = Math.ceil(maxPdfBytes / pdfPartBytes);
    const uploadPath = '/admin/books/:id/uploads/:upload';
    const uploadExpiry = 20 * 60 * 1000;
    const receivePart = express.raw({ type: 'application/octet-stream', limit: pdfPartBytes });

    function identifyUpload(req, res, next) {
      if (!/^[a-f0-9-]{36}$/.test(req.params.upload)) return res.status(400).json({ error: 'Invalid upload ID.' });
      const owner = digest(tokenFor(req, 'admin'));
      req.upload = { id: req.params.upload, owner, book: req.params.id };
      next();
    }

    function partLabel(upload, part) {
      return `staged:${upload.owner}:${upload.book}:${upload.id}:${part}`;
    }

    api.put(`${uploadPath}/:part`, requireRole('admin'), requireBookForUpload, identifyUpload, transferSlot, receivePart, async (req, res) => {
      const part = Number(req.params.part);
      if (!Number.isInteger(part) || part < 0 || part >= partsLimit || !Buffer.isBuffer(req.body) || !req.body.length) {
        return res.status(400).json({ error: 'Invalid PDF part.' });
      }
      const { id, owner, book } = req.upload;
      const now = Date.now();
      const payload = storage.encrypt(partLabel(req.upload, part), req.body);
      if (part === 0) await query('DELETE FROM cu_upload_parts WHERE expires_at <= ?', now);
      const written = await query(`INSERT INTO cu_upload_parts VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (upload_id, part) DO UPDATE SET payload = excluded.payload, expires_at = excluded.expires_at
        WHERE cu_upload_parts.owner = excluded.owner AND cu_upload_parts.book_id = excluded.book_id
        RETURNING part`, id, part, owner, book, payload, now + uploadExpiry);
      if (!written.length) return res.status(409).json({ error: 'That upload ID is already in use.' });
      res.json({ ok: true });
    });

    api.post(uploadPath, requireRole('admin'), requireBookForUpload, identifyUpload, transferSlot, async (req, res) => {
      const title = field(req.body?.title, 120);
      const total = req.body?.parts;
      if (!title || !Number.isInteger(total) || total < 1 || total > partsLimit) {
        return res.status(400).json({ error: 'Invalid chapter title or PDF part count.' });
      }
      const { id, owner, book } = req.upload;
      const parts = await query(`DELETE FROM cu_upload_parts
        WHERE upload_id = ? AND owner = ? AND book_id = ? AND expires_at > ?
        RETURNING part, payload`, id, owner, book, Date.now());
      parts.sort((a, b) => a.part - b.part);
      if (parts.length !== total || parts.some((row, index) => row.part !== index)) {
        return res.status(409).json({ error: 'The upload was incomplete. Please upload the PDF again.' });
      }
      const pdf = Buffer.concat(parts.map(row => storage.decrypt(partLabel(req.upload, row.part), row.payload)));
      return saveChapter(req, res, title, pdf);
    });
  }

  api.get('/chapters/:id', requireRole('library'), transferSlot, async (req, res) => {
    const guide = starterChapter(req.params.id);
    if (guide) {
      downloadHeaders(res, guide.title);
      return guide.writeTo(res);
    }
    const [chapter] = await query('SELECT title, object_key FROM chapters WHERE id = ?', req.params.id);
    if (!chapter) return res.status(404).json({ error: 'Chapter not found.' });
    try {
      if (!storage) throw new Error('Storage is unconfigured.');
      const pdf = await storage.get(chapter.object_key);
      downloadHeaders(res, chapter.title);
      res.flushHeaders();
      Readable.from((function* chunks() {
        for (let offset = 0; offset < pdf.length; offset += 64 * 1024) yield pdf.subarray(offset, offset + 64 * 1024);
      })()).pipe(res);
    } catch (error) {
      console.error('Chapter download failed', { name: error.name, status: error.$metadata?.httpStatusCode });
      res.status(502).json({ error: 'The PDF is temporarily unavailable.' });
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((req, res, next) => {
    res.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  app.use(express.static(resolve(root, 'dist'), { index: false }));
  app.get(['/', '/admin'], (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!existsSync(resolve(root, 'dist/index.html'))) return res.status(503).send('Build the client with npm run build.');
    res.sendFile(resolve(root, 'dist/index.html'));
  });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'The PDF exceeds 24 MiB.' : 'Invalid upload.' });
    }
    const status = error.status === 400 || error.status === 413 ? error.status : 500;
    if (status === 500) console.error('Request failed', { name: error.name });
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Try again.' : 'Invalid request.' });
  });

  return { app, close: db.close };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { app, close } = await createApp();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = app.listen(port, host, () => console.log(`CU Library listening on ${host}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => close()));
  }
}
