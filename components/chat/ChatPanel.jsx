'use client';
// The conversation UI. Used in two places: the floating widget (variant="widget")
// and the full /assistant page (variant="page"). Both share one conversation via useChat().

import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, Trash2, X } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { formatINR } from '@/lib/masterData';
import { useChat } from './ChatProvider';

const QUICK_PROMPTS = [
  'How much did I spend this month?',
  'Spend by category this month',
  'Budget remaining this year',
  'List my active subscriptions',
  'Top 5 expenses this month',
  'Month-wise spend this year',
  'Why is my spending higher than last month?',
  'Where can I cut costs?',
];

const REASONS = { rate_limited: 'rate limited', timeout: 'timed out', unavailable: 'unavailable', auth: 'key rejected', network: 'network error', empty: 'empty reply', error: 'error' };

/* ── tiny safe formatter: **bold** and "- " bullets (React escapes everything else) ── */
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.length > 4 && p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p);
}
function RichText({ text }) {
  const blocks = [];
  let list = null;
  String(text).split('\n').forEach((line) => {
    const m = line.match(/^\s*[-*•]\s+(.*)$/);
    if (m) { if (!list) { list = []; blocks.push({ ul: list }); } list.push(m[1]); }
    else { list = null; if (line.trim()) blocks.push({ p: line }); }
  });
  return blocks.map((b, i) => b.ul
    ? <ul key={i}>{b.ul.map((li, j) => <li key={j}>{inline(li)}</li>)}</ul>
    : <p key={i}>{inline(b.p)}</p>);
}

/* ── structured results ── */
function fmt(value, type) {
  if (value === null || value === undefined || value === '') return '—';
  if (type === 'inr') return formatINR(value);
  if (type === 'pct') return `${value}%`;
  if (type === 'date') return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (type === 'number') return Number(value).toLocaleString('en-IN');
  return String(value);
}

function SnapTable({ table }) {
  const cols = table.columns;
  const rows = table.rows.slice(0, 15);
  const barKey = table.bar;
  const max = barKey ? Math.max(...rows.map((r) => Number(r[barKey]) || 0), 1) : 0;
  const stacked = cols.length > 3; // wide tables become cards on every screen size
  return (
    <div className="chat-table" role="group" aria-label={table.title || 'Results'}>
      {table.title && <div className="chat-table-title">{table.title}</div>}
      {rows.map((r, i) => (
        <div key={i} className={`chat-row${stacked ? ' is-card' : ''}`}>
          {barKey && <span className="chat-bar" style={{ width: `${Math.max(2, ((Number(r[barKey]) || 0) / max) * 100)}%` }} aria-hidden="true" />}
          {stacked ? (
            <>
              <div className="chat-row-head"><span className="chat-cell-name">{fmt(r[cols[0].key], cols[0].type)}</span><span className="chat-cell-val">{fmt(r[cols[cols.length - 1].key], cols[cols.length - 1].type)}</span></div>
              <dl className="chat-row-meta">
                {cols.slice(1, -1).map((c) => <div key={c.key}><dt>{c.label}</dt><dd>{fmt(r[c.key], c.type)}</dd></div>)}
              </dl>
            </>
          ) : cols.map((c, ci) => (
            <span key={c.key} className={ci === 0 ? 'chat-cell-name' : 'chat-cell-val'} title={ci > 0 ? c.label : undefined}>{fmt(r[c.key], c.type)}</span>
          ))}
        </div>
      ))}
      {table.rows.length > rows.length && <div className="chat-table-more">+{table.rows.length - rows.length} more</div>}
    </div>
  );
}

function Snapshot({ data }) {
  if (!data || (!data.kpis?.length && !data.tables?.length)) return null;
  return (
    <div className="chat-snap">
      {data.kpis?.length > 0 && (
        <div className="chat-kpis">
          {data.kpis.map((k) => <div key={k.label} className="chat-kpi"><span>{k.label}</span><strong>{fmt(k.value, k.type)}</strong></div>)}
        </div>
      )}
      {data.tables?.map((t, i) => <SnapTable key={i} table={t} />)}
    </div>
  );
}

function RouteBadge({ meta }) {
  if (!meta?.routeUsed) return null;
  const fo = meta.failover;
  let tone = 'info', text;
  switch (meta.routeUsed) {
    case 'direct': tone = 'success'; text = 'Direct DB Query (0 LLM tokens)'; break;
    case 'llm1': text = `Free LLM #1 · ${meta.modelUsed}`; break;
    case 'llm2': text = `Free LLM #2 · ${meta.modelUsed}`; break;
    default: tone = 'warning'; text = 'Database summary · AI models unavailable';
  }
  if (fo?.triggered && meta.routeUsed.startsWith('llm')) {
    tone = 'warning';
    text += ` · failover from ${fo.from === 'llm1' ? '#1' : '#2'} (${REASONS[fo.reason] || 'error'})`;
  }
  return <div className="chat-meta"><Badge tone={tone}>{text}</Badge></div>;
}

function Message({ m }) {
  if (m.role === 'user') return <div className="chat-msg is-user"><div className="chat-bubble">{m.content}</div></div>;
  return (
    <div className="chat-msg is-bot">
      <div className={`chat-bubble${m.error ? ' is-error' : ''}`}>
        <RichText text={m.content} />
        <Snapshot data={m.snapshot} />
      </div>
      <RouteBadge meta={m.meta} />
    </div>
  );
}

export default function ChatPanel({ variant = 'page', onClose, inputRef }) {
  const { messages, loading, send, clear } = useChat();
  const [draft, setDraft] = useState('');
  const endRef = useRef(null);
  const localRef = useRef(null);
  const taRef = inputRef || localRef;
  const coarse = useRef(false);

  useEffect(() => { coarse.current = window.matchMedia?.('(pointer: coarse)').matches ?? false; }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages, loading]);

  const resize = () => {
    const el = taRef.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };
  useEffect(resize, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (text) => {
    const t = (text ?? draft).trim();
    if (!t || loading) return;
    setDraft('');
    send(t);
  };
  const onKeyDown = (e) => {
    // Desktop: Enter sends, Shift+Enter = newline. Touch devices: Enter = newline, use the send button.
    if (e.key === 'Enter' && !e.shiftKey && !coarse.current && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  };

  return (
    <section className={`chat chat--${variant}`} aria-label="AI assistant">
      <header className="chat-head">
        <Sparkles size={18} aria-hidden="true" />
        <h2>Ledger Assistant</h2>
        <span className="chat-head-spacer" />
        {messages.length > 0 && <button type="button" className="chat-icon-btn" onClick={clear} aria-label="Clear conversation"><Trash2 size={18} /></button>}
        {onClose && <button type="button" className="chat-icon-btn" onClick={onClose} aria-label="Close assistant"><X size={20} /></button>}
      </header>

      <div className="chat-scroll" role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && (
          <div className="chat-empty">
            <Sparkles size={28} aria-hidden="true" />
            <p><strong>Ask about your household spending.</strong></p>
            <p>Simple questions are answered instantly from your data. Open-ended ones use a free AI model.</p>
          </div>
        )}
        {messages.map((m) => <Message key={m.id} m={m} />)}
        {loading && (
          <div className="chat-msg is-bot" aria-label="Assistant is thinking">
            <div className="chat-bubble chat-typing"><span /><span /><span /></div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="chat-foot">
        <div className="chat-chips" aria-label="Suggested questions">
          {QUICK_PROMPTS.map((p) => <button key={p} type="button" className="chat-chip" disabled={loading} onClick={() => submit(p)}>{p}</button>)}
        </div>
        <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label htmlFor={`chat-input-${variant}`} className="sr-only">Message</label>
          <textarea id={`chat-input-${variant}`} ref={taRef} rows={1} value={draft} maxLength={1000}
            onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
            placeholder="Ask about your spending…" enterKeyHint="send" autoComplete="off" />
          <Button type="submit" icon={Send} className="chat-send" aria-label="Send message" disabled={!draft.trim() || loading} />
        </form>
      </div>
    </section>
  );
}
