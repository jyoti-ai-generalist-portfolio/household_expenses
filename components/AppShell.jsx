'use client';

// Add this import at the top of components/AppShell.jsx:
import { SettingsProvider } from '@/components/SettingsProvider'
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Receipt, Repeat, PiggyBank, Landmark, Sparkles, MoreHorizontal, UserCircle, Wallet } from 'lucide-react';
import { NAV_ITEMS } from '@/lib/masterData';
import { createClient } from '@/lib/supabase/client';
import { Button, Skeleton, Modal } from '@/components/ui';
import { ChatProvider } from '@/components/chat/ChatProvider';
import ChatLauncher from '@/components/chat/ChatLauncher';

const ICONS = { LayoutDashboard, Receipt, Repeat, PiggyBank, Landmark, Sparkles };
const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);

const isActive = (pathname, href) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

function SignIn({ notice }) {
  const [busy, setBusy] = useState(false);
  const signIn = async () => {
    setBusy(true);
    await createClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  };
  return (
    <main className="gate">
      <div className="gate-card">
        <div className="brand brand-lg"><Wallet size={28} aria-hidden="true" /><span>Household Ledger</span></div>
        <h1>Sign in to your household</h1>
        <p className="muted">Only Google accounts on the household allowlist can open this app.</p>
        {notice && <p className="field-error" role="alert">{notice}</p>}
        <Button onClick={signIn} loading={busy} size="lg" className="btn-block">Continue with Google</Button>
      </div>
    </main>
  );
}

function Blocked({ email, onSignOut }) {
  return (
    <main className="gate">
      <div className="gate-card" role="alert">
        <h1>This account doesn’t have access</h1>
        <p className="muted">
          {email ? <><strong>{email}</strong> isn’t on the household allowlist.</> : 'This Google account isn’t on the household allowlist.'}{' '}
          Ask an admin to add it, or sign in with a different account.
        </p>
        <Button variant="secondary" onClick={onSignOut} size="lg" className="btn-block">Sign out</Button>
      </div>
    </main>
  );
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const [state, setState] = useState({ status: 'loading' });
  const [moreOpen, setMoreOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/auth/session', { cache: 'no-store' });
      const body = await res.json();
      if (res.ok) {
        setState({
          status: 'ready',
          ...body,
          isAdmin: body.member?.role === 'admin',
        });
      } else if (res.status === 403) {
        setState({ status: 'blocked', email: body.email });
      } else {
        setState({ status: 'signed-out' });
      }
    } catch {
      setState({ status: 'signed-out', notice: 'Couldn’t reach the server. Check your connection and retry.' });
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => setMoreOpen(false), [pathname]);

  const signOut = async () => {
    await createClient().auth.signOut();
    setState({ status: 'signed-out' });
  };

  if (state.status === 'loading') {
    return <div className="boot" aria-busy="true"><Skeleton h={28} w={180} /><Skeleton h={120} /><Skeleton h={120} /></div>;
  }
  if (state.status === 'signed-out') return <SignIn notice={state.notice} />;
  if (state.status === 'blocked') return <Blocked email={state.email} onSignOut={signOut} />;

  const bottom = NAV_ITEMS.filter((n) => n.mobile === 'bottom');
  const more = NAV_ITEMS.filter((n) => n.mobile === 'more');
  const moreActive = more.some((n) => isActive(pathname, n.href)) || pathname.startsWith('/account');
  const current = NAV_ITEMS.find((n) => isActive(pathname, n.href));

  return (
    <SettingsProvider>
      <SessionContext.Provider value={{ ...state, signOut }}>
        <ChatProvider>
          <div className="shell">
            <aside className="sidebar" aria-label="Primary">
              <div className="brand"><Wallet size={22} aria-hidden="true" /><span className="brand-text">Household Ledger</span></div>
              <nav>
                {NAV_ITEMS.map(({ key, label, href, icon }) => {
                  const Icon = ICONS[icon];
                  return (
                    <Link key={key} href={href} className="nav-link" aria-current={isActive(pathname, href) ? 'page' : undefined} title={label}>
                      <Icon size={20} aria-hidden="true" /><span className="nav-label">{label}</span>
                    </Link>
                  );
                })}
              </nav>
              <Link
                href="/account"
                className="nav-link nav-account"
                aria-current={pathname.startsWith('/account') ? 'page' : undefined}
                title={state.isAdmin ? 'Account & Admin' : 'Account'}
              >
                <UserCircle size={20} aria-hidden="true" />
                <span className="nav-label">
                  {state.member?.display_name ?? 'Account'}
                  {state.isAdmin ? ' (Admin)' : ''}
                </span>
              </Link>
            </aside>

            <div className="main-col">
              <header className="topbar">
                <div className="brand">
                  <Wallet size={20} aria-hidden="true" />
                  <span>{current?.label ?? (state.isAdmin ? 'Account & Admin' : 'Account')}</span>
                </div>
              </header>
              <main className="page" id="main">{children}</main>
            </div>

            <nav className="bottomnav" aria-label="Primary">
              {bottom.map(({ key, label, href, icon }) => {
                const Icon = ICONS[icon];
                return (
                  <Link key={key} href={href} className="bn-link" aria-current={isActive(pathname, href) ? 'page' : undefined}>
                    <Icon size={22} aria-hidden="true" /><span>{label.replace('Daily ', '')}</span>
                  </Link>
                );
              })}
              <button type="button" className="bn-link" aria-current={moreActive ? 'page' : undefined} aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
                <MoreHorizontal size={22} aria-hidden="true" /><span>More</span>
              </button>
            </nav>

            {moreOpen && (
              <Modal title="More" onClose={() => setMoreOpen(false)}>
                <ul className="more-list">
                  {more.map(({ key, label, href, icon }) => {
                    const Icon = ICONS[icon];
                    return <li key={key}><Link href={href} className="more-link"><Icon size={20} aria-hidden="true" />{label}</Link></li>;
                  })}
                  <li>
                    <Link href="/account" className="more-link">
                      <UserCircle size={20} aria-hidden="true" />
                      {state.isAdmin ? 'Account & Admin' : 'Account'}
                    </Link>
                  </li>
                </ul>
              </Modal>
            )}
          </div>
          <ChatLauncher />
        </ChatProvider>
      </SessionContext.Provider>
    </SettingsProvider>
  );
}
