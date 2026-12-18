export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export async function ingestDocument() {
  // TODO(rag-ingest-api step 2 & 3): SHA-256 幂等去重 + 单事务批量写入 chunks
  throw new Error("TODO: implement ingestDocument");
}
