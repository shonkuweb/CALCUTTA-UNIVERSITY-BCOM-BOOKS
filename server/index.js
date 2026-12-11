import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { createStorage, maxPdfBytes } from './storage.js';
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

export async function createApp({ storage = createStorage() } = {}) {
  const { LIBRARY_PASSWORD, ADMIN_PASSWORD } = process.env;
  if (!LIBRARY_PASSWORD || !ADMIN_PASSWORD || LIBRARY_PASSWORD === ADMIN_PASSWORD ||
      [LIBRARY_PASSWORD, ADMIN_PASSWORD].some(value => value.length < 12 || Buffer.byteLength(value) > 512)) {
    throw new Error('Set distinct LIBRARY_PASSWORD and ADMIN_PASSWORD values, each at least 12 characters and at most 512 bytes.');
  }

  const [library, admin] = await Promise.all([configuredPassword(LIBRARY_PASSWORD), configuredPassword(ADMIN_PASSWORD)]);
  const passwords = { library, admin };
  const secure = process.env.COOKIE_SECURE !== 'false';
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_SINGLE_PROXY === 'true') app.set('trust proxy', 1);

  const dataDir = resolve(process.env.DATA_DIR || resolve(root, 'data'));
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(resolve(dataDir, 'library.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL, subject TEXT NOT NULL,
      semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8), description TEXT NOT NULL,
      color TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chapters (
      id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id), title TEXT NOT NULL,
      object_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chapters_by_book ON chapters(book_id, created_at);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, role TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_by_expiration ON sessions(expires_at);
  `);

  const bookById = db.prepare('SELECT id FROM books WHERE id = ?');
  const chapterById = db.prepare('SELECT title, object_key FROM chapters WHERE id = ?');
  const getSession = db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND role = ? AND expires_at > ?');
  const revoke = db.prepare('DELETE FROM sessions WHERE token_hash = ? AND role = ?');
  const issue = db.prepare('INSERT INTO sessions VALUES (?, ?, ?)');
  const prune = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const insertBook = db.prepare('INSERT INTO books VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const insertChapter = db.prepare('INSERT INTO chapters VALUES (?, ?, ?, ?, ?)');
  const books = db.prepare('SELECT id, title, author, subject, semester, description, color FROM books ORDER BY created_at DESC');
  const chapters = db.prepare('SELECT id, title FROM chapters WHERE book_id = ? ORDER BY created_at, rowid');

  function tokenFor(req, role) {
    for (const pair of (req.headers.cookie ?? '').split(';')) {
      const [name, token] = pair.trim().split('=');
      if (name === sessionCookie[role] && /^[a-f\d]{64}$/.test(token ?? '')) return token;
    }
    return null;
  }

  function signedIn(req, role) {
    const token = tokenFor(req, role);
    return Boolean(token && getSession.get(digest(token), role, Date.now()));
  }

  function requireRole(role) {
    return (req, res, next) => {
      if (!signedIn(req, role) && !(role === 'library' && signedIn(req, 'admin'))) {
        return res.status(401).json({ error: 'Unlock this area to continue.' });
      }
      next();
    };
  }

  function listBooks() {
    return books.all().map(book => ({ ...book, chapters: chapters.all(book.id) }));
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
  api.get('/session', (req, res) => res.json({ library: signedIn(req, 'library'), admin: signedIn(req, 'admin') }));

  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 12, skipSuccessfulRequests: true, standardHeaders: 'draft-8',
    legacyHeaders: false, message: { error: 'Too many attempts. Try again in 15 minutes.' },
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
    if (previous) revoke.run(digest(previous), role);
    prune.run(now);
    issue.run(digest(token), role, now + sessionLifetime[role]);
    res.cookie(sessionCookie[role], token, { ...cookieOptions, maxAge: sessionLifetime[role] }).json({ ok: true });
  });

  api.post('/logout/:role', roleParam, (req, res) => {
    const token = tokenFor(req, req.params.role);
    if (token) revoke.run(digest(token), req.params.role);
    res.clearCookie(sessionCookie[req.params.role], cookieOptions).json({ ok: true });
  });

  api.get('/books', requireRole('library'), (_req, res) => res.json([...listBooks(), ...starterBooks]));
  api.get('/admin/books', requireRole('admin'), (_req, res) => res.json({ books: listBooks(), storageReady: Boolean(storage) }));
  api.post('/admin/books', requireRole('admin'), (req, res) => {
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
    insertBook.run(id, title, author, subject, semester, description, color, Date.now());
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

  api.post('/admin/books/:id/chapters', requireRole('admin'), (req, res, next) => {
    if (!storage) return res.status(503).json({ error: 'R2 storage needs to be configured before uploading.' });
    if (!bookById.get(req.params.id)) return res.status(404).json({ error: 'Book not found.' });
    next();
  }, transferSlot, receivePdf, async (req, res) => {
    const title = field(req.body?.title, 120);
    const pdf = req.file?.buffer;
    if (!title || !pdf || !pdf.subarray(0, 9).toString('ascii').match(/^%PDF-\d\.\d[\r\n]/) ||
        !/%%EOF\s*$/.test(pdf.subarray(-1024).toString('latin1'))) {
      return res.status(400).json({ error: 'Enter a chapter title and upload a valid PDF.' });
    }
    const id = randomUUID();
    let key;
    try {
      key = await storage.put(id, pdf);
      insertChapter.run(id, req.params.id, title, key, Date.now());
    } catch (error) {
      if (key) await storage.remove(key).catch(() => console.error('Could not roll back an R2 upload.'));
      console.error('Chapter upload failed', { name: error.name, status: error.$metadata?.httpStatusCode });
      return res.status(502).json({ error: 'The chapter could not be saved. The PDF is still on your device.' });
    }
    res.status(201).json({ id, title });
  });

  api.get('/chapters/:id', requireRole('library'), transferSlot, async (req, res) => {
    const guide = starterChapter(req.params.id);
    if (guide) {
      downloadHeaders(res, guide.title);
      return guide.writeTo(res);
    }
    const chapter = chapterById.get(req.params.id);
    if (!chapter) return res.status(404).json({ error: 'Chapter not found.' });
    try {
      if (!storage) throw new Error('Storage is unconfigured.');
      const pdf = await storage.get(chapter.object_key);
      downloadHeaders(res, chapter.title);
      res.send(pdf);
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

  return { app, close: () => db.close() };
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
