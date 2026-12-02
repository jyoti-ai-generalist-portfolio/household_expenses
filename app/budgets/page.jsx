//app/budgets/page.jsx

'use client';

import { cloneElement, useCallback, useEffect, useMemo, useState } from 'react';
import PageHeader from '@/components/PageHeader';
import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton } from '@/components/ui';
import { formatINR } from '@/lib/masterData';
import '../planner.css';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const keyOf = (r) => `${r.category}||${r.sub_category || ''}`;

// Adapter for the render-prop <Field>: passes id / aria props to a single control element.
function F({ label, hint, error, children }) {
  return <Field label={label} hint={hint} error={error}>{(a) => cloneElement(children, a)}</Field>;
}

// Same pattern as the “More details” toggle in ExpenseForm.
function Disclosure({ summary, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{summary}</button>
      {open && <div className="disclosure-body">{children}</div>}
    </div>
  );
}

const numeric = (v) => v.replace(/[^0-9.]/g, '');

// ---------------------------------------------------------------- small pieces
function UtilBar({ pct, label }) {
  const p = pct == null ? 0 : pct;
  const tone = p > 100 ? 'over' : p >= 80 ? 'warn' : '';
  return (
    <div className="pl-bar-row">
      <div className={`pl-bar ${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(Math.round(p), 100)}>
        <span style={{ width: `${Math.min(p, 100)}%` }} />
      </div>
      <span className="pl-pct">{pct == null ? '—' : `${Math.round(p)}%`}</span>
    </div>
  );
}

function MonthlyChart({ monthly }) {
  const W = 360, H = 190, padL = 38, padB = 22, padT = 10;
  const budget = monthly[0]?.budget || 0;
  const max = Math.max(budget, ...monthly.map((m) => m.actual), 1) * 1.1;
  const bw = (W - padL - 8) / 12;
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const short = (v) => (v >= 100000 ? `${round2(v / 100000)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : Math.round(v));
  return (
    <svg className="pl-chart" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Monthly actual spend against a monthly budget of ${formatINR(budget)}`}>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - 4} y1={y(max * t / 1.1)} y2={y(max * t / 1.1)} stroke="currentColor" opacity="0.15" />
          <text x={padL - 4} y={y(max * t / 1.1) + 3} textAnchor="end">{short(max * t / 1.1)}</text>
        </g>
      ))}
      {monthly.map((m, i) => (
        <g key={m.month}>
          <rect x={padL + i * bw + 3} y={y(m.actual)} width={bw - 6} height={Math.max(0, H - padB - y(m.actual))}
            rx="2" fill={m.actual > budget ? '#b42318' : '#1b6e46'}>
            <title>{`Month ${m.month}: ${formatINR(m.actual)}`}</title>
          </rect>
          <text x={padL + i * bw + bw / 2} y={H - 6} textAnchor="middle">{MONTHS[i]}</text>
        </g>
      ))}
      <line x1={padL} x2={W - 4} y1={y(budget)} y2={y(budget)} stroke="currentColor" strokeDasharray="4 3" strokeWidth="1.5" />
      <text x={W - 4} y={y(budget) - 3} textAnchor="end">Budget / month</text>
    </svg>
  );
}

// ---------------------------------------------------------------- budget line with inline editing
function BudgetLine({ row, showActual, onCommit }) {
  const [editing, setEditing] = useState(false);
  const [annual, setAnnual] = useState('');
  const [monthly, setMonthly] = useState('');
  const [busy, setBusy] = useState(false);

  const start = () => { setAnnual(String(row.annual_budget_inr)); setMonthly(String(round2(row.annual_budget_inr / 12))); setEditing(true); };
  const onAnnual = (raw) => { const v = numeric(raw); setAnnual(v); setMonthly(v === '' ? '' : String(round2(Number(v) / 12))); };
  const onMonthly = (raw) => { const v = numeric(raw); setMonthly(v); setAnnual(v === '' ? '' : String(round2(Number(v) * 12))); };
  const valid = annual !== '' && Number(annual) >= 0;

  async function save() {
    setBusy(true);
    const ok = await onCommit({ ...row, annual_budget_inr: round2(Number(annual)), monthly_budget_inr: round2(Number(annual) / 12) });
    setBusy(false);
    if (ok) setEditing(false);
  }

  const label = row.sub_category || 'Category level';
  return (
    <div className="pl-line">
      <div className="pl-line-head">
        <strong className="pl-wrap">{label}</strong>
        {!editing ? <Button variant="secondary" onClick={start} aria-label={`Edit budget for ${label}`}>Edit</Button> : null}
      </div>

      {editing ? (
        <>
          <div className="pl-edit">
            <F label="Annual (₹)">
              <Input type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" value={annual} onChange={(e) => onAnnual(e.target.value)} />
            </F>
            <F label="Monthly (₹)">
              <Input type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" value={monthly} onChange={(e) => onMonthly(e.target.value)} />
            </F>
          </div>
          <div className="pl-btn-row">
            <Button onClick={save} disabled={!valid || busy}>{busy ? 'Saving…' : 'Save'}</Button>
            <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <>
          <div className="pl-line-nums">
            <span>Annual {formatINR(row.annual_budget_inr)}</span>
            <span>Monthly {formatINR(round2(row.annual_budget_inr / 12))}</span>
            {showActual ? <span>Actual {formatINR(row.actual_inr)}</span> : null}
            {showActual ? <span>Left {formatINR(row.remaining_inr)}</span> : null}
          </div>
          {showActual ? <UtilBar pct={row.utilization_pct} label={`${label} utilisation`} /> : null}
          {row.notes ? <small className="pl-wrap">{row.notes}</small> : null}
        </>
      )}
    </div>
  );
}

function CategoryList({ rows, showActual, onCommit }) {
  const [open, setOpen] = useState({});
  const groups = useMemo(() => {
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.category)) m.set(r.category, { category: r.category, rows: [], annual: 0, actual: 0 });
      const g = m.get(r.category);
      g.rows.push(r);
      g.annual += Number(r.annual_budget_inr) || 0;
      g.actual += Number(r.actual_inr) || 0;
    }
    return [...m.values()]
      .map((g) => ({ ...g, pct: g.annual > 0 ? (g.actual / g.annual) * 100 : null, rows: [...g.rows].sort((a, b) => b.annual_budget_inr - a.annual_budget_inr) }))
      .sort((a, b) => b.annual - a.annual);
  }, [rows]);

  return (
    <div className="pl-page">
      {groups.map((g) => {
        const isOpen = !!open[g.category];
        return (
          <section key={g.category} className="pl-cat">
            <button type="button" className="pl-cat-head" aria-expanded={isOpen}
              onClick={() => setOpen((p) => ({ ...p, [g.category]: !p[g.category] }))}>
              <span className="pl-cat-name pl-wrap">{g.category}</span>
              <span aria-hidden="true">{isOpen ? '▲' : '▼'}</span>
              <span className="pl-cat-nums">
                Budget {formatINR(round2(g.annual))}{showActual ? ` · Actual ${formatINR(round2(g.actual))}` : ''}
              </span>
              {showActual ? <div style={{ gridColumn: '1 / -1' }}><UtilBar pct={g.pct} label={`${g.category} utilisation`} /></div> : null}
            </button>
            {isOpen ? (
              <div className="pl-cat-body">
                {g.rows.map((r) => <BudgetLine key={keyOf(r)} row={r} showActual={showActual} onCommit={onCommit} />)}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- page
export default function BudgetsPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear());
  const [tab, setTab] = useState('actuals');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // generate / draft state
  const [file, setFile] = useState(null);
  const [growth, setGrowth] = useState('5');
  const [baselineYear, setBaselineYear] = useState('');
  const [monthsCovered, setMonthsCovered] = useState('');
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState(null);
  const [savingDraft, setSavingDraft] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const res = await fetch(`/api/v1/budgets?year=${year}`);
    const body = await res.json().catch(() => ({}));
    if (res.ok) setData(body); else setError(body.error || 'Could not load budget.');
    setLoading(false);
  }, [year]);
  useEffect(() => { load(); }, [load]);

  const years = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];

  async function saveRows(rows, replace = false) {
    const res = await fetch('/api/v1/budgets', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year, rows, replace }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error || (body.errors || []).join(' ') || 'Save failed.'); return false; }
    return true;
  }

  async function commitSavedRow(row) {
    setError(''); setNotice('');
    const ok = await saveRows([row]);
    if (ok) { setNotice(`Saved ${row.sub_category || row.category}.`); load(); }
    return ok;
  }

  async function generate(e) {
    e.preventDefault();
    if (!file) return setError('Choose an .xlsx or .csv file first.');
    setGenerating(true); setError(''); setNotice('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('budget_year', String(year));
    fd.append('growth_pct', growth);
    if (baselineYear) fd.append('baseline_year', baselineYear);
    if (monthsCovered) fd.append('months_covered', monthsCovered);
    const res = await fetch('/api/v1/budgets/generate', { method: 'POST', body: fd });
    const body = await res.json().catch(() => ({}));
    setGenerating(false);
    if (!res.ok) return setError(body.error || 'Could not generate a draft.');
    setDraft(body);
  }

  function commitDraftRow(row) {
    setDraft((d) => ({ ...d, rows: d.rows.map((r) => (keyOf(r) === keyOf(row) ? row : r)) }));
    return Promise.resolve(true);
  }

  async function saveDraft() {
    if (data?.has_budget && !window.confirm(`A ${year} budget already exists. Replace it with this draft?`)) return;
    setSavingDraft(true); setError('');
    const ok = await saveRows(draft.rows, true);
    setSavingDraft(false);
    if (ok) { setDraft(null); setFile(null); setNotice(`${year} budget saved.`); setTab('actuals'); load(); }
  }

  const draftTotal = draft ? round2(draft.rows.reduce((s, r) => s + Number(r.annual_budget_inr), 0)) : 0;

  return (
    <div className="pl-page">
      <PageHeader title="Budget Planner" subtitle="Generate next year's budget from last year's spend, then track it against actuals." />

      <div className="pl-filters">
        <F label="Budget year">
          <Select value={String(year)} onChange={(e) => { setYear(Number(e.target.value)); setDraft(null); }} options={years.map(String)} />
        </F>
      </div>

      <div className="pl-tabs" role="group" aria-label="Budget views">
        <button type="button" aria-pressed={tab === 'actuals'} onClick={() => setTab('actuals')}>Budget vs Actual</button>
        <button type="button" aria-pressed={tab === 'generate'} onClick={() => setTab('generate')}>Generate budget</button>
      </div>

      <div aria-live="polite">
        {notice ? <Alert tone="success" onClose={() => setNotice('')}>{notice}</Alert> : null}
        {error ? <Alert tone="error" onClose={() => setError('')}>{error}</Alert> : null}
      </div>

      {tab === 'actuals' ? (
        loading ? <div className="pl-stats"><Skeleton h={64} /><Skeleton h={64} /><Skeleton h={64} /></div> : data ? (
          <>
            <div className="pl-stats">
              <div className="pl-stat"><div className="pl-stat-label">Annual budget</div><div className="pl-stat-value">{formatINR(data.totals.annual_budget_inr)}</div></div>
              <div className="pl-stat"><div className="pl-stat-label">Actual so far</div><div className="pl-stat-value">{formatINR(data.totals.actual_inr)}</div></div>
              <div className="pl-stat"><div className="pl-stat-label">Remaining</div><div className="pl-stat-value">{formatINR(data.totals.remaining_inr)}</div></div>
              <div className="pl-stat">
                <div className="pl-stat-label">Utilisation</div>
                <UtilBar pct={data.totals.utilization_pct} label="Overall utilisation" />
              </div>
            </div>

            {!data.has_budget ? (
              <Card>
                <p>No {year} budget yet. Showing actuals only.</p>
                <Button onClick={() => setTab('generate')}>Generate from last year’s sheet</Button>
              </Card>
            ) : null}

            <Card title="Monthly spend vs budget">
              <MonthlyChart monthly={data.monthly} />
            </Card>

            <CategoryList rows={data.rows} showActual onCommit={commitSavedRow} />
          </>
        ) : null
      ) : (
        <div className="pl-page">
          <Card>
            <form className="pl-upload" onSubmit={generate}>
              <F label="Prior-year expense file (.xlsx or .csv)">
                <Input type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </F>
              <div className="grid-2">
                <F label="Growth / inflation %">
                  <Input type="text" inputMode="decimal" value={growth} onChange={(e) => setGrowth(e.target.value.replace(/[^0-9.\-]/g, ""))} />
                </F>
                <F label="Baseline year (optional)">
                  <Input type="text" inputMode="numeric" maxLength={4} placeholder={String(year - 1)} value={baselineYear} onChange={(e) => setBaselineYear(e.target.value.replace(/\D/g, ""))} />
                </F>
                <F label="Months of data (optional)">
                  <Input type="text" inputMode="numeric" maxLength={2} placeholder="Auto" value={monthsCovered} onChange={(e) => setMonthsCovered(e.target.value.replace(/\D/g, ""))} />
                </F>
              </div>
              <div className="pl-btn-row">
                <Button type="submit" disabled={generating || !file}>{generating ? 'Reading file…' : `Generate ${year} draft`}</Button>
              </div>
            </form>
          </Card>

          {draft ? (
            <>
              <div className="pl-stats">
                <div className="pl-stat"><div className="pl-stat-label">Draft {draft.budget_year} budget</div><div className="pl-stat-value">{formatINR(draftTotal)}</div></div>
                <div className="pl-stat"><div className="pl-stat-label">Per month</div><div className="pl-stat-value">{formatINR(round2(draftTotal / 12))}</div></div>
                <div className="pl-stat"><div className="pl-stat-label">Based on</div><div className="pl-stat-value">{draft.summary.baseline_year} · {draft.summary.months_covered} mo</div></div>
              </div>

              {draft.warnings.length ? (
                <Disclosure summary={`${draft.warnings.length} warning(s)`}>
                  <ul>{draft.warnings.map((w, i) => <li key={i} className="pl-wrap">{w}</li>)}</ul>
                </Disclosure>
              ) : null}
              {draft.one_off_excluded.length ? (
                <Disclosure summary={`Excluded from run-rate (${draft.one_off_excluded.length} largest)`}>
                  <ul>
                    {draft.one_off_excluded.map((o, i) => (
                      <li key={i} className="pl-wrap">{o.date} · {o.merchant || o.sub_category} · {formatINR(o.amount)} <Badge>{o.reason}</Badge></li>
                    ))}
                  </ul>
                </Disclosure>
              ) : null}

              <p>Tap a category, then <strong>Edit</strong> any line to adjust it before saving.</p>
              <CategoryList rows={draft.rows} showActual={false} onCommit={commitDraftRow} />

              <div className="form-actions pl-btn-row">
                <Button onClick={saveDraft} disabled={savingDraft}>{savingDraft ? 'Saving…' : `Save ${year} budget`}</Button>
                <Button variant="secondary" onClick={() => setDraft(null)}>Discard draft</Button>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
