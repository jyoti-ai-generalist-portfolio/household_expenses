// app/api/v1/expenses/export/route.js
import { NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { requireMember } from '@/lib/authGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatINRPlain(n) {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function GET(request) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;

  const p = new URL(request.url).searchParams;
  const from = (p.get('from') || '').trim();
  const to = (p.get('to') || '').trim();
  const format = (p.get('format') || 'xlsx').toLowerCase();

  if (!ISO_RE.test(from) || !ISO_RE.test(to)) {
    return NextResponse.json(
      { error: 'Please provide valid From and To dates (YYYY-MM-DD).' },
      { status: 400 }
    );
  }
  if (from > to) {
    return NextResponse.json(
      { error: 'From date cannot be later than To date.' },
      { status: 400 }
    );
  }
  if (!['xlsx', 'csv', 'pdf'].includes(format)) {
    return NextResponse.json(
      { error: 'Unsupported format. Choose xlsx, csv, or pdf.' },
      { status: 400 }
    );
  }

  let q = supabase
    .from('expenses')
    .select(
      'expense_date, category, sub_category, merchant, amount_inr, payment_mode, paid_for, property_location, notes'
    )
    .eq('household_id', member.household_id)
    .gte('expense_date', from)
    .lte('expense_date', to)
    .order('expense_date', { ascending: true })
    .order('created_at', { ascending: true });

  if (p.get('category')) q = q.eq('category', p.get('category'));
  const search = (p.get('q') ?? '').replace(/[%,()*]/g, ' ').trim();
  if (search) q = q.or(`merchant.ilike.%${search}%,notes.ilike.%${search}%`);

  const { data, error } = await q;
  if (error) {
    return NextResponse.json({ error: 'Could not export expenses.' }, { status: 500 });
  }

  const rows = (data || []).map((r) => ({
    Date: r.expense_date,
    Category: r.category || '',
    'Sub-Category': r.sub_category || '',
    'Merchant / Description': r.merchant || '',
    'Amount (INR)': Number(r.amount_inr || 0),
    'Payment Mode': r.payment_mode || '',
    'Paid For': r.paid_for || '',
    Property: r.property_location || '',
    Notes: r.notes || '',
  }));

  const totalAmount = rows.reduce((sum, r) => sum + r['Amount (INR)'], 0);
  const filename = `Expenses_${from}_to_${to}.${format}`;

  // 1. Excel (.xlsx) or CSV (.csv)
  if (format === 'xlsx' || format === 'csv') {
    const exportRows = [
      ...rows,
      {
        Date: '',
        Category: '',
        'Sub-Category': '',
        'Merchant / Description': `TOTAL (${rows.length} transactions)`,
        'Amount (INR)': Math.round(totalAmount * 100) / 100,
        'Payment Mode': '',
        'Paid For': '',
        Property: '',
        Notes: '',
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    worksheet['!cols'] = [
      { wch: 12 }, // Date
      { wch: 24 }, // Category
      { wch: 28 }, // Sub-Category
      { wch: 30 }, // Merchant
      { wch: 15 }, // Amount
      { wch: 20 }, // Payment Mode
      { wch: 18 }, // Paid For
      { wch: 20 }, // Property
      { wch: 32 }, // Notes
    ];

    if (format === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(worksheet);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
        },
      });
    }

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
    const buf = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  // 2. PDF (.pdf)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(14);
  doc.text(`Household Expenses (${from} to ${to})`, 40, 38);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(
    `Transactions: ${rows.length}   |   Total Spend: ${formatINRPlain(totalAmount)}`,
    40,
    56
  );

  autoTable(doc, {
    startY: 70,
    head: [[
      'Date',
      'Category',
      'Sub-Category',
      'Merchant',
      'Amount (INR)',
      'Payment Mode',
      'Paid For',
      'Notes',
    ]],
    body: [
      ...rows.map((r) => [
        r.Date,
        r.Category,
        r['Sub-Category'],
        r['Merchant / Description'],
        r['Amount (INR)'].toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        r['Payment Mode'],
        r['Paid For'],
        r.Notes,
      ]),
      [
        '',
        '',
        '',
        `TOTAL (${rows.length})`,
        totalAmount.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        '',
        '',
        '',
      ],
    ],
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [30, 86, 65] }, // matches your Household Ledger green theme
    columnStyles: { 4: { halign: 'right' } },
  });

  const pdfBuffer = Buffer.from(doc.output('arraybuffer'));
  return new Response(pdfBuffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}