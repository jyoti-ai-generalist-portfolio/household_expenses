import { NextResponse } from 'next/server';
import { getAdminContext, getSettings } from '@/lib/routeContext';
import { parseAndCleanYearlyWorkbook } from '@/lib/yearlyExpenseImport';

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export async function POST(request) {
  const ctx = await getAdminContext();
  if (ctx.response) return ctx.response;


  const { supabase, householdId, user } = ctx;
  const settings = await getSettings(supabase, householdId);
  const contentType = request.headers.get('content-type') || '';

  // 1. PREVIEW & CLEAN WORKBOOK
  if (contentType.includes('multipart/form-data')) {
    try {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string') {
        return NextResponse.json({ error: 'Please select an Excel (.xlsx) file.' }, { status: 400 });
      }

      const buffer = await file.arrayBuffer();
      const result = parseAndCleanYearlyWorkbook(buffer, settings);
      return NextResponse.json({ data: result });
    } catch (err) {
      return NextResponse.json(
        { error: err?.message || 'Unable to parse Excel workbook.' },
        { status: 400 }
      );
    }
  }

  // 2. COMMIT ACCEPTED ROWS TO DATABASE
  try {
    const body = await request.json();
    const rows = Array.isArray(body?.rows) ? body.rows : [];
    const allowDuplicates = Boolean(body?.allowDuplicates);

    if (!rows.length) {
      return NextResponse.json({ error: 'No rows provided for import.' }, { status: 400 });
    }

    const validCategories = settings?.categories || {};
    const validPaymentModes = new Set(settings?.payment_modes || []);
    const validMembers = new Set(settings?.family_members || []);
    const validProperties = new Set(settings?.properties || []);

    const payload = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const amount = round2(Number(r.amount_inr));
      const dateStr = String(r.expense_date || '').trim();

      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return NextResponse.json({ error: `Row ${i + 1}: Invalid date "${dateStr}".` }, { status: 400 });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json({ error: `Row ${i + 1}: Amount must be greater than 0.` }, { status: 400 });
      }
      if (!validCategories[r.category]?.includes(r.sub_category)) {
        return NextResponse.json(
          { error: `Row ${i + 1}: Invalid category "${r.category} -> ${r.sub_category}".` },
          { status: 400 }
        );
      }
      if (validPaymentModes.size && !validPaymentModes.has(r.payment_mode)) {
        return NextResponse.json({ error: `Row ${i + 1}: Invalid payment mode "${r.payment_mode}".` }, { status: 400 });
      }
      if (validMembers.size && !validMembers.has(r.paid_for)) {
        return NextResponse.json({ error: `Row ${i + 1}: Invalid member "${r.paid_for}".` }, { status: 400 });
      }
      if (validProperties.size && !validProperties.has(r.property_location)) {
        return NextResponse.json({ error: `Row ${i + 1}: Invalid property "${r.property_location}".` }, { status: 400 });
      }

            payload.push({
        household_id: householdId,
        expense_date: dateStr,
        category: r.category,
        sub_category: r.sub_category,
        merchant: String(r.merchant || '').trim() || r.sub_category,
        amount_inr: amount,
        payment_mode: r.payment_mode,
        paid_for: r.paid_for,
        property_location: r.property_location,
        notes: r.notes ? String(r.notes).trim() : null,
        source_type: 'import',
        created_by: user?.id || null,
      });

    }

    // Duplicate protection check for existing imported rows in the same date span
    if (!allowDuplicates) {
      const dates = payload.map((p) => p.expense_date).sort();
      const minDate = dates[0];
      const maxDate = dates[dates.length - 1];

      const { count, error: countErr } = await supabase
        .from('expenses')
        .select('id', { count: 'exact', head: true })
        .eq('household_id', householdId)
        .eq('source_type', 'import')
        .gte('expense_date', minDate)
        .lte('expense_date', maxDate);

      if (countErr) {
        return NextResponse.json({ error: countErr.message }, { status: 500 });
      }

      if ((count || 0) > 0) {
        return NextResponse.json(
          {
            error: `Found ${count} previously imported expense(s) between ${minDate} and ${maxDate}. Check "Allow duplicate date-range import" if you intend to import again.`,
            code: 'DUPLICATE_IMPORT_RANGE',
          },
          { status: 409 }
        );
      }
    }

    // Batch insert in chunks of 250
    const BATCH_SIZE = 250;
    let inserted = 0;
    for (let i = 0; i < payload.length; i += BATCH_SIZE) {
      const batch = payload.slice(i, i + BATCH_SIZE);
      const { error } = await supabase.from('expenses').insert(batch);
      if (error) {
        return NextResponse.json(
          { error: `Insert failed after ${inserted} rows: ${error.message}` },
          { status: 500 }
        );
      }
      inserted += batch.length;
    }

    return NextResponse.json({
      data: {
        insertedCount: inserted,
        netTotal: round2(payload.reduce((s, r) => s + r.amount_inr, 0)),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Failed to import expenses.' },
      { status: 500 }
    );
  }
}
