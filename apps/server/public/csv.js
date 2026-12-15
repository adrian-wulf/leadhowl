// Group links (and names) from any CSV/TSV/text export: a link or numeric ID per row, the first
// other non-empty cell is the name.
export function groupsFromCsv(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const cells = line.split(/[,;\t](?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.trim().replace(/^"|"$/g, '').replace(/""/g, '"').trim());
    const link = cells.find((c) => /facebook\.com\/groups\//i.test(c)) || cells.find((c) => /^\d{5,}$/.test(c));
    if (!link) continue;
    const name = cells.find((c) => c && c !== link && !/^https?:\/\//i.test(c) && !/^\d+$/.test(c)) || '';
    out.push({ link, name });
  }
  return out;
}
