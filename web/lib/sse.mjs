/** Module 4c Steps 1 & 2: Chunk-buffered UTF-8 SSE parser and 4-state stream controller. */
export function parseSseFrame(frame) {
  let event = 'message';
  const dataLines = [];
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  const raw = dataLines.join('\n');
  let data = raw;
  try { data = JSON.parse(raw); } catch { /* plain text payload */ }
  return { event, data };
}

export async function* readSse(stream) {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      if (frame.trim()) yield parseSseFrame(frame);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) yield parseSseFrame(buffer);
}

export function createChatStreamController() {
  let state = 'idle';
  let text = '';
  let citations = [];
  let controller = null;

  return {
    getSnapshot() {
      return { state, text, citations };
    },
    stop() {
      if (controller) controller.abort();
      if (state === 'streaming') state = 'aborted';
    },
    async run(streamFactory) {
      controller = new AbortController();
      state = 'streaming';
      text = '';
      citations = [];
      try {
        const stream = await streamFactory(controller.signal);
        for await (const frame of readSse(stream)) {
          if (controller.signal.aborted) {
            state = 'aborted';
            return this.getSnapshot();
          }
          if (frame.event === 'citations' && Array.isArray(frame.data)) citations = frame.data;
          else if (frame.event === 'delta' && frame.data?.text) text += frame.data.text;
          else if (frame.event === 'done') state = 'idle';
        }
        if (state === 'streaming') state = controller.signal.aborted ? 'aborted' : 'idle';
      } catch (err) {
        state = err?.name === 'AbortError' || controller.signal.aborted ? 'aborted' : 'error';
      }
      return this.getSnapshot();
    },
  };
}
