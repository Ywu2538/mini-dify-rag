import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeRrf } from '../server/rag/rrf.mjs';
import { MIN_RRF_SCORE } from '../server/routes/chat.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MIN_RECALL_AT_5 = 0.85;
export const MIN_ABSTAIN_ACC = 0.90;

function extractTokens(text) {
  const lower = String(text ?? '').toLowerCase();
  const latin = lower.match(/[a-z0-9_.-]{2,}/g) ?? [];
  const cjk = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  const grams = [];
  for (const run of cjk) for (let i = 0; i < run.length - 1; i += 1) grams.push(run.slice(i, i + 2));
  return [...new Set([...latin, ...grams])];
}

/** Deterministic semantic-only proxy (weak on exact error codes) vs full RRF hybrid retrieval. */
function scoreVectorOnly(query, corpus) {
  const qCjk = (String(query).match(/[\u4e00-\u9fff]{2,}/g) ?? []).flatMap((r) => {
    const out = [];
    for (let i = 0; i < r.length - 1; i += 1) out.push(r.slice(i, i + 2));
    return out;
  });
  const qSet = new Set(qCjk);
  return corpus
    .map((doc) => {
      let overlap = 0;
      for (const g of qSet) if (doc.content.includes(g)) overlap += 1;
      const score = qSet.size ? overlap / Math.sqrt(qSet.size * Math.max(1, doc.content.length / 4)) : 0;
      return { doc, score };
    })
    .filter((x) => x.score >= 0.08)
    .sort((a, b) => b.score - a.score);
}

function scoreKeyword(query, corpus) {
  const tokens = extractTokens(query);
  return corpus
    .map((doc) => {
      const hay = doc.content.toLowerCase();
      const hits = tokens.reduce((sum, t) => sum + (hay.includes(t) ? (/[a-z0-9]/.test(t) ? 3 : 1) : 0), 0);
      return { doc, score: hits };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score);
}

export function evaluateDataset(datasetPath = path.join(__dirname, 'dataset.json')) {
  const { corpus, cases } = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  const byId = new Map(corpus.map((d) => [d.id, d]));

  let posTotal = 0;
  let negTotal = 0;
  let vecHits = 0;
  let hybridHits = 0;
  let abstainRight = 0;
  const latencies = [];

  for (const item of cases) {
    const t0 = performance.now();
    const vecRanked = scoreVectorOnly(item.query, corpus);
    const kwRanked = scoreKeyword(item.query, corpus);
    const merged = mergeRrf(
      vecRanked.map((x) => x.doc.id),
      kwRanked.map((x) => x.doc.id),
      60,
    );
    latencies.push(performance.now() - t0);

    const topVecDocs = vecRanked.slice(0, 5).map((x) => x.doc.name);
    const abstained = !merged.length || merged[0].score < MIN_RRF_SCORE;
    const topHybridDocs = abstained ? [] : merged.slice(0, 5).map((m) => byId.get(m.id)?.name);

    if (item.shouldAbstain) {
      negTotal += 1;
      if (abstained) abstainRight += 1;
    } else {
      posTotal += 1;
      if (topVecDocs.includes(item.expectedDoc)) vecHits += 1;
      if (topHybridDocs.includes(item.expectedDoc)) hybridHits += 1;
    }
  }

  latencies.sort((a, b) => a - b);
  const p95Ms = Number((latencies[Math.floor(latencies.length * 0.95)] ?? 0).toFixed(2));
  const vectorRecallAt5 = posTotal ? Number((vecHits / posTotal).toFixed(3)) : 0;
  const hybridRecallAt5 = posTotal ? Number((hybridHits / posTotal).toFixed(3)) : 0;
  const abstainAcc = negTotal ? Number((abstainRight / negTotal).toFixed(3)) : 1;
  const passed = hybridRecallAt5 >= MIN_RECALL_AT_5 && abstainAcc >= MIN_ABSTAIN_ACC;

  return { total: cases.length, posTotal, negTotal, vectorRecallAt5, hybridRecallAt5, abstainAcc, p95Ms, passed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = evaluateDataset();
  console.log('# Mini-Dify RAG Offline Evaluation Report');
  console.log(`| Strategy | Recall@5 | Abstain Acc | P95 Latency |`);
  console.log(`| --- | --- | --- | --- |`);
  console.log(`| Vector Only | ${report.vectorRecallAt5} | - | ${report.p95Ms}ms |`);
  console.log(`| Hybrid RRF (k=60) | ${report.hybridRecallAt5} | ${report.abstainAcc} | ${report.p95Ms}ms |`);
  if (!report.passed) {
    console.error(`GATE FAILED: Recall@5 (${report.hybridRecallAt5}) < ${MIN_RECALL_AT_5} or AbstainAcc (${report.abstainAcc}) < ${MIN_ABSTAIN_ACC}`);
    process.exitCode = 1;
  } else {
    console.log(`GATE PASSED: Recall@5=${report.hybridRecallAt5} >= ${MIN_RECALL_AT_5}, AbstainAcc=${report.abstainAcc} >= ${MIN_ABSTAIN_ACC}`);
  }
}
