# 数据库索引与去重约束说明

1. **`idx_chunks_tenant` B-Tree `(user_id, kb_id)`**：强制租户隔离前缀过滤，避免检索热点路径做大表 JOIN。
2. **`idx_chunks_embedding_hnsw` HNSW `(embedding vector_cosine_ops)`**：近似最近邻语义召回，支持动态增量入库无需预训练聚类中心。
3. **`idx_chunks_tsv_gin` GIN `(tsv)`**：基于 `GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED` 自动维护，精准命中错误码与专有名词。
4. **`documents(user_id, kb_id, content_sha256)` UNIQUE**：单租户知识库内上传幂等去重，同时允许不同租户各自上传同名文档。
