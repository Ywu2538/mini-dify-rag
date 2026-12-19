import com.superunknown.minidify.rag.Chunker;
import com.superunknown.minidify.rag.RrfFusion;
import com.superunknown.minidify.service.ChatService;
import com.superunknown.minidify.service.DocumentService;
import com.superunknown.minidify.store.InMemoryRagStore;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * SuperUnknown Course Pipeline — Tamper-Protected Java 21 Black-Box Grader
 * Verified by SHA-256 fingerprint inside checks/manifest.json.
 * Enforces the exact same behavioral contract as the Node/TS verifier for rag-ingest-api & hybrid-search-sse-api.
 */
public final class JavaBlackBoxGrader {

    public static void main(String[] args) {
        if (args.length < 2) {
            fail("用法：JavaBlackBoxGrader <rag-ingest-api|hybrid-search-sse-api> <1|2|3>");
        }
        String module = args[0];
        int step = Integer.parseInt(args[1]);
        try {
            switch (module + ":" + step) {
                case "rag-ingest-api:1" -> verifyIngestStep1();
                case "rag-ingest-api:2" -> verifyIngestStep2();
                case "rag-ingest-api:3" -> verifyIngestStep3();
                case "hybrid-search-sse-api:1" -> verifySearchStep1();
                case "hybrid-search-sse-api:2" -> verifySearchStep2();
                case "hybrid-search-sse-api:3" -> verifySearchStep3();
                default -> fail("未知 Java 验收项：" + module + " --step=" + step);
            }
        } catch (AssertionError ex) {
            System.err.println(ex.getMessage());
            System.exit(1);
        } catch (Throwable ex) {
            String msg = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
            System.err.println(msg);
            System.exit(1);
        }
    }

    private static void verifyIngestStep1() {
        check(Chunker.splitChunks("", 400, 60).isEmpty(), "空字符串应返回空列表");
        String sample = "混合检索先执行 pgvector 语义向量召回，再结合 PostgreSQL 全文索引通过 RRF 融合排序。".repeat(12);
        List<Chunker.TextChunk> chunks = Chunker.splitChunks(sample, 100, 20);
        check(chunks.size() >= 5, "应产生多个重叠分块（当前仅 " + chunks.size() + " 块）");
        for (Chunker.TextChunk c : chunks) {
            String sliced = sample.substring(c.charStart(), c.charEnd());
            check(sliced.equals(c.content()), "text.substring(charStart, charEnd) 必须严格等于 content");
        }
        check(chunks.get(1).charStart() == 80, "滑窗步长应为 size - overlap = 80（实际：" + chunks.get(1).charStart() + "）");
        List<Chunker.TextChunk> edge = Chunker.splitChunks("abcdef", 4, 99);
        check(!edge.isEmpty(), "overlap >= size 时不能死循环或返回空");
    }

    private static void verifyIngestStep2() {
        InMemoryRagStore store = new InMemoryRagStore();
        DocumentService svc = new DocumentService();
        store.createKb("kb-1", "u1", "U1");
        store.createKb("kb-2", "u2", "U2");

        DocumentService.IngestResult badExt = svc.ingestDocument("u1", "kb-1", "malware.exe", "hi", store);
        check(badExt.status() == 400, "非法后缀 .exe 必须返回 400 拒绝");

        DocumentService.IngestResult first = svc.ingestDocument("u1", "kb-1", "a.md", "same content body", store);
        check(first.status() == 201, "首次入库应返回 status 201（实际：" + first.status() + "）");
        check(!first.deduplicated(), "首次入库 deduplicated 应为 false");

        DocumentService.IngestResult dup = svc.ingestDocument("u1", "kb-1", "renamed.md", "same content body", store);
        check(dup.deduplicated(), "同租户同知识库重复内容必须幂等去重（deduplicated=true）");
        check(store.listDocs("u1", "kb-1").size() == 1, "幂等去重后文档数量应保持为 1");

        DocumentService.IngestResult otherTenant = svc.ingestDocument("u2", "kb-2", "a.md", "same content body", store);
        check(!otherTenant.deduplicated(), "不同租户上传相同内容不能互相冲突");
    }

    private static void verifyIngestStep3() {
        InMemoryRagStore store = new InMemoryRagStore();
        DocumentService svc = new DocumentService();
        store.createKb("kb-tx", "u1", "TX");
        AtomicInteger seen = new AtomicInteger(0);
        boolean threw = false;
        try {
            svc.ingestDocument("u1", "kb-tx", "big.md", "测试单事务原子回滚。".repeat(60), store, chunk -> {
                if (seen.incrementAndGet() == 2) {
                    throw new RuntimeException("simulated chunk failure");
                }
            });
        } catch (RuntimeException ex) {
            if (ex.getMessage() != null && ex.getMessage().contains("simulated chunk failure")) {
                threw = true;
            } else {
                throw ex;
            }
        }
        check(threw, "分块写入抛错时必须向上传播异常，严禁吞掉异常假装成功");
        check(store.listDocs("u1", "kb-tx").isEmpty(), "事务失败后不得残留孤儿 document 记录");
        check(store.listChunks("u1", "kb-tx").isEmpty(), "事务失败后不得残留部分 chunks");
    }

    private static void verifySearchStep1() {
        List<RrfFusion.RankedHit> ranked = RrfFusion.mergeRrf(List.of("c1", "c2", "c3"), List.of("c2", "c4"), 60);
        check(!ranked.isEmpty() && "c2".equals(ranked.getFirst().id()), "同时被向量和全文命中的 c2 应排第一");
        double expected = 1.0 / 62.0 + 1.0 / 61.0;
        check(Math.abs(ranked.getFirst().score() - expected) < 1e-9, "RRF 必须使用 1-based 排名：1/(60+rank)");
        check(ranked.size() >= 2 && ranked.get(0).score() > ranked.get(1).score(), "结果必须按 RRF 分数降序排列");
    }

    private static void verifySearchStep2() {
        InMemoryRagStore store = new InMemoryRagStore();
        DocumentService docSvc = new DocumentService();
        ChatService chatSvc = new ChatService();
        store.createKb("kb-a", "u-a", "A");
        docSvc.ingestDocument("u-a", "kb-a", "spec.md", "RRF 融合公式 k=60 合并向量与全文检索。", store);

        ChatService.RetrieveResult cross = chatSvc.retrieveForTenant("u-b", "kb-a", "RRF", store);
        check(cross.status() == 403 || cross.status() == 404, "跨租户检索必须返回 403 或 404（实际：" + cross.status() + "）");
        check(cross.citations().isEmpty(), "跨租户访问不得返回任何 citations");

        ChatService.RetrieveResult unrelated = chatSvc.retrieveForTenant("u-a", "kb-a", "今天杭州西湖天气如何", store);
        check(unrelated.abstained(), "低分无命中必须诚实拒答（abstained=true）");
        check(unrelated.citations().isEmpty(), "诚实拒答不得编造 citations");

        ChatService.RetrieveResult hit = chatSvc.retrieveForTenant("u-a", "kb-a", "RRF 融合公式", store);
        check(hit.status() == 200 && !hit.abstained() && !hit.citations().isEmpty(), "命中知识库内容时应正常返回 citations");
    }

    private static void verifySearchStep3() {
        ChatService chatSvc = new ChatService();
        List<ChatService.Citation> citations = List.of(
            new ChatService.Citation(1, "doc_1", "rag.md", 0, 12, "RRF 融合公式", 0.032)
        );
        List<String> frames = new ArrayList<>();
        chatSvc.streamChatSse(citations, List.of("你好", "世界"), () -> false, frames::add);
        check(frames.size() >= 3, "应输出 citations、delta、done 至少 3 帧");
        check(frames.getFirst().startsWith("event: citations\n"), "首帧必须为 event: citations");
        check(frames.get(1).startsWith("event: delta\n"), "中间帧必须为 event: delta");
        check(frames.getLast().startsWith("event: done\n"), "末帧必须为 event: done");
        check(frames.stream().allMatch(f -> f.endsWith("\n\n")), "每帧必须以 \\n\\n 结束");

        AtomicBoolean aborted = new AtomicBoolean(false);
        List<String> partial = new ArrayList<>();
        ChatService.StreamResult stopRes = chatSvc.streamChatSse(citations, List.of("A", "B", "C"), aborted::get, frame -> {
            partial.add(frame);
            if (partial.size() == 2) aborted.set(true);
        });
        check(stopRes.aborted(), "中止信号触发时应返回 aborted=true");
        check(partial.stream().noneMatch(f -> f.startsWith("event: done")), "中止后不应再发送 done 帧");
    }

    private static void check(boolean cond, String message) {
        if (!cond) throw new AssertionError(message);
    }

    private static void fail(String message) {
        System.err.println(message);
        System.exit(1);
    }
}
