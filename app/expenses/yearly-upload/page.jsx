'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import * as xlsx from 'xlsx';
import { useSession } from '@/components/AppShell';

function formatINR(num) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(num) || 0);
}

export default function YearlyExpenseUploadPage() {
  const session = useSession();
  const isAdmin = session?.member?.role === 'admin';

  const [file, setFile] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [activeTab, setActiveTab] = useState('audit');
  const [search, setSearch] = useState('');
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [commitResult, setCommitResult] = useState(null);

  const filteredCleanRows = useMemo(() => {
    if (!preview?.cleanRows) return [];
    const q = search.trim().toLowerCase();
    if (!q) return preview.cleanRows;
    return preview.cleanRows.filter(
      (r) =>
        r.merchant?.toLowerCase().includes(q) ||
        r.category?.toLowerCase().includes(q) ||
        r.sub_category?.toLowerCase().includes(q) ||
        r.paid_for?.toLowerCase().includes(q) ||
        r.expense_date?.includes(q)
    );
  }, [preview, search]);

  if (!isAdmin) {
    return (
      <section className="card">
        <h1>Admin Access Required</h1>
        <p className="muted">Only household administrators can run the one-time yearly expense upload.</p>
        <Link href="/" className="btn btn-secondary">Back to Dashboard</Link>
      </section>
    );
  }

  async function handleAnalyze(e) {
    e.preventDefault();
    if (!file) {
      setError('Please select your yearly expenses .xlsx file first.');
      return;
    }

    setLoadingPreview(true);
    setError('');
    setCommitResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/v1/expenses/yearly-upload', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to clean workbook.');
      }

      setPreview(json.data);
      setActiveTab(json.data?.nettingAudit?.length ? 'audit' : 'rows');
    } catch (err) {
      setError(err.message);
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  }

  function handleDownloadCleanedExcel() {
    if (!preview?.cleanRows?.length) return;
    const wb = xlsx.utils.book_new();
    const cleanExport = preview.cleanRows.map(({ excelRow, origRowNum, ...rest }) => rest);
    xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(cleanExport), 'Clean_Netted_Expenses');
    if (preview.nettingAudit?.length) {
      xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(preview.nettingAudit), 'Refund_Netting_Audit');
    }
    xlsx.writeFile(wb, 'Yearly_Expenses_Cleaned_Netted.xlsx');
  }

  async function handleAcceptAndInsert() {
    if (!preview?.cleanRows?.length || preview.errors?.length) return;

    setCommitting(true);
    setError('');

    try {
      const res = await fetch('/api/v1/expenses/yearly-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: preview.cleanRows,
          allowDuplicates,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Database insert failed.');
      }

      setCommitResult(json.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 style={{ margin: 0 }}>Yearly Expense Upload (One time)</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Upload your offline Excel ledger. Refunds are automatically netted against matching expenses and validated against Household Settings before insert.
            </p>
          </div>
          <Link href="/expenses" className="btn btn-secondary">View Daily Expenses</Link>
        </div>

        <form onSubmit={handleAnalyze} style={{ marginTop: '16px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
          <input
            type="file"
            accept=".xlsx,.xls"
            className="control"
            style={{ maxWidth: '380px' }}
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setPreview(null);
              setCommitResult(null);
              setError('');
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={!file || loadingPreview}>
            {loadingPreview ? 'Cleaning & Validating…' : '1. Clean & Preview Workbook'}
          </button>
        </form>

        {error && (
          <div style={{ marginTop: '14px', padding: '12px', borderRadius: '8px', background: 'var(--expense-soft)', color: 'var(--expense)', fontWeight: 600 }}>
            {error}
          </div>
        )}

        {commitResult && (
          <div style={{ marginTop: '14px', padding: '14px', borderRadius: '8px', background: 'var(--primary-soft)', color: 'var(--primary)', fontWeight: 650 }}>
            Success! Inserted {commitResult.insertedCount} net expense rows totaling {formatINR(commitResult.netTotal)} into the ledger.
          </div>
        )}
      </section>

      {preview && (
        <>
          <section className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
            <div>
              <div className="muted" style={{ fontSize: '.85rem' }}>Raw Excel Rows</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{preview.summary.rawRowCount}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: '.85rem' }}>Refund Rows Netted</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{preview.summary.refundRowCount}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: '.85rem' }}>Clean Rows to Insert</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{preview.summary.cleanRowCount}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: '.85rem' }}>Net Grand Total</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--primary)' }}>
                {formatINR(preview.summary.netTotal)}
              </div>
            </div>
          </section>

          {preview.errors?.length > 0 && (
            <section className="card" style={{ borderColor: 'var(--expense)' }}>
              <h2 style={{ color: 'var(--expense)', marginTop: 0 }}>
                Validation Errors ({preview.errors.length}) — Fix in Excel or Settings Before Importing
              </h2>
              <ul style={{ margin: 0, paddingLeft: '20px', maxHeight: '220px', overflowY: 'auto' }}>
                {preview.errors.map((errMsg, idx) => (
                  <li key={idx} style={{ color: 'var(--expense)', marginBottom: '4px' }}>{errMsg}</li>
                ))}
              </ul>
            </section>
          )}

          {preview.warnings?.length > 0 && (
            <section className="card">
              <h3 style={{ marginTop: 0 }}>Warnings ({preview.warnings.length})</h3>
              <ul style={{ margin: 0, paddingLeft: '20px' }}>
                {preview.warnings.map((w, idx) => (
                  <li key={idx} className="muted">{w}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn ${activeTab === 'audit' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setActiveTab('audit')}
                >
                  Refund Netting Audit ({preview.nettingAudit.length})
                </button>
                <button
                  type="button"
                  className={`btn ${activeTab === 'rows' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setActiveTab('rows')}
                >
                  Cleaned Rows ({preview.cleanRows.length})
                </button>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="btn btn-secondary" onClick={handleDownloadCleanedExcel}>
                  Download Cleaned Excel
                </button>

                {!commitResult && preview.errors.length === 0 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={committing}
                    onClick={handleAcceptAndInsert}
                  >
                    {committing
                      ? 'Inserting into Database…'
                      : `2. Accept & Insert ${preview.cleanRows.length} Net Rows`}
                  </button>
                )}
              </div>
            </div>

            {!commitResult && preview.errors.length === 0 && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '14px',
                  fontSize: '.9rem',
                }}
              >
                <input
                  type="checkbox"
                  checked={allowDuplicates}
                  onChange={(e) => setAllowDuplicates(e.target.checked)}
                />
                Allow importing rows that match existing database entries (uncheck to skip duplicates)
              </label>
            )}

            {activeTab === 'audit' && (
              <div style={{ overflowX: 'auto' }}>
                {preview.nettingAudit.length === 0 ? (
                  <p className="muted">No negative refund rows were found in this workbook.</p>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Refund Date</th>
                        <th>Refund Description</th>
                        <th>Refund Amt</th>
                        <th>Matched Expense</th>
                        <th>Before</th>
                        <th>Deducted</th>
                        <th>Final Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.nettingAudit.map((a, idx) => (
                        <tr key={idx}>
                          <td>{a.refundDate}</td>
                          <td>
                            {a.refundDesc} (Row {a.refundExcelRow})
                          </td>
                          <td>{formatINR(a.refundAmount)}</td>
                          <td>
                            {a.matchedDate} — {a.matchedDesc} (Row {a.matchedExcelRow})
                          </td>
                          <td>{formatINR(a.beforeInr)}</td>
                          <td style={{ color: 'var(--expense)' }}>-{formatINR(a.deductedInr)}</td>
                          <td>
                            <strong>{formatINR(a.afterNetInr)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {activeTab === 'rows' && (
              <>
                <input
                  type="search"
                  className="control"
                  placeholder="Filter preview by date, merchant, category, or member…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ maxWidth: '400px', marginBottom: '12px' }}
                />
                <div style={{ overflowX: 'auto', maxHeight: '460px' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Category</th>
                        <th>Sub-Category</th>
                        <th>Merchant / Desc</th>
                        <th>Net INR</th>
                        <th>Mode</th>
                        <th>Member</th>
                        <th>Property</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCleanRows.map((r, idx) => (
                        <tr key={idx}>
                          <td>{r.expense_date}</td>
                          <td>{r.category}</td>
                          <td>{r.sub_category}</td>
                          <td>{r.merchant}</td>
                          <td>
                            <strong>{formatINR(r.amount_inr)}</strong>
                          </td>
                          <td>{r.payment_mode}</td>
                          <td>{r.paid_for}</td>
                          <td>{r.property_location}</td>
                          <td>{r.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

