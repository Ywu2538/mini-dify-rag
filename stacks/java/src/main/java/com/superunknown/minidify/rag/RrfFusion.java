package com.superunknown.minidify.rag;

import java.util.List;

/**
 * Layer 3 — Pure Reciprocal Rank Fusion (RRF) merger (zero I/O, zero Spring dependencies).
 * TODO (hybrid-search-sse-api --stack=java --step=1): implement 1-based RRF fusion 1.0 / (k + rank).
 */
public final class RrfFusion {
    public record RankedHit(String id, double score) {}

    private RrfFusion() {}

    public static List<RankedHit> mergeRrf(List<String> vecIds, List<String> kwIds, int k) {
        throw new UnsupportedOperationException("TODO: implement RrfFusion.mergeRrf (hybrid-search-sse-api --stack=java --step=1)");
    }
}
