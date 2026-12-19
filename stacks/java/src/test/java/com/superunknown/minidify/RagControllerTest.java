package com.superunknown.minidify;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * End-to-end Spring Boot 3 HTTP + SSE contract verification matching docs/openapi.yaml & docs/sse-protocol.md.
 */
@SpringBootTest
@AutoConfigureMockMvc
class RagControllerTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void fullTenantIsolatedRagAndSseFlow() throws Exception {
        // 1. Health check
        mvc.perform(get("/api/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.ok").value(true))
            .andExpect(jsonPath("$.stack").value("java-spring-boot-3"));

        // 2. Missing X-User-Id rejected with 401
        mvc.perform(get("/api/kb"))
            .andExpect(status().isUnauthorized());

        // 3. Create KB as user-a
        String kbResp = mvc.perform(post("/api/kb")
                .header("X-User-Id", "user-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("name", "Java RAG KB"))))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        String kbId = json.readTree(kbResp).get("id").asText();

        // 4. Tenant user-b cannot see user-a's KB
        mvc.perform(get("/api/kb").header("X-User-Id", "user-b"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items.length()").value(0));

        // 5. Upload document & verify idempotent dedup
        String docContent = "RRF 混合检索通过 1/(60+rank) 融合 pgvector 语义向量与 PostgreSQL 全文检索。";
        String upResp = mvc.perform(post("/api/kb/{kbId}/documents", kbId)
                .header("X-User-Id", "user-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("name", "rag-java.md", "content", docContent))))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.deduplicated").value(false))
            .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        String docId = json.readTree(upResp).get("docId").asText();

        mvc.perform(post("/api/kb/{kbId}/documents", kbId)
                .header("X-User-Id", "user-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("name", "renamed.md", "content", docContent))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.deduplicated").value(true))
            .andExpect(jsonPath("$.docId").value(docId));

        // 6. Read original document back for citation drawer
        mvc.perform(get("/api/kb/{kbId}/documents/{docId}", kbId, docId).header("X-User-Id", "user-a"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content", containsString("pgvector")));

        // 7. Cross-tenant retrieve blocked with 404
        mvc.perform(post("/api/kb/{kbId}/retrieve", kbId)
                .header("X-User-Id", "user-b")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("query", "RRF"))))
            .andExpect(status().isNotFound());

        // 8. SSE streaming chat returns citations -> delta -> done
        MvcResult asyncRes = mvc.perform(post("/api/kb/{kbId}/chat", kbId)
                .header("X-User-Id", "user-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("query", "RRF 怎么融合 pgvector？"))))
            .andExpect(request().asyncStarted())
            .andReturn();

        mvc.perform(asyncDispatch(asyncRes))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Type", containsString("text/event-stream")))
            .andExpect(content().string(containsString("event: citations")))
            .andExpect(content().string(containsString("event: delta")))
            .andExpect(content().string(containsString("event: done")));
    }
}
