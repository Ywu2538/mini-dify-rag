/** Module 4b Step 1: Reciprocal Rank Fusion (1-based rank, k = 60). */
export function mergeRrf(vecIds, kwIds, k = 60) {
  const scores = new Map();
  (vecIds ?? []).forEach((id, i) => {
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1));
  });
  (kwIds ?? []).forEach((id, i) => {
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1));
  });
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, score]) => ({ id, score }));
}
