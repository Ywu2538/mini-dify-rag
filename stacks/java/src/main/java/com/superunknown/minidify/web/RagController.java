package com.superunknown.minidify.web;

import com.superunknown.minidify.service.ChatService;
import com.superunknown.minidify.service.DocumentService;
import com.superunknown.minidify.store.InMemoryRagStore;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

/**
 * Layer 1 — Spring Boot 3 HTTP/SSE Router implementing the exact OpenAPI 3.1 & SSE contract (docs/openapi.yaml).
 */
@RestController
@RequestMapping("/api")
public class RagController {
    private final InMemoryRagStore store;
    private final DocumentService documentService;
    private final ChatService chatService;
    private final boolean mockLlm;

    public RagController(
        InMemoryRagStore store,
        DocumentService documentService,
        ChatService chatService,
        @Value("${app.mock-llm:true}") boolean mockLlm
    ) {
        this.store = store;
        this.documentService = documentService;
        this.chatService = chatService;
        this.mockLlm = mockLlm;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Map.of(
            "ok", true,
            "vectorReady", true,
            "mockLlm", mockLlm,
            "stack", "java-spring-boot-3"
        );
    }

    @GetMapping("/kb")
    public ResponseEntity<?> listKbs(@RequestHeader(value = "X-User-Id", required = false) String userId) {
        if (isBlank(userId)) return unauthorized();
        return ResponseEntity.ok(Map.of("items", store.listKbs(userId.trim())));
    }

    @PostMapping("/kb")
    public ResponseEntity<?> createKb(
        @RequestHeader(value = "X-User-Id", required = false) String userId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        if (isBlank(userId)) return unauthorized();
        String name = body == null ? "" : String.valueOf(body.getOrDefault("name", "")).trim();
        if (name.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("code", "INVALID_NAME", "message", "知识库名称不能为空"));
        }
        InMemoryRagStore.KbRecord created = store.createKb(null, userId.trim(), name);
        return ResponseEntity.status(201).body(created);
    }

    @GetMapping("/kb/{kbId}/documents")
    public ResponseEntity<?> listDocuments(
        @RequestHeader(value = "X-User-Id", required = false) String userId,
        @PathVariable String kbId
    ) {
        if (isBlank(userId)) return unauthorized();
        if (store.getKb(userId.trim(), kbId) == null) return notFound("知识库不存在或无权访问");
        return ResponseEntity.ok(Map.of("items", store.listDocs(userId.trim(), kbId)));
    }

    @PostMapping("/kb/{kbId}/documents")
    public ResponseEntity<?> uploadDocument(
        @RequestHeader(value = "X-User-Id", required = false) String userId,
        @PathVariable String kbId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        if (isBlank(userId)) return unauthorized();
        String name = body == null ? "" : String.valueOf(body.getOrDefault("name", ""));
        String content = body == null ? "" : String.valueOf(body.getOrDefault("content", ""));
        DocumentService.IngestResult res = documentService.ingestDocument(userId.trim(), kbId, name, content, store);
        if (res.status() >= 400) {
            return ResponseEntity.status(res.status()).body(Map.of("code", "INGEST_REJECTED", "message", res.error()));
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("docId", res.docId());
        payload.put("deduplicated", res.deduplicated());
        payload.put("chunkCount", res.chunkCount());
        return ResponseEntity.status(res.status()).body(payload);
    }

    @GetMapping("/kb/{kbId}/documents/{docId}")
    public ResponseEntity<?> getDocument(
        @RequestHeader(value = "X-User-Id", required = false) String userId,
        @PathVariable String kbId,
        @PathVariable String docId
    ) {
        if (isBlank(userId)) return unauthorized();
        InMemoryRagStore.DocumentRecord doc = store.getDoc(userId.trim(), kbId, docId);
        if (doc == null) return notFound("文档不存在或无权访问");
        return ResponseEntity.ok(doc);
    }

    @PostMapping("/kb/{kbId}/retrieve")
    public ResponseEntity<?> retrieve(
        @RequestHeader(value = "X-User-Id", required = false) String userId,
        @PathVariable String kbId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        if (isBlank(userId)) return unauthorized();
        String query = body == null ? "" : String.valueOf(body.getOrDefault("query", ""));
        ChatService.RetrieveResult res = chatService.retrieveForTenant(userId.trim(), kbId, query, store);
        if (res.status() >= 400) {
            return ResponseEntity.status(res.status()).body(Map.of("code", "RETRIEVE_FORBIDDEN", "message", res.error()));
        }
        return ResponseEntity.ok(res);
    }

    @PostMapping(value = "/kb/{kbId}/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<StreamingResponseBody> chatSse(
        @RequestHeader(value = "X-User-Id", required = false) String userId,
        @PathVariable String kbId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        if (isBlank(userId)) {
            return ResponseEntity.status(401)
                .contentType(MediaType.APPLICATION_JSON)
                .body(out -> out.write("{\"code\":\"UNAUTHORIZED\",\"message\":\"缺少 X-User-Id 认证请求头\"}".getBytes(StandardCharsets.UTF_8)));
        }
        String query = body == null ? "" : String.valueOf(body.getOrDefault("query", ""));
        ChatService.RetrieveResult retrieval = chatService.retrieveForTenant(userId.trim(), kbId, query, store);
        if (retrieval.status() >= 400) {
            return ResponseEntity.status(retrieval.status())
                .contentType(MediaType.APPLICATION_JSON)
                .body(out -> out.write("{\"code\":\"CHAT_FORBIDDEN\",\"message\":\"知识库不存在或无权访问\"}".getBytes(StandardCharsets.UTF_8)));
        }

        List<String> tokens = retrieval.abstained()
            ? List.of("知识库中未检索到与该问题高相关的可靠依据，", "为防止幻觉编造，系统选择诚实拒答。")
            : List.of(
                "根据知识库检索结果，",
                retrieval.citations().getFirst().excerpt(),
                " [1]"
            );

        StreamingResponseBody stream = outputStream -> {
            AtomicBoolean aborted = new AtomicBoolean(false);
            try (OutputStreamWriter writer = new OutputStreamWriter(outputStream, StandardCharsets.UTF_8)) {
                chatService.streamChatSse(retrieval.citations(), tokens, aborted::get, frame -> {
                    try {
                        writer.write(frame);
                        writer.flush();
                    } catch (Exception ioEx) {
                        aborted.set(true);
                    }
                });
            }
        };

        return ResponseEntity.ok()
            .header(HttpHeaders.CACHE_CONTROL, "no-cache")
            .contentType(MediaType.parseMediaType("text/event-stream;charset=UTF-8"))
            .body(stream);
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static ResponseEntity<Map<String, String>> unauthorized() {
        return ResponseEntity.status(401).body(Map.of("code", "UNAUTHORIZED", "message", "缺少 X-User-Id 认证请求头"));
    }

    private static ResponseEntity<Map<String, String>> notFound(String message) {
        return ResponseEntity.status(404).body(Map.of("code", "NOT_FOUND", "message", message));
    }
}
