import { RESOLUTIONS, SecretStore, SettingsStore, parseList } from './settings';
import { Emitter, type StudioEvents } from './events';
import { FrameClock } from './FrameClock';
import { FaceTracker } from '../tracking/FaceTracker';
import { FrameProcessor } from '../tracking/FrameProcessor';
import { mixFrame } from '../tracking/mixFrame';
import { EMPTY_FRAME, type TrackingFrame } from '../tracking/types';
import { AvatarStage } from '../avatar/AvatarStage';
import { ProceduralAvatar } from '../avatar/ProceduralAvatar';
import { createAvatar, fetchAvatarBytes, type LoadProgress } from '../avatar/AvatarLoader';
import { AvatarLibrary } from '../avatar/library';
import { parseAvatarSource } from '../avatar/assetSource';
import { isGreeting } from '../avatar/rig';
import type { GestureName } from '../avatar/Avatar';
import { EmotionTimeline } from '../avatar/EmotionTimeline';
import { AudioEngine } from '../audio/AudioEngine';
import { BrowserSpeech, CloudSpeech, Speaker, type SpeechEngine } from '../audio/speech';
import { ChatHub } from '../chat/ChatHub';
import { TwitchChat } from '../chat/TwitchChat';
import { YouTubeChat } from '../chat/YouTubeChat';
import type { ChatMessage } from '../chat/types';
import { StreamerBrain, type BrainConfig } from '../llm/StreamerBrain';
import type { LlmEndpoint } from '../llm/LlmClient';
import { Compositor, type OverlayState } from '../output/Compositor';
import { Recorder, download, fileStamp } from '../output/Recorder';
import { OutputWindow } from '../output/OutputWindow';
import { WhipPublisher } from '../output/WhipPublisher';
import { MusicController } from '../music/MusicController';
import { VibeController } from '../vibes/VibeController';
import { BodyController } from '../body/BodyController';
import { tr } from '../i18n';

export interface ProxyInfo {
  available: boolean;
  llm: boolean;
  tts: boolean;
  tokenRequired: boolean;
  model: string;
}

const joinUrl = (base: string, path: string): string => `${base.replace(/\/+$/, '')}/${path}`;

/**
 * Composition root. Owns every service and the frame loop; UI panels talk to it through its
 * public methods and the typed event bus.
 */
export class Studio {
  readonly events = new Emitter<StudioEvents>();
  readonly store = new SettingsStore();
  readonly secrets = new SecretStore();

  readonly video: HTMLVideoElement;
  readonly tracker: FaceTracker;
  private readonly processor = new FrameProcessor();
  readonly stage: AvatarStage;
  readonly compositor: Compositor;
  readonly audio = new AudioEngine();
  private readonly browserSpeech: BrowserSpeech;
  private readonly cloudSpeech: CloudSpeech;
  readonly speaker: Speaker;
  readonly chat = new ChatHub();
  readonly library = new AvatarLibrary(safeLocalStorage());
  private avatarLoad: AbortController | null = null;
  private lastGestureAt = -Infinity;
  readonly brain: StreamerBrain;
  private readonly emotions = new EmotionTimeline();
  readonly recorder: Recorder;
  readonly outputWindow: OutputWindow;
  readonly whip: WhipPublisher;
  readonly music: MusicController;
  readonly vibes: VibeController;
  readonly body: BodyController;
  private readonly clock: FrameClock;

  private overlay: OverlayState = { caption: null, chat: [], showCaptions: true, showChat: true };
  private topic: ChatMessage | null = null;
  private face: TrackingFrame = EMPTY_FRAME;
  private lastFaceAt = 0;
  private last = performance.now();
  private statAt = this.last;
  private brainAt = 0;
  private frames = 0;
  private trackFrames = 0;
  proxy: ProxyInfo = { available: false, llm: false, tts: false, tokenRequired: false, model: '' };

  constructor(video: HTMLVideoElement) {
    this.video = video;
    const s = this.store.value;
    const res = RESOLUTIONS[s.resolution];
    this.tracker = new FaceTracker(video);
    this.body = new BodyController(video, this.store, this.events, () => this.tracker.running);
    this.stage = new AvatarStage(s, res.width, res.height);
    this.stage.setAvatar(new ProceduralAvatar());
    this.compositor = new Compositor(res.width, res.height);

    this.browserSpeech = new BrowserSpeech(() => ({
      voiceURI: this.store.value.ttsVoice,
      rate: this.store.value.ttsRate,
      pitch: this.store.value.ttsPitch,
    }));
    this.cloudSpeech = new CloudSpeech(this.audio, (text) => this.ttsRequest(text));
    this.speaker = new Speaker(() => this.speechEngine(), {
      onSentence: (text) => {
        this.overlay.caption = text ? { speaker: this.store.value.personaName || 'Loomie', text, topic: this.topic } : null;
        if (text && isGreeting(text)) this.gesture('wave');
        this.events.emit('speaking', { text });
      },
      // Voice problems are not AI problems: report them separately so the AI chip stays accurate.
      onError: (err) => this.events.emit('speechError', { message: err instanceof Error ? err.message : String(err) }),
    });

    this.brain = new StreamerBrain({
      config: () => this.brainConfig(),
      endpoint: () => this.llmEndpoint(),
      speaker: this.speaker,
      onState: (state, detail) => this.events.emit('brain', { state, detail }),
      onEmotion: (e) => {
        this.emotions.trigger(e, performance.now() / 1000);
        if (e === 'happy') this.gesture(Math.random() < 0.5 ? 'cheer' : 'clap');
      },
      onTopic: (msg) => (this.topic = msg),
    });

    const audioTracks = (): MediaStreamTrack[] => this.audio.outputAudioTracks();
    this.recorder = new Recorder(this.compositor.canvas, audioTracks);
    this.outputWindow = new OutputWindow(this.compositor.canvas, (open) => this.events.emit('outputWindow', { open }));
    this.whip = new WhipPublisher(this.compositor.canvas, audioTracks, (state, detail) => this.events.emit('whip', { state, detail }));

    this.music = new MusicController(this.audio, this.store, this.events);
    this.vibes = new VibeController(
      this.music,
      this.store,
      this.events,
      (vibe) => {
        // One reaction per song per vibe: emotion, gesture (when not dancing), and a line.
        const r = vibe.reaction;
        if (r.emotion !== 'none') this.emotions.trigger(r.emotion, performance.now() / 1000);
        if (r.gesture !== 'none') this.gesture(r.gesture, true);
        if (r.line.trim()) {
          this.topic = null;
          this.speaker.enqueue(r.line);
        }
      },
      safeLocalStorage(),
    );

    this.chat.onMessage((msg) => {
      // Viewers can start/stop the dance with !dance when the streamer allows it.
      if (this.store.value.chatDance && !msg.isHost && /^!dance\b/i.test(msg.text.trim()) && this.music.player.playing) {
        this.music.setDanceOverride(!this.music.dancing);
      }
      const queued = this.brain.offer(msg);
      this.overlay.chat = this.chat.recent(6);
      this.events.emit('chat', { msg, queued });
    });
    this.chat.onState((platform, state, detail) => this.events.emit('chatState', { platform, state, detail }));

    this.store.subscribe((st, key) => {
      this.stage.applySettings(st);
      if (key === 'resolution') this.applyResolution();
      if (key === 'micToOutput') this.audio.setMicToOutput(st.micToOutput);
      if (key === 'micId' && this.audio.micActive) void this.startMic();
      if (key === 'cameraId' && this.tracker.running) void this.startCamera();
    });
    this.audio.setMicToOutput(s.micToOutput);
    this.clock = new FrameClock((now) => this.tick(now));
  }

  start(): void {
    this.clock.start(); // the AI panel runs checkProxy() once on load
    void this.music.init();
    void this.vibes.init();
    const saved = this.store.value.avatarSource;
    if (saved !== 'builtin') {
      this.selectAvatar(saved).catch((err) => {
        this.events.emit('avatarError', { id: saved, message: err instanceof Error ? err.message : String(err) });
        this.selectAvatar('builtin').catch(() => undefined);
      });
    }
  }

  // ---------------------------------------------------------------- camera / mic
  async startCamera(): Promise<void> {
    this.events.emit('loading', { text: tr('Loading face model… first run downloads ~4 MB') });
    try {
      await this.tracker.start(this.store.value.cameraId || undefined);
      this.processor.reset();
      this.events.emit('camera', { running: true });
      void this.body.sync();
    } finally {
      this.events.emit('loading', { text: null });
    }
  }

  stopCamera(): void {
    this.tracker.stop();
    this.processor.reset();
    this.face = EMPTY_FRAME;
    this.events.emit('camera', { running: false });
    void this.body.sync();
  }

  async startMic(): Promise<void> {
    await this.audio.startMic(this.store.value.micId || undefined);
    this.events.emit('mic', { running: true });
  }

  stopMic(): void {
    this.audio.stopMic();
    this.events.emit('mic', { running: false });
  }

  // ---------------------------------------------------------------- avatars
  /**
   * Switches to a library avatar (built-in, VRM sample, IPFS CID or URL). The download is
   * cancelled if another avatar is picked meanwhile; the choice is remembered for next time.
   */
  async selectAvatar(id: string): Promise<void> {
    this.avatarLoad?.abort();
    if (id === 'builtin') {
      this.avatarLoad = null;
      this.stage.setAvatar(new ProceduralAvatar());
      this.store.set('avatarSource', 'builtin');
      this.adoptPersona('Loomie');
      this.events.emit('avatar', { id, label: 'Loomie', capabilities: this.stage.current?.capabilities ?? null });
      return;
    }
    const entry = this.library.get(id);
    const src = entry?.source ? parseAvatarSource(entry.source) : null;
    if (!entry || !src) throw new Error('Unknown avatar.');
    const fallback = entry.fallback ? parseAvatarSource(entry.fallback) : null;
    const ctrl = new AbortController();
    this.avatarLoad = ctrl;
    this.events.emit('loading', { text: src.kind === 'ipfs' ? tr('Downloading {name} from IPFS…', { name: entry.label }) : tr('Downloading {name}…', { name: entry.label }), progress: 0 });
    const opts = {
      gateway: this.store.value.ipfsGateway,
      signal: ctrl.signal,
      onProgress: (p: LoadProgress): void => {
        const mb = (n: number): string => (n / 1e6).toFixed(1);
        const text = p.cached
          ? tr('Loading {name} from cache…', { name: entry.label })
          : tr('Downloading {name} · {size} MB · {host}', { name: entry.label, size: `${mb(p.loaded)}${p.total ? ` / ${mb(p.total)}` : ''}`, host: p.host === 'this site' ? tr('this site') : p.host });
        this.events.emit('loading', { text, progress: p.total && p.loaded <= p.total ? p.loaded / p.total : null });
      },
    };
    try {
      // Try the main copy, then the backup (e.g. IPFS for a bundled file). Both have to fail to fail.
      let bytes: ArrayBuffer;
      try {
        bytes = (await fetchAvatarBytes(src, opts)).bytes;
      } catch (err) {
        if (!fallback || ctrl.signal.aborted) throw err;
        bytes = (await fetchAvatarBytes(fallback, opts)).bytes;
      }
      this.events.emit('loading', { text: tr('Preparing {name}…', { name: entry.label }), progress: null });
      const avatar = await createAvatar(bytes);
      if (ctrl.signal.aborted) return avatar.dispose();
      this.stage.setAvatar(avatar);
      this.store.set('avatarSource', id);
      if (entry.persona) this.adoptPersona(entry.persona);
      this.events.emit('avatar', { id, label: entry.label, capabilities: avatar.capabilities ?? null });
    } finally {
      if (this.avatarLoad === ctrl) {
        this.avatarLoad = null;
        this.events.emit('loading', { text: null });
      }
    }
  }

  /** Renames the AI co-host to match the character, unless the user picked their own name. */
  private adoptPersona(name: string): void {
    const current = this.store.value.personaName.trim();
    const defaults = this.library.entries().map((e) => e.persona).filter(Boolean);
    if (!current || defaults.includes(current)) this.store.set('personaName', name);
  }

  /** Loads a dropped .glb/.vrm file (not remembered across reloads). */
  async loadFile(file: File): Promise<void> {
    this.avatarLoad?.abort();
    this.avatarLoad = null;
    this.events.emit('loading', { text: tr('Loading {name}…', { name: file.name }), progress: null });
    try {
      const avatar = await createAvatar(await file.arrayBuffer());
      this.stage.setAvatar(avatar);
      this.events.emit('avatar', { id: 'file', label: file.name, capabilities: avatar.capabilities ?? null });
    } finally {
      this.events.emit('loading', { text: null });
    }
  }

  /** Plays a body gesture if the avatar has one; rate-limited so the AI doesn't flail. */
  gesture(name: GestureName, force = false): boolean {
    const now = performance.now();
    if (this.music.dancing) return false; // the dance owns the arms
    if (!force && now - this.lastGestureAt < 8000) return false;
    const ok = this.stage.gesture(name);
    if (ok) this.lastGestureAt = now;
    return ok;
  }

  // ---------------------------------------------------------------- speech / AI
  private speechEngine(): SpeechEngine | null {
    const e = this.store.value.ttsEngine;
    return e === 'off' ? null : e === 'cloud' ? this.cloudSpeech : this.browserSpeech;
  }

  /** Make the avatar say a line (no LLM). */
  say(text: string): void {
    void this.audio.resume();
    this.topic = null;
    this.speaker.enqueue(text);
  }

  /** Host asks the co-host something on stream. */
  ask(text: string): void {
    void this.audio.resume();
    const msg: ChatMessage = {
      id: `host-${Date.now()}`, platform: 'local', user: 'You', color: null, text,
      ts: Date.now(), isMod: true, isSub: false, isHost: true,
    };
    this.chat.push(msg);
  }

  hush(): void {
    this.brain.stop();
    this.speaker.cancel();
  }

  private brainConfig(): BrainConfig {
    const s = this.store.value;
    return {
      trigger: s.triggerMode,
      commandPrefix: s.commandPrefix,
      personaName: s.personaName,
      blocklist: parseList(s.blocklist),
      ignoreUsers: parseList(s.ignoreUsers),
      systemPrompt: [s.systemPrompt, s.aiKnowsMusic ? this.music.nowPlayingContext() : null, s.aiKnowsMusic ? this.vibes.context() : null]
        .filter(Boolean)
        .join('\n'),
      cooldownMs: s.cooldownSec * 1000,
      idleChatter: s.idleChatter,
      idleChatterMs: s.idleChatterSec * 1000,
    };
  }

  llmEndpoint(): LlmEndpoint {
    const s = this.store.value;
    if (s.aiMode === 'proxy') {
      const token = this.secrets.get('proxyToken');
      return { url: '/api/llm', headers: token ? { 'x-pixelloom-token': token } : {}, model: s.aiModel.trim() };
    }
    const key = this.secrets.get('aiKey');
    return {
      url: joinUrl(s.aiBaseUrl.trim() || 'https://api.openai.com/v1', 'chat/completions'),
      headers: key ? { authorization: `Bearer ${key}` } : {},
      model: s.aiModel.trim(),
    };
  }

  private ttsRequest(text: string): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
    const s = this.store.value;
    if (s.aiMode === 'proxy') {
      const token = this.secrets.get('proxyToken');
      return { url: '/api/tts', headers: token ? { 'x-pixelloom-token': token } : {}, body: { input: text, voice: s.cloudVoice } };
    }
    const key = this.secrets.get('aiKey');
    return {
      url: joinUrl(s.aiBaseUrl.trim() || 'https://api.openai.com/v1', 'audio/speech'),
      headers: key ? { authorization: `Bearer ${key}` } : {},
      body: { model: 'tts-1', input: text, voice: s.cloudVoice, response_format: 'mp3' },
    };
  }

  async checkProxy(): Promise<ProxyInfo> {
    try {
      const res = await fetch('/api/config', { headers: { accept: 'application/json' } });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.includes('json')) throw new Error('no proxy');
      const j = (await res.json()) as Partial<ProxyInfo>;
      this.proxy = { available: true, llm: !!j.llm, tts: !!j.tts, tokenRequired: !!j.tokenRequired, model: j.model ?? '' };
    } catch {
      this.proxy = { available: false, llm: false, tts: false, tokenRequired: false, model: '' };
    }
    return this.proxy;
  }

  // ---------------------------------------------------------------- chat
  connectTwitch(): void {
    this.chat.attach(new TwitchChat(this.store.value.twitchChannel, this.chat.eventsFor('twitch')));
  }

  connectYouTube(): void {
    this.chat.attach(new YouTubeChat(this.store.value.youtubeVideoId, this.secrets.get('youtubeKey'), this.chat.eventsFor('youtube')));
  }

  // ---------------------------------------------------------------- output
  private applyResolution(): void {
    const { width, height } = RESOLUTIONS[this.store.value.resolution];
    this.stage.setResolution(width, height);
    this.compositor.resize(width, height);
  }

  toggleRecording(): void {
    if (this.recorder.recording) this.recorder.stop();
    else {
      void this.audio.resume();
      this.recorder.start();
    }
    this.events.emit('recording', { on: this.recorder.recording });
  }

  async snapshot(): Promise<void> {
    const blob = await new Promise<Blob | null>((r) => this.compositor.canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('Could not capture the frame');
    download(blob, `pixelloom-${fileStamp()}.png`);
  }

  async goLive(): Promise<void> {
    await this.audio.resume();
    await this.whip.start(this.store.value.whipUrl, this.secrets.get('whipToken'));
  }

  // ---------------------------------------------------------------- frame loop
  private tick(nowMs: number): void {
    const dt = Math.min(0.1, Math.max(0, (nowMs - this.last) / 1000));
    this.last = nowMs;
    const t = nowMs / 1000;
    const s = this.store.value;

    if (this.tracker.running) {
      const res = this.tracker.detect(nowMs);
      if (res) {
        this.trackFrames++;
        this.face = this.processor.process(res.raw, s, t);
        if (this.face.hasFace) this.lastFaceAt = nowMs;
      }
    }

    const mic = this.audio.micVisemes({ gain: s.micGain, gate: s.micGate }, dt);
    const cur = this.music.current;
    this.vibes.frame(cur?.id ?? null, this.music.player.audiblePosition, this.music.player.playing);
    const dance = this.music.frame(dt, this.speaker.speaking);
    const bodyState = this.body.frame(nowMs, dt);
    const body = bodyState
      ? { ...bodyState, armWeight: s.bodyDuringDance === 'dance' ? 1 - (dance?.weight ?? 0) : 1 }
      : null;
    const frame = mixFrame({
      face: this.face,
      mic,
      speech: this.speaker.visemes(dt),
      aiSpeaking: this.speaker.speaking,
      mode: s.lipSyncMode,
      emotion: this.emotions.sample(t),
      eyeTracking: s.eyeTracking,
      dance,
      body,
    });

    this.stage.render(frame, dt, t);
    this.overlay.showCaptions = s.showCaptions;
    this.overlay.showChat = s.showChatOverlay;
    this.compositor.draw(this.stage.canvas, this.overlay, dt);
    this.frames++;

    if (nowMs - this.brainAt > 250) {
      this.brainAt = nowMs;
      this.brain.tick();
    }
    if (nowMs - this.statAt >= 250) {
      const span = (nowMs - this.statAt) / 1000;
      this.events.emit('stats', {
        fps: this.frames / span,
        trackFps: this.trackFrames / span,
        face: this.face.hasFace && nowMs - this.lastFaceAt < 400,
        blendshapes: this.face.blendshapes,
        micLevel: this.audio.micAnalyser.level,
        recSeconds: this.recorder.elapsedSeconds,
      });
      this.frames = this.trackFrames = 0;
      this.statAt = nowMs;
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
