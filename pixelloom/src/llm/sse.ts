/**
 * Incremental Server-Sent Events parser. Feed it arbitrary text chunks; it emits one callback per
 * complete event with the joined `data:` lines. Comments and other fields are ignored.
 */
export function createSseParser(onData: (data: string) => void): (chunk: string) => void {
  let buffer = '';
  let dataLines: string[] = [];
  return (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.search(/\r\n|\r|\n/)) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + (buffer[nl] === '\r' && buffer[nl + 1] === '\n' ? 2 : 1));
      if (line === '') {
        if (dataLines.length) onData(dataLines.join('\n'));
        dataLines = [];
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(line[5] === ' ' ? 6 : 5));
      }
    }
  };
}

export type DeltaResult = { done: true } | { done: false; text: string };

/** Extracts the text delta from an OpenAI-compatible chat.completion.chunk payload. */
export function parseChatDelta(data: string): DeltaResult {
  if (data.trim() === '[DONE]') return { done: true };
  try {
    const json = JSON.parse(data) as {
      choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
      error?: { message?: string };
    };
    if (json.error) throw new LlmError(json.error.message ?? 'Model error');
    return { done: false, text: json.choices?.[0]?.delta?.content ?? '' };
  } catch (err) {
    if (err instanceof LlmError) throw err;
    return { done: false, text: '' }; // ignore keep-alives / malformed fragments
  }
}

export class LlmError extends Error {}
