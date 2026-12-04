import type { HudModel } from '../arcade/types';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Gradients and colours come from game code, never from viewers; still, only allow safe CSS. */
const safeCss = (s: string): string => (/^[#\w\s(),.%-]*$/.test(s) ? s : '');

/**
 * Renders a game's HudModel into the arcade HUD. Each section is re-rendered only when its
 * content changes, so 60 fps updates don't thrash the DOM.
 */
export class ArcadeHud {
  private last = { stats: '', bars: '', board: '', center: '', hint: '' };

  constructor(private readonly root: HTMLElement) {}

  private part(id: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(`[data-part="${id}"]`)!;
  }

  render(h: HudModel): void {
    const stats = h.stats.map((s) => `<span><i>${esc(s.label)}</i><b class="mono">${esc(s.value)}</b></span>`).join('');
    if (stats !== this.last.stats) {
      this.last.stats = stats;
      this.part('stats').innerHTML = stats;
    }

    const bars = (h.bars ?? [])
      .map((b) => {
        const pct = Math.round(Math.max(0, Math.min(1, b.value)) * 1000) / 10;
        if (b.versus) {
          const v = b.versus;
          return `<div class="ah-bar versus"><div class="ah-bar-head"><b style="color:${safeCss(v.leftColor)}">${esc(v.left)}</b><span>${esc(b.label)}</span><b style="color:${safeCss(v.rightColor)}">${esc(v.right)}</b></div><div class="ah-track"><i style="width:${pct}%;background:${safeCss(v.leftColor)}"></i><i style="width:${100 - pct}%;background:${safeCss(v.rightColor)}"></i><em style="left:${pct}%"></em></div></div>`;
        }
        return `<div class="ah-bar"><div class="ah-bar-head"><b>${esc(b.label)}</b>${b.right ? `<span class="mono">${esc(b.right)}</span>` : ''}</div><div class="ah-track"><i style="width:${pct}%;background:${safeCss(b.color)}"></i></div></div>`;
      })
      .join('');
    if (bars !== this.last.bars) {
      this.last.bars = bars;
      this.part('bars').innerHTML = bars;
    }

    const board = h.board?.rows.length
      ? `<div class="pp-party-head"><b>${esc(h.board.title)}</b></div><ol class="pp-winners">${h.board.rows.map((r) => `<li class="${r.highlight ? 'hl' : ''}"><span>${esc(r.name)}</span><b class="mono">${esc(r.value)}</b></li>`).join('')}</ol>`
      : '';
    if (board !== this.last.board) {
      this.last.board = board;
      const el = this.part('board');
      el.innerHTML = board;
      el.hidden = !board;
    }

    const c = h.center;
    const center = c
      ? `<h3>${esc(c.title)}</h3>${c.sub ? `<p>${esc(c.sub)}</p>` : ''}${c.options ? `<div class="ah-options">${c.options.map((o) => `<div class="ah-opt ${o.state ?? ''}"><b>${esc(o.key)}</b><span>${esc(o.text)}</span></div>`).join('')}</div>` : ''}`
      : '';
    if (center !== this.last.center) {
      this.last.center = center;
      const el = this.part('center');
      el.innerHTML = center;
      el.hidden = !center;
      el.classList.toggle('quiz', !!c?.options);
    }

    if (h.chatHint !== this.last.hint) {
      this.last.hint = h.chatHint;
      this.part('hint').textContent = h.chatHint;
    }
  }

  reset(): void {
    this.last = { stats: '', bars: '', board: '', center: '', hint: '' };
  }
}
