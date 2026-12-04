'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, EyeOff, Landmark, Search, ShieldAlert, Upload } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import { useSession } from '@/components/AppShell';
import { useSettings } from '@/components/SettingsProvider';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { formatINR } from '@/lib/masterData';
import { round2 } from '@/lib/budgetEngine';
import { validateExpense } from '@/lib/validateExpense';
import { todayLocal } from '@/components/ExpenseForm';

const TRANSFER_OR_SETTLEMENT_RE =
  /\b(transfer|neft|rtgs|imps|upi\s*transfer|cc\s*bill|card\s*bill|card\s*payment|credit\s*card\s*pay|statement\s*payment|auto\s*sweep|self\s*transfer)\b/i;

const SEPARATOR_ROW_RE = /^[\s,*.\-_=]+$/;

function parseAmount(raw) {
  if (raw == null) return NaN;
  const cleaned = String(raw).replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? round2(n) : NaN;
}

function normalizeDate(raw) {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy4 = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy4) {
    const day = dmy4[1].padStart(2, '0');
    const month = dmy4[2].padStart(2, '0');
    return `${dmy4[3]}-${month}-${day}`;
  }

  // Handle DD/MM/YY or DD-MM-YY (common in HDFC / Indian bank statements)
  const dmy2 = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/);
  if (dmy2) {
    const day = dmy2[1].padStart(2, '0');
    const month = dmy2[2].padStart(2, '0');
    const yearNum = Number(dmy2[3]);
    const fullYear = yearNum >= 70 ? `19${dmy2[3]}` : `20${dmy2[3]}`;
    return `${fullYear}-${month}-${day}`;
  }

  return null;
}

function extractMerchantName(narration) {
  const raw = String(narration ?? '').trim();
  if (!raw) return '';

  // 1. UPI format: UPI-<MERCHANT>-<VPA/MASKED>-<IFSC>-<RRN>-<REMARKS>
  if (/^UPI[-/]/i.test(raw)) {
    const parts = raw
      .slice(4)
      .split('-')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[0];
  }

  // 2. Slash-delimited bank transfers: MMT/IMPS/<ref>/<purpose>/<payee>/<ifsc> or BIL/INFT/<ref>/<note>/<payee>
  const slashMatch = raw.match(/^(?:MMT|BIL|INF|NEFT|RTGS)\/(?:IMPS|INFT|NEFT|RTGS|IFT)\/[^/]+\/(.+)$/i);
  if (slashMatch) {
    const segments = slashMatch[1]
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const nonCode = segments.filter(
      (s) => !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(s) && !/^[A-Z0-9]{12,}$/.test(s)
    );
    if (nonCode.length >= 2) return nonCode[nonCode.length - 1];
    if (nonCode.length === 1) return nonCode[0];
  }

  // 3. Hyphen-delimited IMPS format: IMPS-<RRN>-<NAME>-...
  if (/^IMPS[-/]/i.test(raw)) {
    const parts = raw
      .slice(5)
      .split('-')
      .map((p) => p.trim())
      .filter(Boolean);
    const candidate = /^\d+$/.test(parts[0] || '') ? parts[1] : parts[0];
    if (candidate) return candidate;
  }

  // 4. POS / Card format: POS <CARD> <MERCHANT>
  const posMatch = raw.match(/^POS\s+[\dX*]+\s+(.+)$/i);
  if (posMatch) return posMatch[1].trim();

  return raw.slice(0, 120);
}

function splitDelimitedLine(line) {
  const sep = line.includes('\t') ? '\t' : ',';
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectColumnMap(headerCols) {
  const norm = headerCols.map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''));

  // Prefer "transactiondate" / "txndate" over "valuedate" when both exist
  let dateIdx = norm.findIndex((c) => c === 'transactiondate' || c === 'txndate' || c === 'date');
  if (dateIdx === -1) {
    dateIdx = norm.findIndex((c) => c === 'valuedate');
  }

  const descIdx = norm.findIndex(
    (c) =>
      c.includes('transactionremarks') ||
      c.includes('narration') ||
      c.includes('description') ||
      c.includes('particulars') ||
      c.includes('merchant')
  );
  const withdrawalIdx = norm.findIndex(
    (c) => c.includes('withdrawal') || c.includes('debit') || c === 'dramt' || c === 'dr'
  );
  const depositIdx = norm.findIndex(
    (c) => c.includes('deposit') || c.includes('credit') || c === 'cramt' || c === 'cr'
  );
  const amountIdx = norm.findIndex((c) => c === 'amount' || c === 'amountinr' || c === 'txnamount');

  if (dateIdx !== -1 && (descIdx !== -1 || withdrawalIdx !== -1 || amountIdx !== -1)) {
    return {
      dateIdx,
      descIdx: descIdx !== -1 ? descIdx : 1,
      withdrawalIdx,
      depositIdx,
      amountIdx,
    };
  }
  return null;
}

function parseStatementText(text) {
  const rawLines = [];
  let current = '';
  let inQuotes = false;
  for (const ch of String(text ?? '')) {
    if (ch === '"') inQuotes = !inQuotes;
    if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (current.trim()) rawLines.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) rawLines.push(current.trim());

  let colMap = null;
  let stopParsing = false;
  const items = [];

  for (const line of rawLines) {
    if (SEPARATOR_ROW_RE.test(line)) continue;

    const cleanedForFooter = line.replace(/^,+/, '').trim();
    if (
      /^statement\s+summary/i.test(cleanedForFooter) ||
      /^legends\s+used\s+in\s+account\s+statement/i.test(cleanedForFooter) ||
      /^---\s*end\s+of\s+statement/i.test(cleanedForFooter)
    ) {
      stopParsing = true;
      break;
    }
    if (stopParsing) break;

    const cols = splitDelimitedLine(line);

    const detected = detectColumnMap(cols);
    if (detected) {
      colMap = detected;
      continue;
    }

    let txDate = null;
    let description = '';
    let withdrawalAmt = NaN;
    let depositAmt = NaN;

    if (colMap) {
      txDate = normalizeDate(cols[colMap.dateIdx]);
      if (!txDate) continue;

      description = cols[colMap.descIdx] || `Statement row ${items.length + 1}`;

      if (colMap.withdrawalIdx !== -1) {
        withdrawalAmt = parseAmount(cols[colMap.withdrawalIdx]);
        depositAmt = colMap.depositIdx !== -1 ? parseAmount(cols[colMap.depositIdx]) : NaN;
      } else if (colMap.amountIdx !== -1) {
        const amt = parseAmount(cols[colMap.amountIdx]);
        if (Number.isFinite(amt)) {
          withdrawalAmt = Math.abs(amt);
        }
      }
    } else if (cols.length >= 3) {
      txDate = normalizeDate(cols[0]);
      if (!txDate) continue;
      description = cols[1] || `Statement row ${items.length + 1}`;
      withdrawalAmt = parseAmount(cols[2]);
    } else {
      const amtMatch = line.match(/(?:₹|INR)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)\s*$/);
      if (!amtMatch) continue;
      txDate = todayLocal();
      withdrawalAmt = parseAmount(amtMatch[1]);
      description = line.slice(0, amtMatch.index).trim() || `Statement line ${items.length + 1}`;
    }

    const hasWithdrawal = Number.isFinite(withdrawalAmt) && withdrawalAmt > 0;
    const hasDeposit = Number.isFinite(depositAmt) && depositAmt > 0;

    if (!hasWithdrawal && !hasDeposit) continue;

    const amountInr = hasWithdrawal ? round2(withdrawalAmt) : round2(depositAmt);
    const merchant = extractMerchantName(description);
    const isDepositOnly = !hasWithdrawal && hasDeposit;
    const isNonExpense = isDepositOnly || TRANSFER_OR_SETTLEMENT_RE.test(description);

    items.push({
      id: `stmt-${items.length + 1}`,
      date: txDate,
      description,
      merchant,
      amount_inr: amountInr,
      entry_type: isDepositOnly ? 'deposit' : 'withdrawal',
      kind: isNonExpense ? 'non_expense' : 'expense_candidate',
      status: isNonExpense ? 'excluded' : 'unmatched',
      matchedExpenseId: null,
    });
  }

  return items;
}

// 👇 Exported Client Component goes right here at the bottom of ReconciliationClient.jsx
export default function ReconciliationClient() {
  const session = useSession();
  const { categories, categoryNames, payment_modes, properties, family_members, defaults } = useSettings();

  const [rawInput, setRawInput] = useState('');
  const [lines, setLines] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loadingExpenses, setLoadingExpenses] = useState(true);
  const [filterMode, setFilterMode] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [banner, setBanner] = useState(null);
  const [drafts, setDrafts] = useState({});

  const loadExpenses = useCallback(async () => {
    setLoadingExpenses(true);
    try {
      const res = await fetch('/api/v1/expenses?limit=100', { cache: 'no-store' });
      const data = res.ok ? await res.json() : {};
      setExpenses(Array.isArray(data.expenses) ? data.expenses : []);
    } catch {
      setExpenses([]);
    } finally {
      setLoadingExpenses(false);
    }
  }, []);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const makeDraftForLine = useCallback(
    (line) => ({
      expense_date: line.date || todayLocal(),
      amount_inr: String(line.amount_inr || ''),
      category: '',
      sub_category: '',
      merchant: (line.merchant || extractMerchantName(line.description)).slice(0, 120),
      payment_mode: defaults?.payment_mode || payment_modes[0] || '',
      paid_for: defaults?.paid_for || family_members[0] || '',
      property_location: defaults?.property_location || properties[0] || '',
      notes: line.description.slice(0, 240),
    }),
    [defaults, family_members, payment_modes, properties]
  );

  const applyParsedLines = useCallback(
    (parsed) => {
      setLines(parsed);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const row of parsed) {
          if (!next[row.id]) next[row.id] = makeDraftForLine(row);
        }
        return next;
      });
    },
    [makeDraftForLine]
  );

  const handleParseSubmit = (e) => {
    e.preventDefault();
    setBanner(null);
    const parsed = parseStatementText(rawInput);
    if (parsed.length === 0) {
      setBanner({ tone: 'warning', text: 'Paste statement lines or upload a CSV/TSV file first.' });
      return;
    }
    applyParsedLines(parsed);
    setBanner({
      tone: 'info',
      text: `Loaded ${parsed.length} statement line${parsed.length === 1 ? '' : 's'} for review. Choose category & sub-category to log, or mark to ignore / isolate.`,
    });
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawInput(text);
    const parsed = parseStatementText(text);
    applyParsedLines(parsed);
    setBanner({ tone: 'success', text: `Loaded ${parsed.length} lines from ${file.name} for manual review.` });
  };

  const setDraftField = (lineId, field, value) => {
    setDrafts((prev) => {
      const current = prev[lineId] || {};
      const updated =
        field === 'category' ? { ...current, category: value, sub_category: '' } : { ...current, [field]: value };
      return { ...prev, [lineId]: updated };
    });
  };

  const markMatched = (lineId, expenseId) => {
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? { ...l, status: 'matched', matchedExpenseId: expenseId || 'manual-match' } : l))
    );
    setBanner({ tone: 'success', text: 'Linked statement line to an existing logged expense.' });
  };

  const markIgnored = (lineId) => {
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? { ...l, status: 'ignored', matchedExpenseId: null } : l))
    );
    setBanner({ tone: 'info', text: 'Marked line as ignored (not logged as an expense).' });
  };

  const markIsolated = (lineId) => {
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? { ...l, kind: 'non_expense', status: 'excluded', matchedExpenseId: null } : l))
    );
    setBanner({ tone: 'info', text: 'Isolated as transfer / card settlement (excluded from expenses).' });
  };

  const handleLogAsExpense = async (line) => {
    const draft = drafts[line.id] || makeDraftForLine(line);
    const payload = {
      ...draft,
      amount_inr: Number(draft.amount_inr),
    };

    const check = validateExpense(payload, { categories, payment_modes, properties, family_members });
    if (!check.ok) {
      const firstErr = Object.values(check.errors)[0] || 'Choose a category, sub-category, and valid fields first.';
      setBanner({ tone: 'error', text: firstErr });
      return;
    }

    setBusyId(line.id);
    setBanner(null);
    try {
      const res = await fetch('/api/v1/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(check.value),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({ tone: 'error', text: body.error || 'Could not log reconciled expense.' });
        return;
      }

      const createdId = body.expense?.id || 'logged';
      setLines((prev) =>
        prev.map((l) => (l.id === line.id ? { ...l, status: 'matched', matchedExpenseId: createdId } : l))
      );
      setBanner({
        tone: 'success',
        text: `Logged ${formatINR(check.value.amount_inr)} (${check.value.category} / ${check.value.sub_category}).`,
      });
      await loadExpenses();
    } catch {
      setBanner({ tone: 'error', text: 'Network error while logging expense.' });
    } finally {
      setBusyId(null);
    }
  };

  const summary = useMemo(() => {
    const matchedCount = lines.filter((l) => l.status === 'matched').length;
    const ignoredCount = lines.filter((l) => l.status === 'ignored').length;
    const unmatchedRows = lines.filter((l) => l.status === 'unmatched' && l.kind !== 'non_expense');
    const excludedRows = lines.filter((l) => l.status === 'excluded' || l.kind === 'non_expense');
    const unmatchedTotal = round2(unmatchedRows.reduce((s, r) => s + (Number(r.amount_inr) || 0), 0));
    const isolatedTotal = round2(excludedRows.reduce((s, r) => s + (Number(r.amount_inr) || 0), 0));
    return {
      totalLines: lines.length,
      matchedCount,
      ignoredCount,
      unmatchedCount: unmatchedRows.length,
      excludedCount: excludedRows.length,
      unmatchedTotal,
      isolatedTotal,
    };
  }, [lines]);

  const visibleLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lines.filter((l) => {
      if (filterMode === 'unmatched' && (l.status !== 'unmatched' || l.kind === 'non_expense')) return false;
      if (filterMode === 'matched' && l.status !== 'matched') return false;
      if (filterMode === 'ignored' && l.status !== 'ignored') return false;
      if (filterMode === 'isolated' && l.status !== 'excluded' && l.kind !== 'non_expense') return false;
      if (!q) return true;
      return (
        l.description.toLowerCase().includes(q) ||
        (l.merchant && l.merchant.toLowerCase().includes(q)) ||
        String(l.date).includes(q) ||
        String(l.amount_inr).includes(q)
      );
    });
  }, [filterMode, lines, searchQuery]);

  const memberName = session?.member?.display_name;

  return (
    <>
      <PageHeader
        title="Bank reconciliation"
        subtitle={
          memberName
            ? `Review statement mappings for ${memberName} — nothing is logged automatically until you choose & log.`
            : 'Review statement mappings manually — choose category & sub-category to log, or ignore / isolate.'
        }
      />

      {banner && (
        <div className="toast-slot">
          <Alert tone={banner.tone} onClose={() => setBanner(null)}>
            {banner.text}
          </Alert>
        </div>
      )}

      <div className="pl-stats" aria-label="Reconciliation summary">
        <div className="pl-stat">
          <div className="pl-stat-label">Pending review</div>
          <div className="pl-stat-value">{summary.unmatchedCount}</div>
        </div>
        <div className="pl-stat">
          <div className="pl-stat-label">Logged / Linked</div>
          <div className="pl-stat-value">{summary.matchedCount}</div>
        </div>
        <div className="pl-stat">
          <div className="pl-stat-label">Ignored lines</div>
          <div className="pl-stat-value">{summary.ignoredCount}</div>
        </div>
        <div className="pl-stat">
          <div className="pl-stat-label">Pending amount</div>
          <div className="pl-stat-value amount">{formatINR(summary.unmatchedTotal)}</div>
        </div>
      </div>

      <Card title="Import statement lines" className="rec-card">
        <form onSubmit={handleParseSubmit} className="stack">
          <Field label="Upload CSV / TSV statement" hint="Columns: Date, Description/Merchant, Amount (₹)">
            {(a) => <Input {...a} type="file" accept=".csv,.tsv,.txt" onChange={handleFileUpload} />}
          </Field>
          <Field
            label="Or paste statement lines"
            hint="Example: 2026-12-02, BigBasket Grocery, 1420  |  2026-12-02, HDFC Credit Card Bill Payment, 18500"
          >
            {(a) => (
              <Textarea
                {...a}
                rows={4}
                placeholder="Paste bank statement lines (one per row)..."
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
              />
            )}
          </Field>
          <div className="pl-btn-row">
            <Button type="submit" icon={Upload}>
              Parse statement for review
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const sample = [
                  '2026-12-02, Tulsi Supermarket, 868',
                  '2026-12-02, NEFT Transfer to Savings, 15000',
                  '2026-12-03, Credit Card Bill Payment, 9450',
                  '2026-12-03, Auto ride to Indiranagar, 210',
                ].join('\n');
                setRawInput(sample);
                applyParsedLines(parseStatementText(sample));
              }}
            >
              Load sample lines
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Mapping & decision queue">
        <div className="filters">
          <div className="search">
            <Search size={18} aria-hidden="true" />
            <Input
              type="search"
              aria-label="Filter statement lines"
              placeholder="Search merchant, date, or amount..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Select
            aria-label="Filter reconciliation status"
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value)}
            options={[
              { value: 'all', label: 'All lines' },
              { value: 'unmatched', label: 'Pending review' },
              { value: 'matched', label: 'Logged / Linked' },
              { value: 'ignored', label: 'Ignored' },
              { value: 'isolated', label: 'Isolated transfers & CC bills' },
            ]}
          />
        </div>

        {loadingExpenses ? (
          <Skeleton h={96} />
        ) : visibleLines.length === 0 ? (
          <EmptyState icon={Landmark} title="No statement lines to display">
            Paste or upload bank statement lines above to review proposed mappings and decide what to log or ignore.
          </EmptyState>
        ) : (
          <div className="stack">
            {visibleLines.map((line) => {
              const isIsolated = line.status === 'excluded' || line.kind === 'non_expense';
              const isMatched = line.status === 'matched';
              const isIgnored = line.status === 'ignored';
              const draft = drafts[line.id] || makeDraftForLine(line);
              const subOptions = categories?.[draft.category] ?? [];
              const matchingCandidates = expenses.filter(
                (exp) => Math.abs(Number(exp.amount_inr) - Number(line.amount_inr)) <= 1
              );

              return (
                <div key={line.id} className="rec-item">
                  <div className="rec-item-head">
                    <div>
                      <div className="exp-merchant">{line.description}</div>
                      <div className="exp-meta">
                        {line.date} · {formatINR(line.amount_inr)}
                        {draft.category
                          ? ` · Proposed: ${draft.category}${draft.sub_category ? ` / ${draft.sub_category}` : ''}`
                          : ''}
                      </div>
                    </div>
                    <div className="rec-badges">
                      {isIsolated ? (
                        <Badge tone="warning">
                          {line.entry_type === 'deposit' ? 'Deposit / Credit (Excluded)' : 'Transfer / Settlement (Excluded)'}
                        </Badge>
                      ) : isMatched ? (
                        <Badge tone="success">Logged / Linked</Badge>
                      ) : isIgnored ? (
                        <Badge tone="neutral">Ignored</Badge>
                      ) : (
                        <Badge tone="info">Pending decision</Badge>
                      )}
                    </div>
                  </div>

                  {!isIsolated && !isMatched && !isIgnored && (
                    <div className="rec-actions-grid">
                      <Field label="Merchant / description">
                        {(a) => (
                          <Input
                            {...a}
                            type="text"
                            value={draft.merchant}
                            onChange={(e) => setDraftField(line.id, 'merchant', e.target.value)}
                          />
                        )}
                      </Field>
                      <Field label="Payment mode">
                        {(a) => (
                          <Select
                            {...a}
                            value={draft.payment_mode}
                            onChange={(e) => setDraftField(line.id, 'payment_mode', e.target.value)}
                            options={payment_modes}
                          />
                        )}
                      </Field>
                      <Field label="Category">
                        {(a) => (
                          <Select
                            {...a}
                            value={draft.category}
                            onChange={(e) => setDraftField(line.id, 'category', e.target.value)}
                            options={categoryNames}
                            placeholder="Choose category"
                          />
                        )}
                      </Field>
                      <Field label="Sub-category">
                        {(a) => (
                          <Select
                            {...a}
                            value={draft.sub_category}
                            onChange={(e) => setDraftField(line.id, 'sub_category', e.target.value)}
                            options={subOptions}
                            placeholder={draft.category ? 'Choose sub-category' : 'Pick category first'}
                            disabled={!draft.category}
                          />
                        )}
                      </Field>
                      <Field label="Or link to already-logged expense">
                        {(a) => (
                          <Select
                            {...a}
                            value=""
                            onChange={(e) => {
                              if (e.target.value) markMatched(line.id, e.target.value);
                            }}
                            options={
                              matchingCandidates.length > 0
                                ? matchingCandidates.map((exp) => ({
                                    value: exp.id,
                                    label: `${exp.expense_date} · ${exp.merchant || exp.category} (${formatINR(exp.amount_inr)})`,
                                  }))
                                : expenses.slice(0, 10).map((exp) => ({
                                    value: exp.id,
                                    label: `${exp.expense_date} · ${exp.merchant || exp.category} (${formatINR(exp.amount_inr)})`,
                                  }))
                            }
                            placeholder="Link existing expense..."
                          />
                        )}
                      </Field>
                    </div>
                  )}

                  <div className="pl-btn-row">
                    {!isIsolated && !isMatched && !isIgnored && (
                      <>
                        <Button
                          type="button"
                          size="md"
                          icon={CheckCircle2}
                          loading={busyId === line.id}
                          onClick={() => handleLogAsExpense(line)}
                        >
                          Log as expense
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          icon={EyeOff}
                          onClick={() => markIgnored(line.id)}
                        >
                          Ignore
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          icon={ShieldAlert}
                          onClick={() => markIsolated(line.id)}
                        >
                          Transfer / CC bill
                        </Button>
                      </>
                    )}
                    {(isIgnored || isIsolated || isMatched) && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id
                                ? { ...l, kind: 'expense_candidate', status: 'unmatched', matchedExpenseId: null }
                                : l
                            )
                          )
                        }
                      >
                        Move back to pending review
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </>
  );
}