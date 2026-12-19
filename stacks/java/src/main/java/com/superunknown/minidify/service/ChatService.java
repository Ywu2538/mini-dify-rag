package com.superunknown.minidify.service;

import com.superunknown.minidify.rag.RrfFusion;
import com.superunknown.minidify.store.InMemoryRagStore;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Layer 2 — Tenant-isolated hybrid retrieval (vector + keyword via RRF k=60),
 * honest low-score abstention, and abort-aware SSE streaming.
 */
public class ChatService {
    public static final double MIN_RRF_SCORE = 0.015;
    private static final Pattern ASCII_TOKEN = Pattern.compile("[a-z0-9_.-]{2,}");

    public record Citation(int num, String docId, String doc, int charStart, int charEnd, String excerpt, double score) {}
    public record RetrieveResult(int status, boolean abstained, List<Citation> citations, String error) {}
    public record StreamResult(boolean aborted) {}

    public RetrieveResult retrieveForTenant(String userId, String kbId, String query, InMemoryRagStore store) {
        if (store.getKb(userId, kbId) == null) {
            return new RetrieveResult(404, true, List.of(), "知识库不存在或无权访问");
        }
        List<InMemoryRagStore.ChunkRecord> chunks = store.listChunks(userId, kbId);
        String cleanQuery = query == null ? "" : query.trim();
        if (chunks.isEmpty() || cleanQuery.isEmpty()) {
            return new RetrieveResult(200, true, List.of(), null);
        }

        Set<String> queryNgrams = extractBigrams(cleanQuery);
        Set<String> queryTerms = extractKeywords(cleanQuery);

        List<ScoredChunk> vecScored = new ArrayList<>();
        List<ScoredChunk> kwScored = new ArrayList<>();
        Map<String, InMemoryRagStore.ChunkRecord> byKey = new HashMap<>();

        for (InMemoryRagStore.ChunkRecord c : chunks) {
            String key = String.valueOf(c.id());
            byKey.put(key, c);

            double vecSim = jaccardSimilarity(queryNgrams, extractBigrams(c.content()));
            if (vecSim > 0.05) vecScored.add(new ScoredChunk(key, vecSim));

            double kwSim = keywordScore(queryTerms, c.content());
            if (kwSim > 0.0) kwScored.add(new ScoredChunk(key, kwSim));
        }

        vecScored.sort(Comparator.comparingDouble(ScoredChunk::score).reversed());
        kwScored.sort(Comparator.comparingDouble(ScoredChunk::score).reversed());

        List<String> vecIds = vecScored.stream().limit(20).map(ScoredChunk::id).toList();
        List<String> kwIds = kwScored.stream().limit(20).map(ScoredChunk::id).toList();
        List<RrfFusion.RankedHit> fused = RrfFusion.mergeRrf(vecIds, kwIds, 60);

        if (fused.isEmpty() || fused.getFirst().score() < MIN_RRF_SCORE) {
            return new RetrieveResult(200, true, List.of(), null);
        }

        List<Citation> citations = new ArrayList<>();
        int rank = 1;
        for (RrfFusion.RankedHit hit : fused.stream().limit(5).toList()) {
            InMemoryRagStore.ChunkRecord c = byKey.get(hit.id());
            if (c == null) continue;
            String excerpt = c.content().length() > 160 ? c.content().substring(0, 160) : c.content();
            citations.add(new Citation(rank++, c.docId(), c.docName(), c.charStart(), c.charEnd(), excerpt, hit.score()));
        }
        return new RetrieveResult(200, citations.isEmpty(), citations, null);
    }

    public StreamResult streamChatSse(
        List<Citation> citations,
        List<String> tokens,
        BooleanSupplier isAborted,
        Consumer<String> write
    ) {
        BooleanSupplier checkAbort = isAborted != null ? isAborted : () -> false;
        if (checkAbort.getAsBoolean()) return new StreamResult(true);

        write.accept("event: citations\ndata: " + citationsToJson(citations) + "\n\n");
        if (tokens != null) {
            for (String token : tokens) {
                if (checkAbort.getAsBoolean()) return new StreamResult(true);
                write.accept("event: delta\ndata: {\"text\":\"" + escapeJson(token) + "\"}\n\n");
            }
        }
        if (checkAbort.getAsBoolean()) return new StreamResult(true);
        boolean abstained = citations == null || citations.isEmpty();
        write.accept("event: done\ndata: {\"abstained\":" + abstained + "}\n\n");
        return new StreamResult(false);
    }

    private static Set<String> extractBigrams(String text) {
        String normalized = text.toLowerCase(Locale.ROOT).replaceAll("[\\s\\p{Punct}，。？！、；：（）【】《》]+", "");
        Set<String> grams = new HashSet<>();
        if (normalized.length() < 2) {
            if (!normalized.isEmpty()) grams.add(normalized);
            return grams;
        }
        for (int i = 0; i < normalized.length() - 1; i++) {
            grams.add(normalized.substring(i, i + 2));
        }
        return grams;
    }

    private static Set<String> extractKeywords(String text) {
        Set<String> terms = new HashSet<>();
        String lower = text.toLowerCase(Locale.ROOT);
        Matcher m = ASCII_TOKEN.matcher(lower);
        while (m.find()) terms.add(m.group());
        // Include Chinese 2-character phrases for deterministic CJK keyword matching
        String cjk = lower.replaceAll("[^\\u4e00-\\u9fff]+", " ");
        for (String seg : cjk.trim().split("\\s+")) {
            if (seg.length() >= 2) {
                for (int i = 0; i < seg.length() - 1; i++) {
                    terms.add(seg.substring(i, i + 2));
                }
            }
        }
        return terms;
    }

    private static double jaccardSimilarity(Set<String> a, Set<String> b) {
        if (a.isEmpty() || b.isEmpty()) return 0.0;
        int inter = 0;
        for (String s : a) if (b.contains(s)) inter++;
        if (inter == 0) return 0.0;
        return (double) inter / (a.size() + b.size() - inter);
    }

    private static double keywordScore(Set<String> terms, String content) {
        if (terms.isEmpty() || content == null || content.isEmpty()) return 0.0;
        String lower = content.toLowerCase(Locale.ROOT);
        int hits = 0;
        for (String t : terms) {
            if (lower.contains(t)) hits++;
        }
        return (double) hits / terms.size();
    }

    private static String citationsToJson(List<Citation> citations) {
        if (citations == null || citations.isEmpty()) return "[]";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < citations.size(); i++) {
            if (i > 0) sb.append(',');
            Citation c = citations.get(i);
            sb.append("{\"num\":").append(c.num())
                .append(",\"docId\":\"").append(escapeJson(c.docId()))
                .append("\",\"doc\":\"").append(escapeJson(c.doc()))
                .append("\",\"charStart\":").append(c.charStart())
                .append(",\"charEnd\":").append(c.charEnd())
                .append(",\"excerpt\":\"").append(escapeJson(c.excerpt()))
                .append("\",\"score\":").append(String.format(Locale.ROOT, "%.6f", c.score()))
                .append('}');
        }
        sb.append(']');
        return sb.toString();
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            switch (ch) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> sb.append(ch);
            }
        }
        return sb.toString();
    }

    private record ScoredChunk(String id, double score) {}
}
