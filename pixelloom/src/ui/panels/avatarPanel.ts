import type { Studio } from '../../app/Studio';
import { $, friendlyError, toast } from '../dom';

const SAMPLE_VRM =
  'https://pixiv.github.io/three-vrm/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm';

export function bindAvatarPanel(studio: Studio): void {
  const cards = ['card-builtin', 'card-sample'] as const;
  const setActive = (id: (typeof cards)[number] | null): void => {
    for (const c of cards) $(`#${c}`).classList.toggle('active', c === id);
    $('#builtin-colors').hidden = id !== 'card-builtin';
  };

  const load = async (source: string | File, card: 'card-sample' | null): Promise<void> => {
    try {
      await studio.loadVrm(source);
      setActive(card);
      toast('Avatar loaded', 'ok');
    } catch (err) {
      toast(`Could not load avatar: ${friendlyError(err)}`, 'error', 6000);
    }
  };

  $('#card-builtin').addEventListener('click', () => {
    studio.useBuiltinAvatar();
    setActive('card-builtin');
  });
  $('#card-sample').addEventListener('click', () => void load(SAMPLE_VRM, 'card-sample'));

  const drop = $('#drop');
  const input = $<HTMLInputElement>('#vrm-file');
  const handle = (f: File | undefined): void => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.vrm')) return toast('Please choose a .vrm file', 'error');
    if (f.size > 150 * 1024 * 1024) return toast('That file is over 150 MB. Try a lighter model.', 'error');
    void load(f, null);
  };
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });
  input.addEventListener('change', () => {
    handle(input.files?.[0]);
    input.value = '';
  });
  // Accept drops anywhere on the page.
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
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    handle(e.dataTransfer.files[0]);
  });
}
