import * as xlsx from 'xlsx';

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function normalizeExcelDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    const p = xlsx.SSF.parse_date_code(val);
    if (!p) return null;
    return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return null;
}

/**
 * Parses an ArrayBuffer of the yearly expense workbook, cleans fields,
 * nets out negative refund rows against matching earlier expenses,
 * and validates every resulting row against household app_settings.
 */
export function parseAndCleanYearlyWorkbook(arrayBuffer, settings) {
  const wb = xlsx.read(arrayBuffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Workbook contains no worksheets.');
  }

  const rawRows = xlsx.utils.sheet_to_json(wb.Sheets[firstSheetName], { defval: '' });
  if (!rawRows.length) {
    throw new Error('The first worksheet is empty.');
  }

  const validCategories = settings?.categories || {};
  const validPaymentModes = new Set(settings?.payment_modes || []);
  const validMembers = new Set(settings?.family_members || []);
  const validProperties = new Set(settings?.properties || []);

  const errors = [];
  const warnings = [];
  const parsedRows = [];

  rawRows.forEach((row, idx) => {
    const excelRow = idx + 2;
    const rawDate = row['Date (DD/MM/YYYY)'] ?? row['Date'] ?? row['expense_date'];
    const expenseDate = normalizeExcelDate(rawDate);

    if (!expenseDate) {
      errors.push(`Row ${excelRow}: Unrecognized date "${rawDate}".`);
      return;
    }

    const monthNum = Number(row['Month # (Auto)'] ?? row['month_num']) || Number(expenseDate.slice(5, 7));
    let category = String(row['Category'] ?? row['category'] ?? '').trim();
    const subCategory = String(row['Sub-Category'] ?? row['sub_category'] ?? '').trim();
    const merchant = String(row['Description / Merchant'] ?? row['merchant'] ?? '').trim() || subCategory;
    const rawAmount = Number(row['Amount (INR)'] ?? row['amount_inr']);
    const paymentMode = String(row['Payment Mode'] ?? row['payment_mode'] ?? '').trim();
    let paidFor = String(row['Paid For / Member'] ?? row['paid_for'] ?? '').trim();
    const propertyLocation = String(row['Property / Location'] ?? row['property_location'] ?? '').trim();

    if (!Number.isFinite(rawAmount)) {
      errors.push(`Row ${excelRow}: Invalid amount "${row['Amount (INR)']}".`);
      return;
    }

    // Known edge-case normalizations
    if (category === 'OTT & Digital Subscriptions') {
      category = 'Subscriptions & Financial';
    }
    if (paidFor === 'Janu' && validMembers.has('Jahnavi')) {
      paidFor = 'Jahnavi';
    }

    const noteParts = [];
    if (String(row['One time'] || '').trim().toLowerCase() === 'yes') {
      noteParts.push('[One-time]');
    }
    const rawNotes = String(row['Notes / Reference'] ?? row['notes'] ?? '').trim();
    if (rawNotes) noteParts.push(rawNotes);

    parsedRows.push({
      excelRow,
      origRowNum: row['Orig Row #'] || idx + 1,
      expense_date: expenseDate,
      month_num: monthNum,
      category,
      sub_category: subCategory,
      merchant,
      amount_inr: round2(rawAmount),
      payment_mode: paymentMode,
      paid_for: paidFor,
      property_location: propertyLocation,
      notes: noteParts.join(' ') || null,
    });
  });

  // Net out negative refund rows against matching positive expenses on or before refund date
  const refunds = parsedRows.filter((r) => r.amount_inr < 0);
  const nettingAudit = [];

  for (const ref of refunds) {
    let remainingToOffset = Math.abs(ref.amount_inr);

    const candidates = parsedRows
      .filter((c) => c.amount_inr > 0 && c.expense_date <= ref.expense_date && c.category === ref.category)
      .sort((a, b) => {
        const scoreA = (a.sub_category === ref.sub_category ? 2 : 0) + (a.paid_for === ref.paid_for ? 1 : 0);
        const scoreB = (b.sub_category === ref.sub_category ? 2 : 0) + (b.paid_for === ref.paid_for ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return b.expense_date.localeCompare(a.expense_date);
      });

    for (const target of candidates) {
      if (remainingToOffset <= 0) break;
      const deduct = Math.min(target.amount_inr, remainingToOffset);
      const before = target.amount_inr;
      target.amount_inr = round2(target.amount_inr - deduct);
      remainingToOffset = round2(remainingToOffset - deduct);

      const tag = `[Netted -₹${deduct} from ${ref.expense_date} refund: ${ref.merchant}]`;
      target.notes = target.notes ? `${target.notes} | ${tag}` : tag;

      nettingAudit.push({
        refundExcelRow: ref.excelRow,
        refundDate: ref.expense_date,
        refundDesc: ref.merchant,
        refundAmount: ref.amount_inr,
        matchedExcelRow: target.excelRow,
        matchedDate: target.expense_date,
        matchedDesc: target.merchant,
        beforeInr: before,
        deductedInr: deduct,
        afterNetInr: target.amount_inr,
      });
    }

    if (remainingToOffset > 0) {
      warnings.push(
        `Row ${ref.excelRow} (${ref.expense_date} "${ref.merchant}"): ₹${remainingToOffset} could not be matched to an earlier expense in "${ref.category}".`
      );
    }
  }

  // Filter strictly positive rows and validate against household app_settings
  const zeroedOutCount = parsedRows.filter((r) => r.amount_inr === 0).length;
  const cleanRows = parsedRows.filter((r) => r.amount_inr > 0);

  cleanRows.forEach((r) => {
    if (!validCategories[r.category]?.includes(r.sub_category)) {
      errors.push(`Row ${r.excelRow}: "${r.category} → ${r.sub_category}" is not configured in Household Settings.`);
    }
    if (validPaymentModes.size && !validPaymentModes.has(r.payment_mode)) {
      errors.push(`Row ${r.excelRow}: Payment mode "${r.payment_mode}" is not in Household Settings.`);
    }
    if (validMembers.size && !validMembers.has(r.paid_for)) {
      errors.push(`Row ${r.excelRow}: Member "${r.paid_for}" is not in Household Settings.`);
    }
    if (validProperties.size && !validProperties.has(r.property_location)) {
      errors.push(`Row ${r.excelRow}: Property "${r.property_location}" is not in Household Settings.`);
    }
  });

  const grossTotal = round2(
    rawRows.reduce((sum, r) => sum + (Number(r['Amount (INR)'] ?? r['amount_inr']) || 0), 0)
  );
  const netTotal = round2(cleanRows.reduce((sum, r) => sum + r.amount_inr, 0));

  return {
    cleanRows,
    nettingAudit,
    errors,
    warnings,
    summary: {
      rawRowCount: rawRows.length,
      refundRowCount: refunds.length,
      zeroedOutCount,
      cleanRowCount: cleanRows.length,
      grossTotal,
      netTotal,
    },
  };
}
