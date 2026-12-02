// Replace the category-matching block inside POST of app/api/v1/budgets/generate/route.js
const unknownCategories = new Set();
const grouped = new Map();

for (const item of kept) {
  const rawCat = String(item.category || '').trim() || 'Uncategorized';
  let category = rawCat;

  if (catNames.length && !cats[category]) {
    const matched = catNames.find((c) => c.toLowerCase() === category.toLowerCase());
    if (matched) {
      category = matched;
    } else {
      unknownCategories.add(rawCat);
      category = rawCat; // keep original category instead of forcing catNames[0]
    }
  }

  let sub_category = String(item.sub_category || '').trim();
  if (sub_category && cats[category]?.length && !cats[category].includes(sub_category)) {
    const matchedSub = cats[category].find(
      (s) => s.toLowerCase() === sub_category.toLowerCase()
    );
    sub_category = matchedSub || sub_category;
  }

  const key = `${category}||${sub_category}`;
  grouped.set(key, round2((grouped.get(key) || 0) + item.amount));
}

for (const uCat of unknownCategories) {
  warnings.push(`Category "${uCat}" is not in Settings; kept as-is in draft.`);
}