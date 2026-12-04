'use client';
// components/chat/ChatPanel.jsx
// Mobile-first conversational UI shared by /assistant (variant="page") and floating widget.
// Features: horizontally scrollable quick prompts, unobtrusive route/model/token badge,
// responsive KPI/table/card snapshots, and bottom input safe with mobile keyboards.

import { useEffect, useRef, useState } from 'react';
import { Send, Trash2, Sparkles, Database, AlertTriangle, X } from 'lucide-react';
import { useChat } from '@/components/chat/ChatProvider';
import { formatINR } from '@/lib/masterData';

const QUICK_PROMPTS = [
  'How much did I spend this month?',
  'Spend by category this month',
  'Spend by property this year',
  'Spend by member this month',
  'List my active subscriptions',
  'Budget remaining this year',
  'Top 5 largest expenses this month',
  'Why was spending high recently?',
  'Where can I cut household costs?',
];

function formatCell(value, type) {
  if (value === null || value === undefined || value === '') return '—';
  if (type === 'inr') return formatINR(Number(value) || 0);
  if (type === 'pct') return `${Number(value).toFixed(1)}%`;
  if (type === 'number') return Number(value).toLocaleString('en-IN');
  return String(value);
}

function formatCompactTokens(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 10_000) return `${(num / 1_000).toFixed(1)}K`;
  return num.toLocaleString('en-IN');
}

/** Safe inline bold parser without dangerouslySetInnerHTML. */
function renderInline(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{part}</span>;
  });
}

function MessageText({ content }) {
  const lines = String(content || '').split('\n');
  const blocks = [];
  let bullets = [];

  const flushBullets = () => {
    if (!bullets.length) return;
    blocks.push(
      <ul className="chat-bullets" key={`b-${blocks.length}`}>
        {bullets.map((item, i) => (
          <li key={i}>{renderInline(item)}</li>
        ))}
      </ul>
    );
    bullets = [];
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushBullets();
      return;
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      bullets.push(trimmed.slice(2));
    } else {
      flushBullets();
      blocks.push(<p key={`p-${idx}`}>{renderInline(trimmed)}</p>);
    }
  });
  flushBullets();

  return <div className="chat-prose">{blocks}</div>;
}

function RouteBadge({ msg }) {
  if (!msg.routeUsed) return null;

  const isDirect = msg.routeUsed === 'direct' || msg.responseSource === 'db_query';
  const isFallback = msg.routeUsed === 'fallback' || msg.responseSource === 'db_fallback';
  const isFailover = Boolean(msg.failover?.triggered);
  const tokens = msg.usage?.totalTokens;
  const est = msg.usage?.tokenCountSource === 'estimated';

  if (isDirect) {
    return (
      <div className="chat-meta-row" aria-label="Answer source">
        <span className="chat-route-pill pill-db">
          <Database size={12} aria-hidden="true" />
          Direct DB Query (0 LLM tokens)
        </span>
      </div>
    );
  }

  if (isFallback) {
    return (
      <div className="chat-meta-row" aria-label="Answer source">
        <span className="chat-route-pill pill-warn">
          <AlertTriangle size={12} aria-hidden="true" />
          DB Fallback (0 LLM tokens)
        </span>
        {isFailover && msg.failover?.reason && (
          <span className="chat-meta-note">LLM unavailable ({msg.failover.reason})</span>
        )}
      </div>
    );
  }

  const tierLabel = msg.routeUsed === 'llm2' ? 'Free LLM #2' : 'Free LLM #1';
  return (
    <div className="chat-meta-row" aria-label="Answer source">
      <span className="chat-route-pill pill-llm">
        <Sparkles size={12} aria-hidden="true" />
        {tierLabel}
        {msg.modelUsed ? ` · ${msg.modelUsed}` : ''}
      </span>
      {isFailover && (
        <span className="chat-route-pill pill-warn">
          Failover{msg.failover?.from ? ` from ${msg.failover.from}` : ''}
        </span>
      )}
      {Number.isFinite(Number(tokens)) && (
        <span className="chat-meta-note">
          {est ? '~' : ''}{formatCompactTokens(tokens)} tokens
        </span>
      )}
    </div>
  );
}

function DataSnapshot({ snapshot }) {
  if (!snapshot) return null;
  const kpis = Array.isArray(snapshot.kpis) ? snapshot.kpis : [];
  const tables = Array.isArray(snapshot.tables) ? snapshot.tables : [];
  if (!kpis.length && !tables.length) return null;

  return (
    <div className="chat-snapshot">
      {snapshot.title && <div className="chat-snap-title">{snapshot.title}</div>}

      {kpis.length > 0 && (
        <div className="chat-kpi-grid">
          {kpis.map((k, idx) => (
            <div className="chat-kpi" key={idx}>
              <span className="chat-kpi-label">{k.label}</span>
              <span className="chat-kpi-value">{formatCell(k.value, k.type)}</span>
            </div>
          ))}
        </div>
      )}

      {tables.map((t, tIdx) => {
        const rows = Array.isArray(t.rows) ? t.rows : [];
        const cols = Array.isArray(t.columns) ? t.columns : [];
        if (!rows.length || !cols.length) return null;
        const maxBar = t.bar
          ? Math.max(...rows.map((r) => Number(r[t.bar]) || 0), 1)
          : 0;

        return (
          <div className="chat-snap-table-block" key={tIdx}>
            {t.title && <div className="chat-snap-subtitle">{t.title}</div>}

            {/* Mobile-first stacked cards (<768px) */}
            <div className="chat-snap-cards">
              {rows.map((row, rIdx) => {
                const primaryCol = cols[0];
                const amountCol = cols.find((c) => c.type === 'inr') || cols[cols.length - 1];
                const restCols = cols.filter((c) => c.key !== primaryCol.key && c.key !== amountCol?.key);
                const pct = t.bar ? Math.min(100, Math.round(((Number(row[t.bar]) || 0) / maxBar) * 100)) : 0;

                return (
                  <div className="chat-snap-card" key={rIdx}>
                    <div className="chat-snap-card-top">
                      <span className="chat-snap-card-name">{formatCell(row[primaryCol.key], primaryCol.type)}</span>
                      {amountCol && (
                        <span className="chat-snap-card-val">{formatCell(row[amountCol.key], amountCol.type)}</span>
                      )}
                    </div>
                    {restCols.length > 0 && (
                      <div className="chat-snap-card-meta">
                        {restCols.map((c) => (
                          <span key={c.key}>
                            {c.label}: <strong>{formatCell(row[c.key], c.type)}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                    {t.bar && (
                      <div className="chat-bar-track" aria-hidden="true">
                        <div className="chat-bar-fill" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Responsive desktop table (>=768px) */}
            <div className="chat-snap-table-wrap">
              <table className="chat-snap-table">
                <thead>
                  <tr>
                    {cols.map((c) => (
                      <th key={c.key} className={c.type === 'inr' || c.type === 'pct' || c.type === 'number' ? 'num' : ''}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {cols.map((c) => (
                        <td key={c.key} className={c.type === 'inr' || c.type === 'pct' || c.type === 'number' ? 'num' : ''}>
                          {formatCell(row[c.key], c.type)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function ChatPanel({ variant = 'page', onClose }) {
  const { messages, loading, send, clear } = useChat();
  const [input, setInput] = useState('');
  const listRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  const handleSubmit = (e) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setInput('');
    send(trimmed);
  };

  const handleKeyDown = (e) => {
    // Enter sends on desktop (non-touch / non-IME); Shift+Enter inserts newline.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <section
      className={`chat-panel chat-panel-${variant}`}
      aria-label="Household Finance AI Assistant"
    >
      <header className="chat-header">
        <div className="chat-header-title">
          <Sparkles size={18} aria-hidden="true" />
          <div>
            <h2>AI Financial Assistant</h2>
            <p className="muted small">Direct DB queries use 0 LLM tokens · Privacy-first</p>
          </div>
        </div>
        <div className="chat-header-actions">
          {messages.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              onClick={clear}
              aria-label="Start new chat"
              title="Start new chat"
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close assistant"
              title="Close"
            >
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Horizontally scrollable quick prompt chips */}
      <div className="chat-prompts-bar" role="region" aria-label="Suggested prompts">
        <div className="chat-prompts-scroll">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="chat-prompt-chip"
              disabled={loading}
              onClick={() => send(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable conversation transcript */}
      <div className="chat-messages" ref={listRef} role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="chat-welcome">
            <div className="chat-welcome-icon"><Sparkles size={24} aria-hidden="true" /></div>
            <h3>Ask anything about your household finances</h3>
            <p className="muted">
              Totals, category/member/property breakdowns, active subscriptions, and budget status
              run directly on your database with zero LLM tokens. Open-ended analysis automatically
              routes to free-tier AI models with failover.
            </p>
            <p className="small muted">
              Your conversation stays in memory only and is never stored in the database.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <article
              key={msg.id}
              className={`chat-msg chat-msg-${msg.role}${msg.error ? ' chat-msg-error' : ''}`}
            >
              <div className="chat-bubble">
                <MessageText content={msg.content} />
                {msg.dataSnapshot && <DataSnapshot snapshot={msg.dataSnapshot} />}
              </div>
              {msg.role === 'assistant' && !msg.error && <RouteBadge msg={msg} />}
            </article>
          ))
        )}

        {loading && (
          <div className="chat-msg chat-msg-assistant" aria-busy="true">
            <div className="chat-bubble chat-loading-bubble">
              <span className="chat-dots" aria-hidden="true">
                <span /><span /><span />
              </span>
              <span className="small muted">Analyzing your household ledger…</span>
            </div>
          </div>
        )}
      </div>

      {/* Keyboard-safe bottom composer */}
      <form className="chat-composer" onSubmit={handleSubmit}>
        <label htmlFor={`chat-input-${variant}`} className="sr-only">
          Ask a question about your household expenses
        </label>
        <textarea
          id={`chat-input-${variant}`}
          ref={textareaRef}
          className="chat-input"
          rows={1}
          maxLength={1000}
          placeholder="Ask about spending, budgets, subscriptions, or trends…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
          enterKeyHint="send"
        />
        <button
          type="submit"
          className="btn btn-primary chat-send-btn"
          disabled={loading || !input.trim()}
          aria-label="Send message"
        >
          <Send size={18} aria-hidden="true" />
          <span className="chat-send-label">Send</span>
        </button>
      </form>
    </section>
  );
}
