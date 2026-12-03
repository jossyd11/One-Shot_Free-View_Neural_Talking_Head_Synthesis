import type { Studio } from '../../app/Studio';
import type { AvatarCapabilities, GestureName } from '../../avatar/Avatar';
import { clearAvatarCache, MAX_AVATAR_BYTES } from '../../avatar/AvatarLoader';
import { splitSources, sourceToString } from '../../avatar/assetSource';
import type { AvatarEntry } from '../../avatar/library';
import { $, friendlyError, toast } from '../dom';
import { isAudioFile } from '../../music/playlist';

const GESTURE_LABEL: Record<GestureName, string> = { wave: 'Wave', cheer: 'Cheer', clap: 'Clap' };
const LIPSYNC_LABEL: Record<AvatarCapabilities['lipSync'], string> = {
  visemes: 'Lip-sync · visemes',
  arkit: 'Lip-sync · ARKit',
  vowels: 'Lip-sync · vowels',
  jaw: 'Lip-sync · jaw bone',
  none: 'No mouth shapes',
};

export function bindAvatarPanel(studio: Studio): void {
  const host = $('#avatar-cards');
  const caps = $('#avatar-caps');
  const gestureBox = $('#avatar-gestures');
  const gestureRow = $('#gesture-row');
  let active = studio.store.value.avatarSource;
  let pending: string | null = null;

  // ---------------------------------------------------------------- cards
  const render = (): void => {
    host.replaceChildren(...studio.library.entries().map(card));
  };

  const card = (e: AvatarEntry): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'card-wrap';
    wrap.setAttribute('role', 'listitem');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `card${e.id === active ? ' active' : ''}${e.id === pending ? ' loading-card' : ''}`;
    btn.title = e.source ?? 'Built-in character';
    const thumb = document.createElement('span');
    const saved = studio.library.thumb(e.id);
    if (e.id === 'builtin') thumb.className = 'thumb builtin';
    else if (e.id === 'vrm-sample' && !saved) thumb.className = 'thumb sample';
    else {
      thumb.className = 'thumb glb';
      if (saved) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = saved; // validated data:image/jpeg URL from our own snapshot
        thumb.appendChild(img);
      } else {
        const initials = document.createElement('span');
        initials.className = 'initials';
        initials.textContent = e.label.slice(0, 2).toUpperCase();
        thumb.appendChild(initials);
      }
      if (e.source?.startsWith('ipfs://')) {
        const tag = document.createElement('span');
        tag.className = 'thumb-tag';
        tag.textContent = 'IPFS';
        thumb.appendChild(tag);
      }
    }
    const name = document.createElement('b');
    name.textContent = e.label;
    const note = document.createElement('small');
    note.textContent = e.id === pending ? 'Loading…' : e.note;
    btn.append(thumb, name, note);
    btn.addEventListener('click', () => void select(e.id));
    wrap.appendChild(btn);
    if (e.removable) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'card-x';
      x.textContent = '×';
      x.setAttribute('aria-label', `Remove ${e.label}`);
      x.addEventListener('click', () => {
        studio.library.remove(e.id);
        if (active === e.id) void select('builtin');
        render();
      });
      wrap.appendChild(x);
    }
    return wrap;
  };

  const select = async (id: string): Promise<void> => {
    pending = id === 'builtin' ? null : id;
    render();
    try {
      await studio.selectAvatar(id);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      toast(`Could not load avatar: ${friendlyError(err)}`, 'error', 7000);
    } finally {
      if (pending === id) pending = null;
      render();
    }
  };

  // ---------------------------------------------------------------- capabilities + gestures
  const showCaps = (c: AvatarCapabilities | null): void => {
    caps.replaceChildren();
    gestureRow.replaceChildren();
    gestureBox.hidden = true;
    if (!c) return;
    const chip = (text: string, ok = true): void => {
      const el = document.createElement('span');
      el.className = `cap${ok ? '' : ' no'}`;
      el.textContent = text;
      caps.appendChild(el);
    };
    chip(c.faceShapes ? `${LIPSYNC_LABEL[c.lipSync]} (${c.faceShapes})` : LIPSYNC_LABEL[c.lipSync], c.lipSync !== 'none');
    chip(c.head ? 'Head tracking' : 'No head bone', c.head);
    chip(c.blink ? 'Blink' : 'No blink', c.blink);
    if (c.kind === 'glb') chip(c.talkClips ? `Talk animations ×${c.talkClips}` : 'No talk animations', c.talkClips > 0);
    if (c.gestures.length) {
      gestureBox.hidden = false;
      for (const g of c.gestures) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = GESTURE_LABEL[g];
        b.addEventListener('click', () => {
          if (!studio.gesture(g, true)) toast('Finish the current gesture first.');
        });
        gestureRow.appendChild(b);
      }
    }
  };

  // Snapshot the avatar for its card the first time it loads.
  const captureThumb = (id: string): void => {
    if (id === 'builtin' || id === 'file' || studio.library.thumb(id)) return;
    setTimeout(() => {
      const src = studio.compositor.canvas;
      const c = document.createElement('canvas');
      c.width = 240;
      c.height = 150;
      const g = c.getContext('2d');
      if (!g) return;
      // Centre crop matching the card's 16:10 thumbnail.
      const sw = src.width * 0.5;
      const sh = sw / 1.6;
      g.drawImage(src, (src.width - sw) / 2, src.height * 0.12, sw, sh, 0, 0, c.width, c.height);
      studio.library.setThumb(id, c.toDataURL('image/jpeg', 0.72));
      render();
    }, 900);
  };

  studio.events.on('avatar', ({ id, label, capabilities }) => {
    active = id;
    $('#builtin-colors').hidden = id !== 'builtin';
    showCaps(capabilities);
    render();
    if (id !== 'builtin') toast(`${label} is ready`, 'ok');
    captureThumb(id);
  });
  studio.events.on('avatarError', ({ message }) => toast(`Saved avatar didn't load (${message}). Using Loomie.`, 'error', 7000));

  // ---------------------------------------------------------------- add from IPFS / URL
  const input = $<HTMLInputElement>('#ipfs-input');
  $('#ipfs-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const sources = splitSources(input.value);
    if (!sources.length) {
      toast('Paste an IPFS CID, ipfs:// link, gateway URL, or HTTPS link to a .glb/.vrm.', 'error', 6000);
      return;
    }
    const added = sources.map((s) => studio.library.add(sourceToString(s))).filter((x): x is AvatarEntry => !!x);
    input.value = '';
    render();
    if (added.length > 1) toast(`Added ${added.length} avatars. Loading the first one.`, 'ok');
    void select(added[0]!.id);
  });

  // ---------------------------------------------------------------- local files
  const drop = $('#drop');
  const fileInput = $<HTMLInputElement>('#vrm-file');
  const handle = (f: File | undefined): void => {
    if (!f) return;
    if (isAudioFile(f)) {
      // Songs dropped anywhere go to the Dance Studio playlist.
      void studio.music.addFiles([f]).then((n) => n && toast('Song added to the Music tab. Analysing…', 'ok'));
      return;
    }
    if (!/\.(glb|vrm)$/i.test(f.name)) return toast('Please choose a .glb or .vrm file', 'error');
    if (f.size > MAX_AVATAR_BYTES) return toast('That file is over 150 MB. Try a lighter model.', 'error');
    pending = null;
    studio.loadFile(f).then(
      () => undefined,
      (err) => toast(`Could not load avatar: ${friendlyError(err)}`, 'error', 7000),
    );
  };
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', () => {
    handle(fileInput.files?.[0]);
    fileInput.value = '';
  });
  for (const type of ['dragenter', 'dragover'] as const) {
    document.addEventListener(type, (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      drop.classList.add('over');
    });
  }
  document.addEventListener('dragleave', (e) => !e.relatedTarget && drop.classList.remove('over'));
  document.addEventListener('drop', (e) => {
    drop.classList.remove('over');
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length) return;
    e.preventDefault();
    const songs = files.filter(isAudioFile);
    if (songs.length > 1) {
      void studio.music.addFiles(songs).then((n) => n && toast(`Added ${n} songs to the Music tab. Analysing…`, 'ok'));
      return;
    }
    handle(files[0]);
  });

  $('#btn-clear-avatar-cache').addEventListener('click', async () => {
    await clearAvatarCache();
    toast('Downloaded avatars cleared. They will download again next time.', 'ok');
  });

  render();
  showCaps(studio.stage.current?.capabilities ?? null);
  $('#builtin-colors').hidden = active !== 'builtin';
}
