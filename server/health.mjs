/** Module 3: Real DB probe health check (returns 503 on probe failure). */
export async function checkHealth(queryFn = async () => ({ rows: [{ ok: 1 }] })) {
  try {
    await queryFn('SELECT 1');
    return {
      status: 200,
      body: {
        ok: true,
        vectorReady: true,
        mockLlm: process.env.MOCK_LLM !== 'false',
      },
    };
  } catch (err) {
    return {
      status: 503,
      body: {
        ok: false,
        vectorReady: false,
        error: err instanceof Error ? err.message : 'db_unavailable',
      },
    };
  }
}
