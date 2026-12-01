import { Activity as ActivityIcon, FileCode2, Rss, ScanText, Settings as SettingsIcon } from 'lucide-react';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/geist';
import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ApiError, LOCKED_EVENT, useAsync } from './api.ts';
import { Activity } from './pages/Activity.tsx';
import { FeedDetail } from './pages/FeedDetail.tsx';
import { Feeds } from './pages/Feeds.tsx';
import { Rules } from './pages/Rules.tsx';
import { Settings } from './pages/Settings.tsx';
import { Tester } from './pages/Tester.tsx';
import { Footer } from './components/Footer.tsx';
import { Logo } from './components/Logo.tsx';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { Link, usePath } from './router.tsx';
import { Toaster } from './toast.tsx';
import './styles.css';

const NAV = [
  { href: '/', label: 'Feeds', icon: Rss, match: (p: string) => p === '/' || p.startsWith('/feeds') },
  { href: '/activity', label: 'Activity', icon: ActivityIcon, match: (p: string) => p === '/activity' },
  { href: '/test', label: 'Test a page', icon: ScanText, match: (p: string) => p === '/test' },
  { href: '/rules', label: 'Site rules', icon: FileCode2, match: (p: string) => p === '/rules' },
  { href: '/settings', label: 'Settings', icon: SettingsIcon, match: (p: string) => p === '/settings' },
];

function Page({ path }: { path: string }) {
  const feed = /^\/feeds\/(\d+)/.exec(path);
  if (feed) return <FeedDetail id={feed[1]} />;
  if (path === '/activity') return <Activity />;
  if (path === '/test') return <Tester />;
  if (path === '/rules') return <Rules />;
  if (path === '/settings') return <Settings />;
  return <Feeds />;
}

function KeyGate({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      localStorage.setItem('unabridged:key', key);
    } catch {
      /* storage blocked; the key only lasts for this page load */
    }
    onDone();
  };
  return (
    <section className="page narrow">
      <h1>Enter the API key</h1>
      <p className="lede">This server has API_KEY set. Enter the same value to open the dashboard.</p>
      <form className="url-form" onSubmit={submit}>
        <input type="password" aria-label="API key" value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="button button-primary">
          Open dashboard
        </button>
      </form>
    </section>
  );
}

function App() {
  const path = usePath();
  const [attempt, setAttempt] = useState(0);
  // Probe once per key attempt: a 401 means this server has API_KEY set and the stored key is wrong.
  const { data: locked } = useAsync(`auth-${attempt}`, () =>
    api('/stats').then(
      () => false,
      (error: unknown) => error instanceof ApiError && error.status === 401,
    ),
  );
  // A key that worked can stop working (changed on the server, or cleared), so any 401 locks again.
  const [lockedLater, setLockedLater] = useState(false);
  useEffect(() => {
    const lock = () => setLockedLater(true);
    window.addEventListener(LOCKED_EVENT, lock);
    return () => window.removeEventListener(LOCKED_EVENT, lock);
  }, []);
  const unlock = () => {
    setLockedLater(false);
    setAttempt((n) => n + 1);
  };

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="masthead">
        <Link href="/" className="wordmark" aria-label="Unabridged home">
          <Logo />
          Unabridged
        </Link>
        <nav aria-label="Main">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} aria-current={item.match(path) ? 'page' : undefined}>
              <item.icon aria-hidden size={16} />
              {item.label}
            </Link>
          ))}
        </nav>
        <ThemeToggle />
      </header>
      <main id="main">
        {locked || lockedLater ? (
          <KeyGate onDone={unlock} />
        ) : locked === null ? (
          // Pages wait for the probe, so they do not send requests that get a 401.
          <p className="page muted">Loading…</p>
        ) : (
          <Page path={path} />
        )}
      </main>
      <Footer />
      <Toaster />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
