/**
 * Drives the render loop. Uses requestAnimationFrame while the studio tab is visible, and a Web
 * Worker timer when it's hidden. Browsers pause rAF in background tabs, which would otherwise
 * freeze the output window, recordings, and WHIP broadcasts the moment you switch to OBS.
 */
export class FrameClock {
  private raf = 0;
  private worker: Worker | null = null;
  private running = false;

  constructor(
    private readonly onFrame: (nowMs: number) => void,
    private readonly backgroundFps = 30,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    this.onVisibility();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.worker?.terminate();
    this.worker = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private readonly onVisibility = (): void => {
    cancelAnimationFrame(this.raf);
    if (document.hidden) this.startWorker();
    else {
      this.worker?.postMessage(0);
      this.raf = requestAnimationFrame(this.loop);
    }
  };

  private readonly loop = (now: number): void => {
    if (!this.running || document.hidden) return;
    this.onFrame(now);
    this.raf = requestAnimationFrame(this.loop);
  };

  private startWorker(): void {
    if (!this.worker) {
      // Inline worker: avoids a separate bundle entry and works on any static host.
      const src = 'let id=0;onmessage=e=>{clearInterval(id);if(e.data>0)id=setInterval(()=>postMessage(0),1000/e.data)}';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      setTimeout(() => URL.revokeObjectURL(url), 5000); // after the worker script has loaded
      this.worker.onmessage = () => this.running && document.hidden && this.onFrame(performance.now());
    }
    this.worker.postMessage(this.backgroundFps);
  }
}
