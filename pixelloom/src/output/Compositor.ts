import { wrapText } from './text';
import type { ChatMessage } from '../chat/types';

export interface OverlayState {
  caption: { speaker: string; text: string; topic: ChatMessage | null } | null;
  chat: ChatMessage[];
  showCaptions: boolean;
  showChat: boolean;
}

const PLATFORM_COLORS: Record<string, string> = { twitch: '#a970ff', youtube: '#ff4e45', local: '#25d0ee' };
const CHAT_TTL_MS = 45_000;

/**
 * Produces the final broadcast frame: 3D render + captions + chat overlay on a fixed-size 2D
 * canvas. Everything that leaves PIXELLOOM (preview, popout, recording, WHIP) reads this canvas,
 * so what you see is exactly what viewers get.
 */
export class Compositor {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private captionAlpha = 0;
  private lastCaption: OverlayState['caption'] = null;

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'output-canvas';
    const ctx = this.canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.resize(width, height);
  }

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
  }

  get width(): number {
    return this.canvas.width;
  }

  get height(): number {
    return this.canvas.height;
  }

  draw(source: CanvasImageSource, overlay: OverlayState, dt: number, now = Date.now()): void {
    const { ctx, width: w, height: h } = this;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    const unit = Math.min(w, h) / 720; // scale UI with resolution
    if (overlay.showChat && overlay.chat.length) this.drawChat(overlay.chat, unit, now);

    // Fade captions in/out instead of popping.
    if (overlay.caption) this.lastCaption = overlay.caption;
    const target = overlay.caption && overlay.showCaptions ? 1 : 0;
    this.captionAlpha += (target - this.captionAlpha) * (1 - Math.exp(-12 * dt));
    if (this.captionAlpha > 0.02 && this.lastCaption) this.drawCaption(this.lastCaption, unit);
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  private drawCaption(c: NonNullable<OverlayState['caption']>, u: number): void {
    const { ctx, width: w, height: h } = this;
    const portrait = h > w;
    const boxW = Math.min(w - 48 * u, (portrait ? 980 : 1000) * u);
    const fontPx = Math.round(30 * u);
    ctx.save();
    ctx.globalAlpha = this.captionAlpha;
    ctx.font = `600 ${fontPx}px Inter, system-ui, sans-serif`;
    const lines = wrapText(c.text, boxW - 56 * u, (s) => ctx.measureText(s).width, 3);
    const lineH = fontPx * 1.3;
    const pad = 22 * u;
    let topicH = 0;
    let topicLine = '';
    if (c.topic) {
      ctx.font = `500 ${Math.round(20 * u)}px Inter, system-ui, sans-serif`;
      topicLine = wrapText(`${c.topic.user}: ${c.topic.text}`, boxW - 56 * u, (s) => ctx.measureText(s).width, 1)[0] ?? '';
      topicH = 34 * u;
    }
    const boxH = pad * 2 + lines.length * lineH + topicH;
    const x = (w - boxW) / 2;
    const y = h - boxH - (portrait ? 220 : 40) * u;

    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 30 * u;
    this.roundRect(x, y, boxW, boxH, 22 * u);
    ctx.fillStyle = 'rgba(13, 8, 30, 0.82)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2 * u;
    const grad = ctx.createLinearGradient(x, y, x + boxW, y);
    grad.addColorStop(0, '#7c4dff');
    grad.addColorStop(1, '#25d0ee');
    ctx.strokeStyle = grad;
    ctx.stroke();

    // Name pill
    ctx.font = `700 ${Math.round(18 * u)}px "Space Grotesk", Inter, sans-serif`;
    const name = c.speaker.toUpperCase();
    const pillW = ctx.measureText(name).width + 28 * u;
    this.roundRect(x + 24 * u, y - 16 * u, pillW, 32 * u, 16 * u);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = '#08051a';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x + 38 * u, y);

    let ty = y + pad + 6 * u;
    if (topicLine) {
      ctx.font = `500 ${Math.round(20 * u)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#a69ccb';
      ctx.fillText(`↳ ${topicLine}`, x + 28 * u, ty + 8 * u);
      ty += topicH;
    }
    ctx.font = `600 ${fontPx}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = '#f1edff';
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => ctx.fillText(line, x + 28 * u, ty + i * lineH));
    ctx.restore();
  }

  private drawChat(messages: ChatMessage[], u: number, now: number): void {
    const { ctx, width: w, height: h } = this;
    const portrait = h > w;
    const colW = portrait ? w - 48 * u : Math.min(420 * u, w * 0.32);
    const x = portrait ? 24 * u : w - colW - 24 * u;
    const fontPx = Math.round(19 * u);
    const lineH = fontPx * 1.35;
    let y = portrait ? 140 * u : 24 * u;
    ctx.save();
    ctx.textBaseline = 'top';
    for (const m of messages.slice(-6)) {
      const age = now - m.ts;
      if (age > CHAT_TTL_MS) continue;
      const alpha = age > CHAT_TTL_MS - 5000 ? (CHAT_TTL_MS - age) / 5000 : 1;
      ctx.font = `500 ${fontPx}px Inter, system-ui, sans-serif`;
      const lines = wrapText(m.text, colW - 32 * u, (s) => ctx.measureText(s).width, 2);
      const bh = 16 * u + lineH * (lines.length + 1);
      ctx.globalAlpha = alpha * 0.9;
      this.roundRect(x, y, colW, bh, 14 * u);
      ctx.fillStyle = 'rgba(13, 8, 30, 0.72)';
      ctx.fill();
      ctx.fillStyle = PLATFORM_COLORS[m.platform] ?? '#7c4dff';
      ctx.fillRect(x, y + 10 * u, 4 * u, bh - 20 * u);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${fontPx}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = m.color ?? '#c9b8ff';
      ctx.fillText(m.user.slice(0, 28), x + 16 * u, y + 8 * u);
      ctx.font = `500 ${fontPx}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#f1edff';
      lines.forEach((l, i) => ctx.fillText(l, x + 16 * u, y + 8 * u + lineH * (i + 1)));
      y += bh + 10 * u;
    }
    ctx.restore();
  }
}
