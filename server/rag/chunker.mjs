/** Module 4a Step 1: Sliding-window chunker preserving exact UTF-16 character offsets. */
export function splitChunks(text, size = 400, overlap = 60) {
  const clean = String(text ?? '');
  if (!clean.length) return [];
  const safeSize = Math.max(1, Math.floor(size));
  const safeOverlap = Math.min(Math.max(0, Math.floor(overlap)), safeSize - 1);
  const step = Math.max(1, safeSize - safeOverlap);
  const out = [];
  for (let i = 0; i < clean.length; i += step) {
    const end = Math.min(clean.length, i + safeSize);
    out.push({
      index: out.length,
      content: clean.slice(i, end),
      charStart: i,
      charEnd: end,
    });
    if (end >= clean.length) break;
  }
  return out;
}
