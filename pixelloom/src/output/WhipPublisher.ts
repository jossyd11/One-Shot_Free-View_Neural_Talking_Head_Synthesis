import { tr } from '../i18n';

export type WhipState = 'idle' | 'connecting' | 'live' | 'error';

/**
 * WebRTC-HTTP Ingestion Protocol (RFC 9725) publisher. Sends the output canvas + audio mix straight
 * from the browser to any WHIP ingest (Cloudflare Stream, LiveKit, Dolby.io, Twitch WHIP, or a
 * self-hosted MediaMTX/OvenMediaEngine), so you can go live without OBS.
 */
export class WhipPublisher {
  private pc: RTCPeerConnection | null = null;
  private resourceUrl: string | null = null;
  private token = '';
  private tracks: MediaStreamTrack[] = [];
  private _state: WhipState = 'idle';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly audioTracks: () => MediaStreamTrack[],
    private readonly onState: (s: WhipState, detail?: string) => void,
  ) {}

  get state(): WhipState {
    return this._state;
  }

  private setState(s: WhipState, detail?: string): void {
    this._state = s;
    this.onState(s, detail);
  }

  async start(endpoint: string, token: string, opts: { fps?: number; maxBitrate?: number } = {}): Promise<void> {
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new Error('Enter a valid WHIP endpoint URL.');
    }
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
      throw new Error('WHIP endpoints must use HTTPS.');
    }
    await this.stop();
    this.setState('connecting');
    this.token = token;

    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
    this.pc = pc;
    this.tracks = [...this.canvas.captureStream(opts.fps ?? 30).getVideoTracks(), ...this.audioTracks()];
    const stream = new MediaStream(this.tracks);
    for (const track of this.tracks) {
      pc.addTransceiver(track, {
        direction: 'sendonly',
        streams: [stream],
        sendEncodings: track.kind === 'video' ? [{ maxBitrate: opts.maxBitrate ?? 4_500_000, maxFramerate: opts.fps ?? 30 }] : undefined,
      });
    }
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'connected') this.setState('live');
      else if (pc.connectionState === 'failed') this.setState('error', tr('Connection to the ingest server failed.'));
      else if (pc.connectionState === 'disconnected') this.setState('connecting', tr('Connection unstable…'));
    };

    try {
      await pc.setLocalDescription(await pc.createOffer());
      await waitForIce(pc, 2500);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/sdp', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: pc.localDescription!.sdp,
      });
      if (res.status !== 201 && res.status !== 200) {
        throw new Error(`Ingest rejected the stream (${res.status}). ${(await res.text()).slice(0, 160)}`);
      }
      const location = res.headers.get('location');
      this.resourceUrl = location ? new URL(location, url).toString() : null;
      await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
    } catch (err) {
      await this.stop();
      const msg = err instanceof TypeError ? 'Network/CORS error reaching the WHIP endpoint.' : (err as Error).message;
      this.setState('error', msg);
      throw new Error(msg);
    }
  }

  async stop(): Promise<void> {
    const resource = this.resourceUrl;
    this.resourceUrl = null;
    if (resource) {
      // Tell the server to tear down the session (best effort).
      await fetch(resource, {
        method: 'DELETE',
        headers: this.token ? { authorization: `Bearer ${this.token}` } : {},
      }).catch(() => undefined);
    }
    this.pc?.close();
    this.pc = null;
    this.tracks.forEach((t) => t.stop());
    this.tracks = [];
    if (this._state !== 'idle' && this._state !== 'error') this.setState('idle');
  }
}

function waitForIce(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = (): void => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}
