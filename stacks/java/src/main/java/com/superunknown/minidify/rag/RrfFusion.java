package com.superunknown.minidify.rag;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Layer 3 — Pure Reciprocal Rank Fusion (RRF) merger (zero I/O, zero Spring dependencies).
 * Uses 1-based ranking: score(d) = sum(1.0 / (k + rank_i)).
 */
public final class RrfFusion {
    public record RankedHit(String id, double score) {}

    private RrfFusion() {}

    public static List<RankedHit> mergeRrf(List<String> vecIds, List<String> kwIds, int k) {
        int safeK = Math.max(1, k);
        Map<String, Double> scores = new LinkedHashMap<>();
        if (vecIds != null) {
            for (int i = 0; i < vecIds.size(); i++) {
                String id = vecIds.get(i);
                scores.merge(id, 1.0 / (safeK + i + 1), Double::sum);
            }
        }
        if (kwIds != null) {
            for (int i = 0; i < kwIds.size(); i++) {
                String id = kwIds.get(i);
                scores.merge(id, 1.0 / (safeK + i + 1), Double::sum);
            }
        }
        return scores.entrySet().stream()
            .sorted(Map.Entry.<String, Double>comparingByValue(Comparator.reverseOrder()))
            .map(e -> new RankedHit(e.getKey(), e.getValue()))
            .toList();
    }
}
