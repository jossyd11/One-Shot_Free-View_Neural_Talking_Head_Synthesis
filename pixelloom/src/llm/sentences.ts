/**
 * Turns a token stream into speakable sentences so TTS can start before the model finishes.
 * A sentence ends at . ! ? … or a newline followed by whitespace (so "3.5" or "e.g.x" don't split).
 * Very short fragments are merged with the next one; very long ones are split at a comma or space.
 */
export class SentenceChunker {
  private buffer = '';

  constructor(
    private readonly minChars = 18,
    private readonly maxChars = 220,
  ) {}

  push(token: string): string[] {
    this.buffer += token;
    const out: string[] = [];
    for (;;) {
      const cut = this.findCut();
      if (cut < 0) break;
      const piece = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut);
      if (piece) out.push(piece);
    }
    return out;
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = '';
    return rest ? [rest] : [];
  }

  private findCut(): number {
    const re = /[.!?…]+["')\]]*\s|\n/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buffer))) {
      const end = m.index + m[0].length;
      if (this.buffer.slice(0, end).trim().length >= this.minChars) return end;
    }
    if (this.buffer.length > this.maxChars) {
      const window = this.buffer.slice(0, this.maxChars);
      const comma = window.lastIndexOf(', ');
      if (comma > this.minChars) return comma + 2;
      const space = window.lastIndexOf(' ');
      return space > this.minChars ? space + 1 : this.maxChars;
    }
    return -1;
  }
}
