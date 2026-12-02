'use client';
import { Pencil, Trash2, Receipt } from 'lucide-react';
import { formatINR } from '@/lib/masterData';
import { Badge, EmptyState, Skeleton } from '@/components/ui';

const fmtDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Actions({ e, onEdit, onDelete }) {
  const name = e.merchant || e.sub_category;
  return (
    <div className="row-actions">
      <button type="button" className="icon-btn" onClick={() => onEdit(e)} aria-label={`Edit ${name}`}><Pencil size={18} /></button>
      <button type="button" className="icon-btn danger" onClick={() => onDelete(e)} aria-label={`Delete ${name}`}><Trash2 size={18} /></button>
    </div>
  );
}

export default function ExpenseList({ expenses, loading, onEdit, onDelete }) {
  if (loading) return <div className="stack">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={72} />)}</div>;
  if (!expenses.length) return <EmptyState icon={Receipt} title="No expenses found">Log your first expense with the form or a quick-add card.</EmptyState>;
  return (
    <>
      {/* Mobile: stacked cards */}
      <ul className="exp-cards">
        {expenses.map((e) => (
          <li key={e.id} className="exp-card">
            <div className="exp-main">
              <p className="exp-merchant">{e.merchant || e.sub_category}</p>
              <p className="exp-meta">{fmtDate(e.expense_date)} · {e.category}</p>
              <p className="exp-meta">{e.sub_category}</p>
            </div>
            <div className="exp-side">
              <p className="amount">{formatINR(e.amount_inr)}</p>
              <Actions e={e} onEdit={onEdit} onDelete={onDelete} />
            </div>
          </li>
        ))}
      </ul>
      {/* Tablet/desktop: table */}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Paid with</th><th className="num">Amount</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">{fmtDate(e.expense_date)}</td>
                <td>{e.merchant || <span className="muted">—</span>}{e.source_type === 'quick_add' && <> <Badge tone="info">Quick</Badge></>}</td>
                <td><span className="cell-strong">{e.sub_category}</span><br /><span className="muted small">{e.category}</span></td>
                <td>{e.payment_mode}</td>
                <td className="num amount">{formatINR(e.amount_inr)}</td>
                <td><Actions e={e} onEdit={onEdit} onDelete={onDelete} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
