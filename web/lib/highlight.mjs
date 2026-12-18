/** Module 4c Step 3: Safe pure-text range slicing for XSS-free citation highlighting. */
export function splitHighlight(fullText, charStart, charEnd) {
  const raw = String(fullText ?? '');
  const s = Math.max(0, Math.min(raw.length, Math.floor(charStart ?? 0)));
  const e = Math.max(s, Math.min(raw.length, Math.floor(charEnd ?? s)));
  return {
    before: raw.slice(0, s),
    match: raw.slice(s, e),
    after: raw.slice(e),
  };
}
