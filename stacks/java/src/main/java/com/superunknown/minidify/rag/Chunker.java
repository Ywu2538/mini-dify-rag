package com.superunknown.minidify.rag;

import java.util.ArrayList;
import java.util.List;

/**
 * Layer 3 — Pure sliding-window text chunker (zero I/O, zero Spring dependencies).
 * Guarantees text.substring(charStart, charEnd).equals(content) and zero infinite loops.
 */
public final class Chunker {
    public record TextChunk(int index, String content, int charStart, int charEnd) {}

    private Chunker() {}

    public static List<TextChunk> splitChunks(String text, int size, int overlap) {
        if (text == null || text.isEmpty()) return List.of();
        int safeSize = Math.max(1, size);
        int safeOverlap = Math.min(Math.max(0, overlap), safeSize - 1);
        int step = Math.max(1, safeSize - safeOverlap);

        List<TextChunk> out = new ArrayList<>();
        for (int i = 0; i < text.length(); i += step) {
            int end = Math.min(text.length(), i + safeSize);
            out.add(new TextChunk(out.size(), text.substring(i, end), i, end));
            if (end >= text.length()) break;
        }
        return out;
    }
}
