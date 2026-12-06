'use client';

// app/help/page.jsx
// In-app Help / FAQ. Content comes from config/helpContent.js.

import { createContext, useContext, useMemo, useState } from 'react';
import { HELP_SECTIONS, SUPPORT_CONTACT } from '@/config/helpContent';
import * as AppShellModule from '@/components/AppShell';
import styles from './help.module.css';

// AppShell exposes SessionContext. If it is not exported under that name in
// your build, this falls back to an empty context and the admin section is
// shown to everyone with an "Admin only" badge (nothing breaks).
const FallbackSessionContext = createContext(null);
const SessionContext = AppShellModule.SessionContext || FallbackSessionContext;

function textOf(item) {
  return [item.q, ...(item.a || []), ...(item.steps || []), item.tip || ''].join(' ').toLowerCase();
}

function FaqItem({ item, forceOpen }) {
  return (
    <details className={styles.item} open={forceOpen || undefined} id={item.id}>
      <summary className={styles.question}>{item.q}</summary>
      <div className={styles.answer}>
        {(item.a || []).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {item.steps?.length > 0 && (
          <ol className={styles.steps}>
            {item.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        )}
        {item.tip && <p className={styles.tip}>{item.tip}</p>}
        {item.screenshot?.src && (
          <figure className={styles.figure}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.screenshot.src} alt={item.screenshot.alt || ''} loading="lazy" />
            {item.screenshot.caption && <figcaption>{item.screenshot.caption}</figcaption>}
          </figure>
        )}
      </div>
    </details>
  );
}

export default function HelpPage() {
  const session = useContext(SessionContext);
  const role = session?.member?.role ?? session?.role ?? null;
  const roleKnown = role === 'admin' || role === 'member';
  const isAdmin = role === 'admin';

  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const sections = useMemo(() => {
    return HELP_SECTIONS.filter((s) => !(s.adminOnly && roleKnown && !isAdmin))
      .map((s) => ({
        ...s,
        items: q ? s.items.filter((it) => textOf(it).includes(q)) : s.items,
      }))
      .filter((s) => s.items.length > 0);
  }, [q, roleKnown, isAdmin]);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>Help</h1>
        <p>Answers for recording expenses, reconciling your bank statement and using the assistant.</p>
        <label className={styles.searchLabel} htmlFor="help-search">
          Search help
        </label>
        <input
          id="help-search"
          type="search"
          className={styles.search}
          placeholder="For example: delete, statement, API key"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>

      {!q && (
        <nav className={styles.toc} aria-label="Help topics">
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.title}
            </a>
          ))}
        </nav>
      )}

      {sections.length === 0 && (
        <p className={styles.empty}>
          Nothing matches “{query}”. Try a shorter word, or ask the assistant.
        </p>
      )}

      {sections.map((s) => (
        <section key={s.id} id={s.id} className={styles.section} aria-labelledby={`${s.id}-h`}>
          <h2 id={`${s.id}-h`}>
            {s.title}
            {s.adminOnly && !roleKnown && <span className={styles.badge}>Admin only</span>}
          </h2>
          {s.items.map((it) => (
            <FaqItem key={it.id} item={it} forceOpen={Boolean(q)} />
          ))}
        </section>
      ))}

      {SUPPORT_CONTACT && (
        <footer className={styles.footer}>
          <h2>Still stuck?</h2>
          <p>{SUPPORT_CONTACT}</p>
        </footer>
      )}
    </main>
  );
}
