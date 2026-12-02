/** Records the output canvas (plus the studio audio mix) to a video file. */
export class Recorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private tracks: MediaStreamTrack[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly audioTracks: () => MediaStreamTrack[],
  ) {}

  get recording(): boolean {
    return this.rec?.state === 'recording';
  }

  get elapsedSeconds(): number {
    return this.recording ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  start(fps = 30): void {
    if (this.recording) return;
    if (typeof MediaRecorder === 'undefined') throw new Error('Recording is not supported in this browser.');
    const audio = this.audioTracks();
    const types = audio.length
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const mimeType = types.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const video = this.canvas.captureStream(fps).getVideoTracks();
    this.tracks = [...video, ...audio];
    const stream = new MediaStream(this.tracks);
    this.chunks = [];
    this.rec = new MediaRecorder(stream, { mimeType: mimeType || undefined, videoBitsPerSecond: 8_000_000 });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.onstop = () => {
      this.tracks.forEach((t) => t.stop());
      this.tracks = [];
      const type = this.rec?.mimeType || mimeType || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      download(new Blob(this.chunks, { type }), `pixelloom-${fileStamp()}.${ext}`);
    };
    this.startedAt = performance.now();
    this.rec.start(250);
  }

  stop(): void {
    if (this.recording) this.rec?.stop();
  }
}

export const fileStamp = (): string => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
