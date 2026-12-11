import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronRight, CircleAlert,
  Eye, EyeOff, FileText, GraduationCap, KeyRound, LibraryBig, LockKeyhole, LogOut, Plus, Scale, Search, Upload, X,
  ChartNoAxesCombined, NotebookTabs } from 'lucide-react';
import '@fontsource-variable/dm-sans';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import ShelfScene from './ShelfScene.jsx';
import './style.css';

const assetIcons = { scales: Scale, chart: ChartNoAxesCombined, ledger: NotebookTabs };
const isAdmin = location.pathname === '/admin';

async function request(path, { body, method = 'GET' } = {}) {
  const headers = {};
  if (method !== 'GET') headers['X-CU-Request'] = '1';
  if (body instanceof Blob) {
    headers['Content-Type'] = 'application/octet-stream';
  } else if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(`/api${path}`, { method, headers, body });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

function Brand() {
  return <a className="brand" href="/">
    <span className="brand-mark"><BookOpen size={21} strokeWidth={1.65} /></span>
    <span>CU Library<small>THE COMMERCE COLLECTION</small></span>
  </a>;
}

function Header({ unlocked, onLogout }) {
  return <header className="header">
    <div className="wrap header-inner">
      <Brand />
      <nav aria-label="Main navigation">
        <a href="/" className={!isAdmin ? 'nav-active' : ''}>Library</a>
        <a href="/admin" className={isAdmin ? 'nav-active' : ''}><LockKeyhole size={14} /> Admin</a>
        {unlocked && <button className="nav-signout" onClick={onLogout} aria-label="Lock this area" title="Lock this area"><LogOut size={17} /></button>}
      </nav>
    </div>
  </header>;
}

function Hero({ gate = false, onVolume }) {
  return <section className={`hero ${gate ? 'hero-gate' : ''}`}>
    <div className="hero-copy">
      <div className="eyebrow"><GraduationCap size={17} /> UNIVERSITY OF CALCUTTA</div>
      <h1>The Commerce<br /><em>Collection.</em></h1>
      <p>A digital bookshelf for CU B.Com students. Find study guides and download PDFs, one chapter at a time.</p>
      {gate ? <a className="button secondary" href="#unlock">Unlock the library <ArrowDown size={16} /></a>
        : <a className="button primary" href="#shelf">Explore the shelf <ArrowDown size={16} /></a>}
    </div>
    <div className="hero-art">
      <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
      <ShelfScene onVolume={onVolume} />
      <div className="art-label"><LibraryBig size={14} /> {onVolume ? 'SELECT A BOOK' : 'THE VIRTUAL BOOKSHELF'}</div>
    </div>
  </section>;
}

function Notice({ text }) {
  return text && <p className="notice" role="alert"><CircleAlert size={17} /> {text}</p>;
}

function Gate({ onUnlock }) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const role = isAdmin ? 'admin' : 'library';

  async function unlock(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      await request(`/login/${role}`, { method: 'POST', body: { password } });
      onUnlock();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return <main id="main" className={`wrap ${isAdmin ? 'admin-gate' : ''}`}>
    {!isAdmin && <Hero gate />}
    <section className="gate-panel" id="unlock">
      <div className="gate-token"><KeyRound size={23} strokeWidth={1.6} /></div>
      <div className="gate-info">
        <h2>{isAdmin ? 'Admin access' : 'Unlock the library'}</h2>
        <p>{isAdmin ? 'Enter your admin password to manage the collection.' : 'Enter the library password to browse the collection and download chapters.'}</p>
        {isAdmin && <a className="text-link" href="/"><ArrowLeft size={15} /> Back to the library</a>}
      </div>
      <form onSubmit={unlock} className="gate-form">
        <label htmlFor="access-password">Access password</label>
        <div className="gate-input-row">
          <div className="password-input">
            <input id="access-password" required maxLength={512} autoComplete="current-password" type={visible ? 'text' : 'password'}
              placeholder="Enter your password" value={password} onChange={event => setPassword(event.target.value)} />
            <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          <button className="button primary" disabled={pending}>{pending ? 'Unlocking…' : 'Unlock'} <ArrowRight size={16} /></button>
        </div>
        <Notice text={error} />
      </form>
    </section>
  </main>;
}

function Cover({ book }) {
  const Icon = assetIcons[book.icon] || BookOpen;
  return <div className={`cover cover-${book.color}`} aria-hidden="true">
    <div className="cover-inlay">
      <span>THE COMMERCE COLLECTION</span>
      <Icon className="cover-icon" size={49} strokeWidth={1.05} />
      <strong>{book.title}</strong>
      <small>CU LIBRARY</small>
    </div>
  </div>;
}

function BookCard({ book, onOpen }) {
  return <button type="button" className="book-card" onClick={() => onOpen(book)}>
    <div className={`cover-slot slot-${book.color}`}><Cover book={book} /></div>
    <div className="book-meta">
      <div className="book-kicker">SEMESTER {book.semester}<span />{book.subject}</div>
      <h3>{book.title}</h3>
      <div className="book-bottom"><span><FileText size={14} /> {book.chapters.length} {book.chapters.length === 1 ? 'chapter' : 'chapters'}</span><ArrowUpRight size={17} /></div>
    </div>
  </button>;
}

function Chapters({ book, onClose }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog className="chapter-dialog" aria-labelledby="chapter-dialog-title" ref={dialog} onClose={onClose} onClick={event => {
    if (event.target === event.currentTarget) dialog.current.close();
  }}>
    <div className="dialog-inner">
      <button className="icon-button dialog-close" aria-label="Close" onClick={() => dialog.current.close()}><X size={21} /></button>
      <div className="dialog-head">
        <div className={`dialog-cover slot-${book.color}`}><Cover book={book} /></div>
        <div>
          <p className="eyebrow">SEMESTER {book.semester} · {book.subject}</p>
          <h2 id="chapter-dialog-title">{book.title}</h2>
          {book.author && <p>{book.author}</p>}
          {book.description && <p className="book-description">{book.description}</p>}
        </div>
      </div>
      <h3>Chapters</h3>
      {book.chapters.length ? <ul className="chapter-list">
        {book.chapters.map((chapter, index) => <li key={chapter.id}>
          <span className="chapter-index">{String(index + 1).padStart(2, '0')}</span>
          <span>{chapter.title}</span>
          <a href={`/api/chapters/${chapter.id}`} download aria-label={`Download ${chapter.title}`}><ArrowDownToLine size={17} /><span>PDF</span></a>
        </li>)}
      </ul> : <p className="muted">There are no chapters in this book yet.</p>}
    </div>
  </dialog>;
}

function Library() {
  const [books, setBooks] = useState(null);
  const [semester, setSemester] = useState(0);
  const [query, setQuery] = useState('');
  const [book, setBook] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    request('/books').then(setBooks).catch(failure => setError(failure.message));
  }, []);

  const visible = (books ?? []).filter(item => (!semester || item.semester === semester) &&
    `${item.title} ${item.author} ${item.subject}`.toLowerCase().includes(query.trim().toLowerCase()));
  const semesters = Array.from({ length: Math.max(6, ...(books ?? []).map(item => item.semester)) }, (_, index) => index + 1);

  return <main id="main" className="wrap">
    <Hero onVolume={books ? id => {
      const volume = books.find(item => item.id === id);
      if (volume) setBook(volume);
    } : undefined} />
    <section className="shelf" id="shelf">
      <div className="section-head">
        <div><p className="eyebrow"><BookOpen size={17} /> THE LIBRARY</p><h2>Browse the shelf</h2></div>
        <label className="search"><Search size={18} /><input aria-label="Search books" placeholder="Search books or subjects…" value={query} onChange={event => setQuery(event.target.value)} />
          {query && <button className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}><X size={16} /></button>}
        </label>
      </div>
      <div className="filters" aria-label="Filter by semester">
        <button type="button" aria-pressed={!semester} onClick={() => setSemester(0)}>All semesters</button>
        {semesters.map(value => <button type="button" key={value} aria-pressed={semester === value} onClick={() => setSemester(value)}>Semester {value}</button>)}
      </div>
      <Notice text={error} />
      {!error && (books === null ? <p role="status" className="empty">Loading the collection…</p>
        : visible.length ? <p className="results" aria-live="polite">{visible.length} {visible.length === 1 ? 'book' : 'books'}</p>
          : <p className="empty" role="status">No books match your search.</p>)}
      <div className="book-grid">
        {visible.map(item => <BookCard key={item.id} book={item} onOpen={setBook} />)}
      </div>
    </section>
    {book && <Chapters book={book} onClose={() => setBook(null)} />}
  </main>;
}

async function uploadChapter(bookId, data, { uploadPartBytes: partBytes, maxPdfBytes }) {
  if (!partBytes) return request(`/admin/books/${bookId}/chapters`, { method: 'POST', body: data });

  const pdf = data.get('pdf');
  if (pdf.size > maxPdfBytes) throw new Error('The PDF exceeds 24 MiB.');
  const parts = Math.ceil(pdf.size / partBytes);
  if (!parts) throw new Error('Choose a PDF that contains data.');
  const path = `/admin/books/${bookId}/uploads/${crypto.randomUUID()}`;
  for (let part = 0; part < parts; part += 1) {
    await request(`${path}/${part}`, { method: 'PUT', body: pdf.slice(part * partBytes, (part + 1) * partBytes) });
  }
  return request(path, { method: 'POST', body: { title: data.get('title'), parts } });
}

function Admin() {
  const [state, setState] = useState(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedBook = state?.books.find(book => book.id === selected);

  useEffect(() => {
    request('/admin/books').then(setState).catch(failure => setError(failure.message));
  }, []);

  async function submit(event, kind) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setMessage('');
    setBusy(true);
    try {
      if (kind === 'book') {
        const book = await request('/admin/books', { method: 'POST', body: Object.fromEntries(data) });
        setState(previous => ({ ...previous, books: [book, ...previous.books] }));
        setSelected(book.id);
        setMessage('Book added to the shelf.');
      } else {
        const chapter = await uploadChapter(selected, data, state);
        setState(previous => ({ ...previous, books: previous.books.map(book => book.id === selected
          ? { ...book, chapters: [...book.chapters, chapter] } : book) }));
        setMessage('Chapter uploaded to R2 and available in the library.');
      }
      form.reset();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <main id="main" className="wrap admin-main">
    <div className="admin-intro">
      <a className="text-link" href="/"><ArrowLeft size={15} /> Library</a>
      <h1>Manage the collection</h1>
      <p>Add a book, then upload the PDFs for its individual chapters.</p>
    </div>
    <Notice text={error} />
    {message && <p className="success" role="status">{message}</p>}
    {!state && !error && <p role="status">Loading books…</p>}
    {state && <div className="admin-grid">
      <section className="admin-card">
        <h2><Plus size={22} /> Add a book</h2>
        <form onSubmit={event => submit(event, 'book')} className="stack">
          <label>Book title<input name="title" required maxLength={120} /></label>
          <label>Author<input name="author" maxLength={100} /></label>
          <label>Subject<input name="subject" required maxLength={60} /></label>
          <div className="form-pair">
            <label>Semester<select name="semester">{Array.from({ length: 8 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}</select></label>
            <label>Cover colour<select name="color"><option value="green">Forest</option><option value="rust">Terracotta</option>
              <option value="blue">Ink</option><option value="gold">Ochre</option></select></label>
          </div>
          <label>Description<textarea name="description" maxLength={500} rows={3} /></label>
          <button className="button primary" disabled={busy}><Plus size={17} /> Add book</button>
        </form>
      </section>
      <section className="admin-card">
        <h2><Upload size={21} /> Upload a chapter</h2>
        {!state.storageReady && <Notice text="R2 storage is unconfigured. Uploads become available once R2 is set up on the server." />}
        <form onSubmit={event => submit(event, 'chapter')} className="stack">
          <label>Book<select value={selected} onChange={event => setSelected(event.target.value)} required disabled={busy}>
            <option value="">Choose a book</option>
            {state.books.map(book => <option key={book.id} value={book.id}>{book.title} · Semester {book.semester}</option>)}
          </select></label>
          <label>Chapter title<input name="title" required maxLength={120} /></label>
          <label>Chapter PDF<input name="pdf" type="file" accept=".pdf,application/pdf" required /><small>Maximum 24 MiB per chapter</small></label>
          <button className="button primary" disabled={busy || !selectedBook || !state.storageReady}><Upload size={17} /> {busy ? 'Saving…' : 'Upload PDF'}</button>
        </form>
        {selectedBook && <div className="existing-chapters">
          <h3>Uploaded chapters</h3>
          {selectedBook.chapters.length ? <ul>{selectedBook.chapters.map(chapter => <li key={chapter.id}>
            <a href={`/api/chapters/${chapter.id}`} download>{chapter.title} <ChevronRight size={14} /></a>
          </li>)}</ul> : <p>No chapters yet.</p>}
        </div>}
      </section>
    </div>}
  </main>;
}

function App() {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const role = isAdmin ? 'admin' : 'library';
  useEffect(() => { request('/session').then(setSession).catch(failure => setError(failure.message)); }, []);
  useEffect(() => { if (isAdmin) document.title = 'Admin · CU Library'; }, []);
  const unlocked = session?.[role] || (!isAdmin && session?.admin);
  async function logout() {
    try {
      const roles = !isAdmin && session.admin ? ['library', 'admin'] : [role];
      for (const area of roles) await request(`/logout/${area}`, { method: 'POST' });
      setSession(previous => ({ ...previous, ...Object.fromEntries(roles.map(area => [area, false])) }));
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (failure) { setError(failure.message); }
  }

  return <>
    <a href="#main" className="skip-link">Skip to content</a>
    <Header unlocked={unlocked} onLogout={logout} />
    {error && <div className="wrap"><Notice text={error} /></div>}
    {session ? unlocked ? isAdmin ? <Admin /> : <Library />
      : <Gate onUnlock={() => {
        setSession(previous => ({ ...previous, [role]: true }));
        window.scrollTo({ top: 0, behavior: 'instant' });
      }} /> : !error && <main className="wrap loading" id="main" role="status">Opening CU Library…</main>}
    <footer className="footer"><div className="wrap"><span><BookOpen size={17} /> CU Library</span><span>Independent study library for CU B.Com students</span></div></footer>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
