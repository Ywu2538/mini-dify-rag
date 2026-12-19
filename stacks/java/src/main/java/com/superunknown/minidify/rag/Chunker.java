package com.superunknown.minidify.rag;

import java.util.List;

/**
 * Layer 3 — Pure sliding-window text chunker (zero I/O, zero Spring dependencies).
 * TODO (rag-ingest-api --stack=java --step=1): implement splitChunks preserving exact charStart/charEnd offsets.
 */
public final class Chunker {
    public record TextChunk(int index, String content, int charStart, int charEnd) {}

    private Chunker() {}

    public static List<TextChunk> splitChunks(String text, int size, int overlap) {
        throw new UnsupportedOperationException("TODO: implement Chunker.splitChunks (rag-ingest-api --stack=java --step=1)");
    }
}
