import type { SecretStore, SettingsStore } from '../../app/settings';
import type { ChatHub } from '../../chat/ChatHub';
import { YouTubeChat } from '../../chat/YouTubeChat';
import { containsBlocked } from '../../llm/policy';
import { alertLabel, AlertQueue, type Alert } from '../../gifts/alerts';
import { BridgeSource, validBridgeUrl } from '../../gifts/bridge';
import type { GiftEngine, GiftResult } from '../../gifts/GiftEngine';
import { simulateGift } from '../../gifts/simulate';
import type { GiftPlatform } from '../../gifts/types';
import { DEFAULT_VALUES, formatCents, type ValueTable } from '../../gifts/value';
import { $, toast } from '../../ui/dom';
import type { PrefStore } from '../prefs';
import { tr } from '../../i18n';

/** What each tier does in PIXPAKO (shown next to the tier editor). */
const TIER_EFFECT = [
  tr('Sparkle and a thank-you in the feed'),
  tr('4 s ice shield for PIXPAKO'),
  tr('8 s shield + a snowstorm clears nearby monsters'),
  tr('12 s shield + clears every monster + fireworks'),
  tr('15 s shield + clears every monster + big fireworks'),
];

const VALUE_LABELS: [keyof ValueTable, string][] = [
  ['bitCents', tr('Twitch: cents per bit')],
  ['subTier1Cents', tr('Twitch: Tier 1 sub')],
  ['subTier2Cents', tr('Twitch: Tier 2 sub')],
  ['subTier3Cents', tr('Twitch: Tier 3 sub')],
  ['subPrimeCents', tr('Twitch: Prime sub')],
  ['membershipCents', tr('YouTube: membership')],
  ['jewelCents', tr('YouTube: cents per Jewel')],
  ['coinCents', tr('TikTok: cents per coin')],
  ['starCents', tr('Facebook: cents per Star')],
];

const PLATFORM_NAME: Record<GiftPlatform, string> = { twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok', facebook: 'Facebook', other: tr('Tip') };

export interface GiftUiDeps {
  engine: GiftEngine;
  hub: ChatHub;
  /** Gameplay effect of a gift (the platformer's shield, or the arcade game's own effect). */
  support: (r: GiftResult) => void;
  prefs: PrefStore;
  studio: SettingsStore;
  secrets: SecretStore;
  /** Feed line on the game screen. */
  feed: (text: string, kind?: 'gift') => void;
  /** Sound + rumble per tier. */
  celebrate: (r: GiftResult) => void;
  escapeHtml: (s: string) => string;
}

/** Parses "$50", "50", "12.5" into cents (null if invalid). */
export function dollarsToCents(input: string): number | null {
  const n = Number(input.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? Math.round(n * 100) : null;
}

/**
 * Binds the Gift Engine to PIXPAKO: platform connections (YouTube, bridge; Twitch shares the chat
 * connection), settings, the test simulator, and the on-screen goal bar, banner and supporters.
 */
export function bindGifts(d: GiftUiDeps): { frame(now: number): void; sources: () => string[] } {
  const { engine, hub, prefs } = d;
  const alerts = new AlertQueue();
  const connected = new Set<string>();
  let youtube: YouTubeChat | null = null;
  let bridge: BridgeSource | null = null;

  // The studio's blocklist (AI tab) also screens what gifts put on screen: a gift with a blocked
  // name or message still counts and still triggers effects, but the text isn't shown.
  const blocked = (text: string | undefined): boolean =>
    !!text && containsBlocked(text, d.studio.value.blocklist.split(/[,\n]/).map((w) => w.trim()).filter(Boolean));
  const shownName = (user: string): string => (blocked(user) ? tr('A supporter') : user);

  // ---- Incoming gifts -----------------------------------------------------------------------
  hub.onGift((g) => engine.ingest(g));
  engine.onGift((r) => {
    const g = r.gift;
    if (prefs.value.giftEffects) d.support(r);
    const tag = g.test ? tr(' (test)') : '';
    d.feed(`${shownName(g.user)}: ${g.label}${tag}`, 'gift');
    if (r.goalReached) d.feed(tr("Goal reached: {label}!", { label: engine.config.goal.label }), 'gift');
    alerts.push(r, performance.now());
    d.celebrate(r);
  });

  // ---- Sources ------------------------------------------------------------------------------
  const status = (): void => {
    const st = $('#st-gifts');
    st.className = `status ${connected.size ? 'on' : ''}`;
    st.textContent = connected.size ? [...connected].join(' + ') : 'off';
  };
  hub.onState((platform, state, detail) => {
    const name = platform === 'twitch' ? 'Twitch' : platform === 'youtube' ? 'YouTube' : platform === 'bridge' ? tr('Bridge') : '';
    if (!name) return;
    if (state === 'connected') connected.add(name);
    else connected.delete(name);
    if (platform === 'youtube') $('#btn-yt').textContent = state === 'connected' || state === 'connecting' ? tr('Disconnect') : tr('Connect');
    if (platform === 'bridge') $('#btn-bridge').textContent = state === 'connected' || state === 'connecting' ? tr('Disconnect') : tr('Connect');
    if (state === 'error' && detail && platform !== 'twitch') toast(`${name}: ${detail}`, 'error', 6000);
    if (state === 'connected' && platform !== 'twitch') toast(`${name} connected`, 'ok');
    status();
  });

  const ytVideo = $<HTMLInputElement>('#yt-video');
  const ytKey = $<HTMLInputElement>('#yt-key');
  ytVideo.value = d.studio.value.youtubeVideoId;
  ytKey.value = d.secrets.get('youtubeKey');
  $('#btn-yt').addEventListener('click', () => {
    if (youtube && youtube.state !== 'idle' && youtube.state !== 'error') {
      hub.detach('youtube');
      youtube = null;
      $('#btn-yt').textContent = tr('Connect');
      return;
    }
    d.studio.set('youtubeVideoId', ytVideo.value.trim());
    d.secrets.set('youtubeKey', ytKey.value.trim());
    youtube = new YouTubeChat(ytVideo.value, ytKey.value.trim(), hub.eventsFor('youtube'), () => engine.values);
    hub.attach(youtube);
  });

  const bridgeUrl = $<HTMLInputElement>('#bridge-url');
  bridgeUrl.value = prefs.value.bridgeUrl;
  $('#btn-bridge').addEventListener('click', () => {
    if (bridge && bridge.state !== 'idle' && bridge.state !== 'error') {
      hub.detach('bridge');
      bridge = null;
      $('#btn-bridge').textContent = tr('Connect');
      return;
    }
    const url = validBridgeUrl(bridgeUrl.value || 'ws://localhost:21213');
    if (!url) return toast(tr('Use ws://localhost:PORT for a tool on this computer, or a wss:// address.'), 'error', 6000);
    prefs.set('bridgeUrl', url);
    bridge = new BridgeSource(url, hub.eventsFor('bridge'), () => engine.values);
    hub.attach(bridge);
  });

  // ---- Settings -----------------------------------------------------------------------------
  const bindSwitch = (id: string, key: 'giftEffects' | 'giftOverlay'): void => {
    const el = $<HTMLInputElement>(id);
    el.checked = prefs.value[key];
    el.addEventListener('change', () => prefs.set(key, el.checked));
  };
  bindSwitch('#gift-effects', 'giftEffects');
  bindSwitch('#gift-overlay', 'giftOverlay');

  const goalName = $<HTMLInputElement>('#goal-name');
  const goalTarget = $<HTMLInputElement>('#goal-target');
  const syncGoalInputs = (): void => {
    goalName.value = engine.config.goal.label;
    goalTarget.value = (engine.config.goal.targetCents / 100).toFixed(0);
  };
  syncGoalInputs();
  $('#btn-goal').addEventListener('click', () => {
    const cents = dollarsToCents(goalTarget.value);
    if (!cents || cents < 100) return toast(tr('Enter a goal of at least $1.'), 'error');
    engine.setGoal({ label: goalName.value, targetCents: cents });
    syncGoalInputs();
    toast(tr('Goal set. Progress starts from zero.'), 'ok');
  });

  const renderTiers = (): void => {
    $('#tier-rows').innerHTML = engine.config.tiers
      .map(
        (t, i) => `<div class="pp-tier-row">
          <input type="text" data-tier-name="${i}" value="${d.escapeHtml(t.name)}" maxlength="24" aria-label="Tier ${i + 1} name" />
          <input type="text" data-tier-min="${i}" value="${(t.minCents / 100).toFixed(2)}" inputmode="decimal" aria-label="Tier ${i + 1} minimum in dollars" />
          <small>From ${formatCents(t.minCents)}: ${TIER_EFFECT[Math.min(i, TIER_EFFECT.length - 1)]}</small>
        </div>`,
      )
      .join('');
  };
  $('#btn-tiers').addEventListener('click', () => {
    const tiers = engine.config.tiers.map((t, i) => ({
      id: t.id,
      name: document.querySelector<HTMLInputElement>(`[data-tier-name="${i}"]`)?.value ?? t.name,
      minCents: dollarsToCents(document.querySelector<HTMLInputElement>(`[data-tier-min="${i}"]`)?.value ?? '') ?? t.minCents,
    }));
    engine.setTiers(tiers);
    renderTiers();
    renderSim();
    toast(tr('Tiers saved.'), 'ok');
  });

  const renderValues = (): void => {
    $('#value-rows').innerHTML = VALUE_LABELS.map(
      ([k, label]) => `<label class="pp-value-row"><span>${label}</span><input type="text" inputmode="decimal" data-value="${k}" value="${engine.values[k]}" aria-label="${label}" /></label>`,
    ).join('');
  };
  $('#value-rows').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.value as keyof ValueTable | undefined;
    if (!k || !(k in DEFAULT_VALUES)) return;
    const n = Number(el.value);
    if (Number.isFinite(n) && n >= 0) engine.setValues({ [k]: n });
    el.value = String(engine.values[k]);
  });
  $('#btn-values-reset').addEventListener('click', () => {
    engine.resetValues();
    renderValues();
  });

  // ---- Simulator ----------------------------------------------------------------------------
  const simPlatform = $<HTMLSelectElement>('#sim-platform');
  const renderSim = (): void => {
    $('#sim-buttons').innerHTML = engine.config.tiers
      .map((t, i) => `<button class="btn" type="button" data-sim="${i}">${d.escapeHtml(t.name)} · ${formatCents(t.minCents)}</button>`)
      .join('');
  };
  $('#sim-buttons').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-sim]');
    if (!b) return;
    const tier = engine.config.tiers[Number(b.dataset.sim)];
    if (tier) hub.pushGift(simulateGift(simPlatform.value as GiftPlatform, tier.minCents, engine.values));
  });
  $('#btn-sim-burst').addEventListener('click', () => {
    // A realistic burst: mostly small gifts, a few big ones, one supporter sending a combo.
    const amounts = [5, 10, 25, 100, 100, 100, 500, 500, 1000, 2000, 50, 10000];
    amounts.forEach((c, i) =>
      setTimeout(() => hub.pushGift(simulateGift(simPlatform.value as GiftPlatform, c, engine.values, i % 4 === 0 ? 'combo_carol' : undefined)), i * 350),
    );
  });

  $('#btn-new-session').addEventListener('click', () => {
    if (!confirm(tr('Start a new stream? This clears this stream’s totals, goal progress and top supporters.'))) return;
    engine.newSession();
    alerts.clear();
  });

  // ---- HUD ----------------------------------------------------------------------------------
  const goalBox = $('#hud-goal');
  const banner = $('#gift-banner');
  const supBox = $('#hud-supporters');
  let shown: Alert | null = null;
  let supKey = '';
  const renderTotals = (): void => {
    const n = engine.eventCount;
    $('#gift-total').textContent = n
      ? n === 1 ? tr('{total} from 1 gift this stream.', { total: formatCents(engine.totalCents) }) : tr('{total} from {n} gifts this stream.', { total: formatCents(engine.totalCents), n })
      : tr('No gifts yet this stream. Test gifts never count.');
    const g = engine.goalProgress;
    $('#goal-label').textContent = g.label;
    $('#goal-amount').textContent = `${formatCents(g.cents)} / ${formatCents(g.targetCents)}`;
    $<HTMLElement>('#goal-fill').style.width = `${Math.round(g.fraction * 100)}%`;
    goalBox.classList.toggle('full', g.fraction >= 1);
  };
  engine.onChange(renderTotals);

  renderTiers();
  renderValues();
  renderSim();
  renderTotals();
  status();

  return {
    sources: () => [...connected],
    frame(now: number): void {
      const overlay = prefs.value.giftOverlay;
      goalBox.hidden = !overlay || (connected.size === 0 && engine.eventCount === 0 && !engine.recent.length);
      const top = engine.top(5);
      supBox.hidden = !overlay || top.length === 0;
      const key = top.map((s) => `${s.user}${s.cents}`).join('|');
      if (key !== supKey) {
        supKey = key;
        $('#sup-list').innerHTML = top
          .map((s) => `<li><span>${d.escapeHtml(shownName(s.user))} <small class="muted">${PLATFORM_NAME[s.platform]}</small></span><b class="mono">${formatCents(s.cents)}</b></li>`)
          .join('');
      }
      const a = alerts.update(now);
      if (a !== shown || (a && banner.dataset.combo !== `${a.combo}/${a.times}`)) {
        shown = a;
        banner.hidden = !a;
        if (a) {
          const g = a.result.gift;
          banner.className = `pp-gift-banner t${a.result.tierIndex}${a.result.goalReached ? ' goal' : ''}`;
          banner.dataset.combo = `${a.combo}/${a.times}`;
          $('#gb-tier').textContent = a.result.goalReached ? tr('Goal reached!') : a.result.tier.name;
          $('#gb-user').textContent = shownName(g.user);
          $('#gb-label').textContent = `${alertLabel(a)}${g.test ? ` · ${tr('test')}` : ''}`;
          const msg = $('#gb-msg');
          const text = g.message && !blocked(g.message) ? g.message : '';
          msg.textContent = text;
          msg.hidden = !text;
        }
      }
    },
  };
}
