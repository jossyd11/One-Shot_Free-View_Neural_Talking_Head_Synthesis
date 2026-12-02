/**
 * "Virtual camera" output window.
 *
 * Browsers can't register an OS-level webcam, so PIXELLOOM opens a chrome-free window that shows
 * only the composited output. Capture it in OBS (Window Capture) and press "Start Virtual Camera"
 * to use the avatar in Zoom, Meet, Discord, or Teams, or stream it directly from OBS.
 */
export class OutputWindow {
  private win: Window | null = null;
  private stream: MediaStream | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onChange: (open: boolean) => void,
  ) {}

  get isOpen(): boolean {
    return !!this.win && !this.win.closed;
  }

  open(): void {
    if (this.isOpen) {
      this.win!.focus();
      return;
    }
    const { width, height } = this.canvas;
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const win = window.open(
      '',
      'pixelloom-output',
      `popup,width=${Math.round(width * scale)},height=${Math.round(height * scale)}`,
    );
    if (!win) throw new Error('Pop-up blocked. Allow pop-ups for this site to open the output window.');
    this.win = win;
    const doc = win.document;
    doc.title = 'PIXELLOOM Output';
    doc.body.replaceChildren();
    const style = doc.createElement('style');
    style.textContent =
      'html,body{margin:0;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:contain;display:block}';
    doc.head.appendChild(style);
    const video = doc.createElement('video');
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    doc.body.appendChild(video);

    this.stream = this.canvas.captureStream(60);
    video.srcObject = this.stream;
    void video.play().catch(() => undefined);
    // Double-click toggles fullscreen inside the output window.
    video.addEventListener('dblclick', () => {
      if (doc.fullscreenElement) void doc.exitFullscreen();
      else void video.requestFullscreen();
    });

    this.poll = setInterval(() => !this.isOpen && this.cleanup(), 1000);
    win.addEventListener('pagehide', () => this.cleanup());
    this.onChange(true);
  }

  close(): void {
    this.win?.close();
    this.cleanup();
  }

  private cleanup(): void {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    const wasOpen = this.win !== null;
    this.win = null;
    if (wasOpen) this.onChange(false);
  }
}
