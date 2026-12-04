'use client';
// components/chat/AiUsageDashboard.jsx
// Administrator-only Household AI Usage Dashboard.
// Displays:
// - Monthly KPI summary (Total tokens, AI requests, Input/Output tokens, Direct DB 0-token savings)
// - Actual (provider-reported) vs Estimated token counts (NO assumed monetary cost calculations)
// - Usage by provider (visual horizontal bars with % share) & by provider/model
// - Usage by household member & Chat-wise usage breakdown
// - Daily usage trends
// - Failed requests and fallback frequency
// - Monthly usage comparison
// - Downloadable CSV reports (metadata only; zero chat text, zero email PII)

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, Download, RefreshCw, ShieldCheck, AlertTriangle, Database, Sparkles, Lock,
} from 'lucide-react';
import { useSession } from '@/components/AppShell';
import { Card, Badge, Button, Alert, Skeleton, EmptyState } from '@/components/ui';

const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const CSV_SECTIONS = [
  { value: 'attempts', label: 'All API & DB Attempts (CSV)' },
  { value: 'daily', label: 'Daily Usage Trends (CSV)' },
  { value: 'members', label: 'By Household Member (CSV)' },
  { value: 'models', label: 'By Provider & Model (CSV)' },
  { value: 'chats', label: 'By Chat Session (CSV)' },
  { value: 'monthly', label: 'Monthly Comparison (CSV)' },
];

function formatCompact(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 10_000) return `${(num / 1_000).toFixed(1)}K`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(2)}K`;
  return num.toLocaleString('en-IN');
}

function formatExact(n) {
  return (Number(n) || 0).toLocaleString('en-IN');
}

function formatMonthLabel(ym) {
  if (!ym || ym === 'all') return 'All Time';
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_LONG[m - 1]} ${y}`;
}

function recentMonthOptions(count = 12) {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' });
  const [cy, cm] = fmt.format(now).split('-').map(Number);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const t = cy * 12 + (cm - 1) - i;
    const y = Math.floor(t / 12);
    const m = (t % 12) + 1;
    const value = `${y}-${String(m).padStart(2, '0')}`;
    out.push({ value, label: formatMonthLabel(value) });
  }
  out.push({ value: 'all', label: 'All Time' });
  return out;
}

function shortDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export default function AiUsageDashboard() {
  const session = useSession();
  const isAdmin = Boolean(session?.isAdmin);

  const monthOptions = useMemo(() => recentMonthOptions(12), []);
  const [selectedMonth, setSelectedMonth] = useState(() => monthOptions[0].value);
  const [csvSection, setCsvSection] = useState('attempts');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const fetchUsage = useCallback(async (month) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/chat/usage?month=${encodeURIComponent(month)}&months=6`, {
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.error || 'Could not load AI usage analytics.');
        setData(null);
        return;
      }
      setData(body);
    } catch {
      setError('Network error while loading AI usage analytics.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) fetchUsage(selectedMonth);
    else setLoading(false);
  }, [isAdmin, selectedMonth, fetchUsage]);

  const handleCsvDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const url = `/api/v1/chat/usage?month=${encodeURIComponent(selectedMonth)}&format=csv&section=${encodeURIComponent(csvSection)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body?.error || 'CSV export failed.');
        return;
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `ai-usage-${selectedMonth}-${csvSection}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch {
      setError('Could not download CSV report.');
    } finally {
      setDownloading(false);
    }
  };

  if (!isAdmin) {
    return (
      <Card>
        <div className="usage-restricted">
          <Lock size={24} aria-hidden="true" />
          <h2>Administrator Access Required</h2>
          <p className="muted">
            Aggregate household AI usage statistics are visible only to authorised household
            administrators. Individual members do not have access to other members&apos; usage.
          </p>
        </div>
      </Card>
    );
  }

  const summary = data?.summary;
  const maxDailyTokens = Math.max(...(data?.dailyTrends || []).map((d) => d.totalTokens || 0), 1);
  const maxDailyTurns = Math.max(...(data?.dailyTrends || []).map((d) => d.totalTurns || 0), 1);
  const maxMonthlyTokens = Math.max(...(data?.monthlyComparison || []).map((m) => m.totalTokens || 0), 1);

  return (
    <div className="usage-dashboard">
      {/* Header & Period / CSV Controls */}
      <Card>
        <div className="usage-head">
          <div>
            <div className="usage-title-row">
              <BarChart3 size={20} aria-hidden="true" />
              <h1>AI Usage Dashboard</h1>
              <Badge tone="info">{selectedMonth === 'all' ? 'All Time' : 'Monthly'}</Badge>
              <Badge tone="success">Admin</Badge>
            </div>
            <p className="usage-period-heading">{formatMonthLabel(selectedMonth)}</p>
          </div>

          <div className="usage-controls">
            <label className="sr-only" htmlFor="usage-month-select">Usage period</label>
            <select
              id="usage-month-select"
              className="control select usage-select"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            >
              {monthOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>

            <Button
              variant="secondary"
              onClick={() => fetchUsage(selectedMonth)}
              disabled={loading}
              aria-label="Refresh analytics"
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        <div className="usage-export-bar">
          <div className="usage-privacy-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              Metadata only: prompts, responses, and personal info are never stored. Token counts
              prefer provider-reported values; no assumed costs are calculated.
            </span>
          </div>
          <div className="usage-export-actions">
            <label className="sr-only" htmlFor="usage-csv-section">CSV report type</label>
            <select
              id="usage-csv-section"
              className="control select usage-select"
              value={csvSection}
              onChange={(e) => setCsvSection(e.target.value)}
            >
              {CSV_SECTIONS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <Button onClick={handleCsvDownload} loading={downloading} disabled={loading}>
              <Download size={16} aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      {loading ? (
        <div className="usage-loading">
          <Skeleton h={120} />
          <Skeleton h={180} />
          <Skeleton h={180} />
        </div>
      ) : !summary || (summary.totalUserTurns === 0 && summary.totalLlmAttempts === 0) ? (
        <Card>
          <EmptyState
            title={`No assistant usage in ${formatMonthLabel(selectedMonth)}`}
            text="Once household members ask questions in the AI Assistant, direct DB queries and LLM token usage will appear here."
          />
        </Card>
      ) : (
        <>
          {/* Core KPIs (matches sample dashboard layout: 2-col mobile, 4-col desktop) */}
          <div className="usage-kpi-grid">
            <Card className="usage-kpi-card">
              <span className="usage-kpi-label">Total tokens</span>
              <strong className="usage-kpi-val" title={`${formatExact(summary.totalTokens)} tokens`}>
                {formatCompact(summary.totalTokens)}
              </strong>
              <span className="small muted">
                Actual: {formatCompact(summary.providerReportedTokens)}
                {summary.estimatedTokens > 0 ? ` · Est: ${formatCompact(summary.estimatedTokens)}` : ' (100% provider)'}
              </span>
            </Card>

            <Card className="usage-kpi-card">
              <span className="usage-kpi-label">AI requests</span>
              <strong className="usage-kpi-val">{formatExact(summary.successfulLlmRequests)}</strong>
              <span className="small muted">
                {formatExact(summary.totalLlmAttempts)} attempts · {formatExact(summary.totalChats)} chats
              </span>
            </Card>

            <Card className="usage-kpi-card">
              <span className="usage-kpi-label">Input tokens</span>
              <strong className="usage-kpi-val" title={`${formatExact(summary.inputTokens)} input tokens`}>
                {formatCompact(summary.inputTokens)}
              </strong>
              <span className="small muted">Prompt context + history</span>
            </Card>

            <Card className="usage-kpi-card">
              <span className="usage-kpi-label">Output tokens</span>
              <strong className="usage-kpi-val" title={`${formatExact(summary.outputTokens)} output tokens`}>
                {formatCompact(summary.outputTokens)}
              </strong>
              <span className="small muted">Assistant completions</span>
            </Card>
          </div>

          {/* Direct DB Zero-LLM Savings & Reliability Strip */}
          <div className="usage-subkpi-grid">
            <Card className="usage-subkpi">
              <div className="usage-subkpi-head">
                <Database size={16} aria-hidden="true" />
                <span>Direct DB Queries (0 tokens)</span>
              </div>
              <div className="usage-subkpi-val">
                <strong>{formatExact(summary.dbQueryCount)}</strong>
                <Badge tone="success">{summary.dbResolutionRatePct}% zero-LLM</Badge>
              </div>
            </Card>

            <Card className="usage-subkpi">
              <div className="usage-subkpi-head">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>Failed Attempts &amp; Fallbacks</span>
              </div>
              <div className="usage-subkpi-val">
                <strong>{formatExact(data.failures.totalFailedAttempts)}</strong>
                <Badge tone={data.failures.totalFailedAttempts > 0 ? 'warning' : 'success'}>
                  {data.failures.failureRatePct}% fail · {formatExact(data.failures.totalFallbackAttempts)} fallbacks
                </Badge>
              </div>
            </Card>
          </div>

          {/* Usage by Provider (horizontal progress bars matching sample image) */}
          <Card>
            <div className="card-head">
              <h2>Usage by provider</h2>
              <span className="small muted">LLM token share</span>
            </div>
            {data.byProvider.length === 0 ? (
              <p className="muted small">All requests in this period were answered by Direct DB Queries (0 LLM tokens).</p>
            ) : (
              <div className="usage-provider-bars">
                {data.byProvider.map((p) => (
                  <div className="usage-bar-row" key={p.provider}>
                    <div className="usage-bar-meta">
                      <span className="usage-bar-name">{p.label}</span>
                      <span className="usage-bar-stat">
                        {formatCompact(p.totalTokens)} ({p.tokenSharePct}%)
                        <span className="muted"> · {formatExact(p.requests)} ok{p.failed ? `, ${p.failed} failed` : ''}</span>
                      </span>
                    </div>
                    <div className="usage-progress-track" role="progressbar" aria-valuenow={p.tokenSharePct} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.label} token share`}>
                      <div className="usage-progress-fill" style={{ width: `${Math.max(p.tokenSharePct, p.totalTokens > 0 ? 2 : 0)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Usage by Household Member */}
          <Card>
            <div className="card-head">
              <h2>Usage by household member</h2>
              <span className="small muted">{data.byMember.length} active</span>
            </div>

            <div className="usage-cards-mobile">
              {data.byMember.map((u) => (
                <div className="usage-record-card" key={u.memberId}>
                  <div className="usage-record-top">
                    <strong>{u.memberLabel}</strong>
                    <span className="usage-tokens-pill">{formatCompact(u.totalTokens)} tokens</span>
                  </div>
                  <div className="usage-record-meta">
                    <span>Chats: <strong>{formatExact(u.totalChats)}</strong></span>
                    <span>DB (0 tok): <strong>{formatExact(u.dbQueryCount)}</strong></span>
                    <span>AI reqs: <strong>{formatExact(u.llmRequests)}</strong></span>
                    {u.failedAttempts > 0 && <span>Failed: <strong>{formatExact(u.failedAttempts)}</strong></span>}
                  </div>
                </div>
              ))}
            </div>

            <div className="usage-table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th className="num">Chats</th>
                    <th className="num">DB Queries (0 tok)</th>
                    <th className="num">AI Requests</th>
                    <th className="num">Input</th>
                    <th className="num">Output</th>
                    <th className="num">Total Tokens</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byMember.map((u) => (
                    <tr key={u.memberId}>
                      <td className="cell-strong">{u.memberLabel}</td>
                      <td className="num">{formatExact(u.totalChats)}</td>
                      <td className="num">{formatExact(u.dbQueryCount)}</td>
                      <td className="num">{formatExact(u.llmRequests)}</td>
                      <td className="num">{formatCompact(u.inputTokens)}</td>
                      <td className="num">{formatCompact(u.outputTokens)}</td>
                      <td className="num cell-strong" title={formatExact(u.totalTokens)}>{formatCompact(u.totalTokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Usage by AI Provider and Model (including Direct DB Query & DB Fallback) */}
          <Card>
            <div className="card-head">
              <h2>Usage by AI provider &amp; model</h2>
              <span className="small muted">Every API attempt counted</span>
            </div>

            <div className="usage-cards-mobile">
              {data.byModel.map((m, idx) => (
                <div className="usage-record-card" key={`${m.provider || m.responseSource}-${m.model}-${idx}`}>
                  <div className="usage-record-top">
                    <div>
                      <strong>{m.providerLabel}</strong>
                      <div className="small muted">{m.model}</div>
                    </div>
                    <Badge tone={m.responseSource === 'db_query' ? 'success' : m.responseSource === 'db_fallback' ? 'warning' : 'info'}>
                      {m.totalTokens !== null ? `${formatCompact(m.totalTokens)} tok` : '0 LLM tok'}
                    </Badge>
                  </div>
                  <div className="usage-record-meta">
                    <span>Attempts: <strong>{formatExact(m.attempts)}</strong></span>
                    <span>OK: <strong>{formatExact(m.succeeded)}</strong></span>
                    <span>Failed: <strong>{formatExact(m.failed)}</strong></span>
                    <span>Fallbacks: <strong>{formatExact(m.fallbackAttempts)}</strong></span>
                    {m.avgLatencyMs !== null && <span>Avg: <strong>{m.avgLatencyMs}ms</strong></span>}
                  </div>
                </div>
              ))}
            </div>

            <div className="usage-table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Provider / Source</th>
                    <th>Model</th>
                    <th className="num">Attempts</th>
                    <th className="num">OK</th>
                    <th className="num">Failed</th>
                    <th className="num">Fallbacks</th>
                    <th className="num">Tokens</th>
                    <th className="num">Avg Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byModel.map((m, idx) => (
                    <tr key={`${m.provider || m.responseSource}-${m.model}-${idx}`}>
                      <td className="cell-strong">
                        {m.responseSource === 'llm' ? <Sparkles size={14} className="inline-ico" aria-hidden="true" /> : <Database size={14} className="inline-ico" aria-hidden="true" />}
                        {m.providerLabel}
                      </td>
                      <td><code>{m.model}</code></td>
                      <td className="num">{formatExact(m.attempts)}</td>
                      <td className="num">{formatExact(m.succeeded)}</td>
                      <td className="num">{formatExact(m.failed)}</td>
                      <td className="num">{formatExact(m.fallbackAttempts)}</td>
                      <td className="num cell-strong">
                        {m.totalTokens !== null ? formatCompact(m.totalTokens) : <span className="muted">DB (0)</span>}
                      </td>
                      <td className="num">{m.avgLatencyMs !== null ? `${m.avgLatencyMs} ms` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Daily Usage Trends */}
          <Card>
            <div className="card-head">
              <h2>Daily usage trends</h2>
              <span className="small muted">IST calendar days</span>
            </div>
            {data.dailyTrends.length === 0 ? (
              <p className="muted small">No daily records for this period.</p>
            ) : (
              <div className="usage-trend-list" role="list">
                {data.dailyTrends.map((d) => {
                  const pct = d.totalTokens > 0
                    ? Math.max(4, Math.round((d.totalTokens / maxDailyTokens) * 100))
                    : Math.max(4, Math.round((d.totalTurns / maxDailyTurns) * 35));
                  return (
                    <div className="usage-trend-row" role="listitem" key={d.date}>
                      <span className="usage-trend-date">{d.date.slice(5)}</span>
                      <div className="usage-trend-bar-wrap" title={`${d.date}: ${formatExact(d.totalTokens)} tokens, ${d.llmRequests} AI, ${d.dbQueryCount} DB`}>
                        <div
                          className={`usage-trend-bar${d.totalTokens === 0 ? ' is-db-only' : ''}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="usage-trend-nums">
                        <strong>{d.totalTokens > 0 ? `${formatCompact(d.totalTokens)} tok` : '0 tok'}</strong>
                        <span className="muted"> · {d.llmRequests} AI / {d.dbQueryCount} DB</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Failed Requests & Fallback Frequency */}
          <Card>
            <div className="card-head">
              <h2>Failed requests &amp; fallback frequency</h2>
              <Badge tone={data.failures.totalFailedAttempts > 0 ? 'warning' : 'success'}>
                {data.failures.fallbackRatePct}% fallback rate
              </Badge>
            </div>
            <div className="usage-fail-summary">
              <div><span className="small muted">Failed LLM attempts</span><strong>{formatExact(data.failures.totalFailedAttempts)}</strong></div>
              <div><span className="small muted">LLM-to-LLM failovers</span><strong>{formatExact(data.failures.llmFailoverAttempts)}</strong></div>
              <div><span className="small muted">DB fallbacks (both busy)</span><strong>{formatExact(data.failures.dbFallbackCount)}</strong></div>
              <div><span className="small muted">LLM failure rate</span><strong>{data.failures.failureRatePct}%</strong></div>
            </div>

            {data.failures.byReason.length > 0 && (
              <div className="usage-reason-list">
                {data.failures.byReason.map((f, i) => (
                  <div className="usage-reason-item" key={i}>
                    <span>
                      <strong>{f.providerLabel}</strong> · <code>{f.model}</code>
                    </span>
                    <span className="usage-reason-right">
                      <Badge tone="danger">{f.errorKind}{f.httpStatus ? ` (${f.httpStatus})` : ''}</Badge>
                      <strong>{formatExact(f.count)}×</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Monthly Usage Comparison */}
          <Card>
            <div className="card-head">
              <h2>Monthly usage comparison</h2>
              <span className="small muted">Last {data.compareMonths || 6} months</span>
            </div>

            <div className="usage-cards-mobile">
              {data.monthlyComparison.map((m) => (
                <div className="usage-record-card" key={m.month}>
                  <div className="usage-record-top">
                    <strong>{formatMonthLabel(m.month)}</strong>
                    <span className="usage-tokens-pill">{formatCompact(m.totalTokens)} tokens</span>
                  </div>
                  <div className="usage-record-meta">
                    <span>AI: <strong>{formatExact(m.llmRequests)}</strong></span>
                    <span>DB: <strong>{formatExact(m.dbQueryCount)}</strong></span>
                    <span>Failed: <strong>{formatExact(m.failedAttempts)}</strong></span>
                    <span>Fallbacks: <strong>{formatExact(m.fallbackAttempts)}</strong></span>
                  </div>
                  <div className="usage-progress-track" aria-hidden="true">
                    <div
                      className="usage-progress-fill"
                      style={{ width: `${Math.max(m.totalTokens > 0 ? 3 : 0, Math.round((m.totalTokens / maxMonthlyTokens) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="usage-table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Chats</th>
                    <th className="num">DB Queries</th>
                    <th className="num">AI Requests</th>
                    <th className="num">Failed</th>
                    <th className="num">Fallbacks</th>
                    <th className="num">Input</th>
                    <th className="num">Output</th>
                    <th className="num">Total Tokens</th>
                  </tr>
                </thead>
                <tbody>
                  {data.monthlyComparison.map((m) => (
                    <tr key={m.month}>
                      <td className="cell-strong">{formatMonthLabel(m.month)}</td>
                      <td className="num">{formatExact(m.totalChats)}</td>
                      <td className="num">{formatExact(m.dbQueryCount)}</td>
                      <td className="num">{formatExact(m.llmRequests)}</td>
                      <td className="num">{formatExact(m.failedAttempts)}</td>
                      <td className="num">{formatExact(m.fallbackAttempts)}</td>
                      <td className="num">{formatCompact(m.inputTokens)}</td>
                      <td className="num">{formatCompact(m.outputTokens)}</td>
                      <td className="num cell-strong">{formatCompact(m.totalTokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Chat-Wise Usage Breakdown (Zero Chat Text Stored) */}
          <Card>
            <div className="card-head">
              <h2>Chat-wise usage</h2>
              <span className="small muted">Latest {data.byChat.length} sessions · No chat content stored</span>
            </div>

            <div className="usage-cards-mobile">
              {data.byChat.map((c) => (
                <div className="usage-record-card" key={c.chatId}>
                  <div className="usage-record-top">
                    <div>
                      <strong>{c.memberLabel}</strong>
                      <div className="small muted">Chat <code>{String(c.chatId).slice(0, 8)}</code> · {shortDateTime(c.lastActivityAt)}</div>
                    </div>
                    <Badge tone={c.totalTokens > 0 ? 'info' : 'success'}>
                      {c.totalTokens > 0 ? `${formatCompact(c.totalTokens)} tok` : 'DB only (0)'}
                    </Badge>
                  </div>
                  <div className="usage-record-meta">
                    <span>Turns: <strong>{c.totalTurns}</strong></span>
                    <span>DB: <strong>{c.dbQueryCount}</strong></span>
                    <span>AI: <strong>{c.llmRequests}</strong></span>
                    {c.modelsUsed.length > 0 && (
                      <span>Models: <strong>{c.modelsUsed.map((x) => x.model).join(', ')}</strong></span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="usage-table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Chat ID</th>
                    <th>Member</th>
                    <th className="num">Turns</th>
                    <th className="num">DB (0 tok)</th>
                    <th className="num">AI</th>
                    <th>Models Used</th>
                    <th className="num">Tokens</th>
                    <th>Last Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byChat.map((c) => (
                    <tr key={c.chatId}>
                      <td><code>{String(c.chatId).slice(0, 8)}</code></td>
                      <td className="cell-strong">{c.memberLabel}</td>
                      <td className="num">{c.totalTurns}</td>
                      <td className="num">{c.dbQueryCount}</td>
                      <td className="num">{c.llmRequests}</td>
                      <td>
                        {c.modelsUsed.length > 0
                          ? c.modelsUsed.map((x) => x.model).join(', ')
                          : <span className="muted">Direct DB Query</span>}
                      </td>
                      <td className="num cell-strong">
                        {c.totalTokens > 0 ? formatCompact(c.totalTokens) : <span className="muted">0</span>}
                      </td>
                      <td className="small muted nowrap">{shortDateTime(c.lastActivityAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
