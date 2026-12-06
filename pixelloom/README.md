# PIXELLOOM

A browser-based live avatar studio for streamers. Your webcam drives a 3D character, your voice drives its mouth, chat shows up on screen, and an optional AI co-host answers viewers in character with its own voice, lip-sync, and emotions.

Everything except the optional AI calls runs locally in the browser. No video or audio leaves the machine unless you broadcast it.

```
Webcam ─► MediaPipe FaceLandmarker ─► FrameProcessor (mirror, One Euro smoothing, gains) ─┐
Mic ─────► AudioEngine ─► band-energy visemes ────────────────────────────────────────────┤
Chat (Twitch / YouTube / test) ─► ChatHub ─► StreamerBrain ─► LLM (stream) ─► Speaker ────┤ (TTS visemes)
                                                                                          ▼
                                       mixFrame ─► Avatar (Loomie / VRM) ─► AvatarStage (three.js, offscreen)
                                                                                          ▼
                                       Compositor (captions + chat overlay, fixed resolution)
                                          ├─► studio preview
                                          ├─► output window  ─► OBS Window Capture ─► OBS Virtual Camera
                                          ├─► Recorder (WebM/MP4 with audio mix)
                                          └─► WHIP publisher (WebRTC straight to an ingest server)
```

## Features

| Area | What it does |
| --- | --- |
| **Tracking** | 52 ARKit blendshapes, head pose and gaze from MediaPipe, with One Euro filtering, a mirror toggle, and strength sliders. Falls back to CPU if the GPU delegate fails. |
| **PIXPAKO game** | A live winter platformer on its own page (`/pixpako/`) starring the PIXPAKO character. Play with your body on camera, the keyboard, touch gestures or a game controller, while chat races along with Twitch Chat Platformer-style commands (`join`, `r 5`, `l 3 2`). See [PIXPAKO](#pixpako-live-game). |
| **PIXPAKO Arcade** | 12 more live games on the PIXPAKO page: a Krampus boss raid, a snowball duel, a shooter, tower defence, tug-of-war, a stacking game, a rhythm game, sled racing, trivia, a brick-breaker, a box-pushing puzzle and an idle builder. Chat plays with commands, gifts change the game, and four games give PIXPAKO a weapon. See [PIXPAKO Arcade](#pixpako-arcade-12-live-games). |
| **Gift Engine** | Viewer support from every platform in one place: Twitch Bits and subs, YouTube Super Chats, Super Stickers, Jewels gifts and memberships, plus TikTok, Facebook Stars and tip tools through a local bridge. Gifts are valued, sorted into tiers and counted towards a goal and a top-supporters board, and they trigger effects in the current game. See [Gift Engine](#gift-engine). |
| **Body tracking** | Arms, torso, hands and fingers from the webcam with MediaPipe Pose and Hands (upper-body mode for desk streaming, full-body mode with legs and root motion after a one-click calibration). One Euro smoothing, Fast / Accurate models, a skeleton overlay on the camera preview, and a choice of whether your arms or the dance lead while music plays. |
| **Avatars** | Built-in "Loomie", any VRM 0.x/1.0, or any rigged **GLB** (Mixamo, Blender, Ready Player Me, Meshy…), loaded from IPFS, an HTTPS URL, or drag-and-drop. Mouth shapes, head/neck/jaw bones and idle/talk/wave/cheer/clap clips are detected from their names. The character talks with its body while speaking, and the AI waves on greetings and cheers when happy. Ships with Pizzarophuges (bundled in `public/avatars/`) and Chagy (on IPFS). |
| **Audio lip-sync** | Mic visemes (aa/ih/ou/ee/oh) from four-band spectral energy, with a noise gate, sensitivity, and asymmetric smoothing. Modes are Face, Voice (no camera needed), and Hybrid. |
| **AI voice** | Browser voices (free, text-timed lip-sync re-anchored on word boundaries), or cloud TTS through any OpenAI-compatible `/audio/speech`. Cloud audio is analysed for lip-sync and included in recordings and broadcasts. |
| **Chat** | Anonymous read-only Twitch IRC with auto-reconnect, YouTube live chat via the Data API with quota-aware polling, and a local test box. Messages appear in the studio feed and as an on-stream overlay. |
| **AI co-host** | Streams replies from any OpenAI-compatible model and speaks sentence-by-sentence while the model is still writing. Has a persona and rules, @mention/command/all triggers, priority (host > mod > sub > viewer), stale-message dropping, cooldown, idle chatter, a blocklist on input and output, ignored bots, short memory, `[happy]`-style emotion tags that drive expressions, and a "Hush" kill switch. |
| **Output** | Fixed 720p, 1080p or vertical 1080×1920 canvas with captions and chat baked in. Includes a chrome-free output window for OBS / virtual camera, recording with the audio mix, PNG snapshots, and WHIP go-live. Rendering continues in background tabs via a worker clock. |
| **Dance Studio** | Upload songs (MP3, WAV, OGG, FLAC, M4A; kept in this browser). Each is analysed once in a worker for BPM, beats, downbeats, sections, key, energy, danceability and mood. The avatar then dances on the beat with a rig-independent move library and 8-beat phrases (calmer moves in quiet parts, bigger ones on the drop). Includes Auto / Always / Off modes, a danceability threshold, intensity, beat zoom, music ducking under the AI voice, auto-next, Danceable / Warm-up / BPM sorting, `!dance` for chat, and "now playing" context for the AI. |
| **Vibes** | Teach the avatar how to react to music: mark songs yes or no for a vibe ("My jam", "Hype", "Chill"…). PIXELLOOM learns the sound with Google's YAMNet audio embeddings and a small on-device classifier, then detects the vibe in any song, including mid-song. It reacts with a dance style, intensity, dancing always or never, a gesture, an emotion and a spoken line, and also tells the AI co-host. |
| **UX** | An "ink and paper" design layer (`src/premium.css`): gradient hairlines, layered shadows, monochrome glass that desaturates whatever is behind it, a dot grid with film grain, a soft cursor light on cards and buttons, spring motion, a circular theme reveal, and colourful games: glossy menu cards that glow in each game's colour, and a world of its own for every game (sky, mountains, light, particles; `src/pixpako/render/gameThemes.ts`). Monochrome white-and-black theme with a dark mode (top-bar toggle, `T`, or Output → Appearance: Light / Dark / System), applied before first paint. Six-tab studio, a dock, live status chips, toasts, keyboard shortcuts, persisted settings, and secrets kept in session storage only. Stream overlays stay the same in both themes. |
| **App & reliability** | Installable on phones and desktops (manifest, icons, an Install button where the browser offers it). Pages you've opened once also open offline, with the characters you've loaded. A graphics reset (common on phones) pauses the game and recovers on its own. Unexpected errors show one calm message instead of a broken page, and links shared on social media show a preview card. See [Install, offline and reliability](#install-offline-and-reliability). |
| **Languages** | English, Spanish, Portuguese (Brazil), French and German for both pages, picked from the browser's language and switchable in settings. See [Languages](#languages). |

### Shortcuts

`Space` camera · `M` mic · `R` record · `S` snapshot · `O` output window · `C` clean view (`Esc` exits) · `X` hush AI · `T` light/dark · `D` dance · `P` play/pause music · `1`–`7` tabs

## Custom 3D characters (GLB on IPFS)

Built-in characters:

| Card | Where it loads from | Notes |
| --- | --- | --- |
| Pizzarophuges | `public/avatars/pizzarophuges-v2.glb` (served by the site) | 16 ARKit mouth shapes, head/neck, Idle and 20 more clips. 2048 px WebP textures and meshopt compression (37 MB original → 1.9 MB). |
| PIXPAKO | `public/avatars/pixpako-v2.glb` (served by the site) | Body and fingers; also the PIXPAKO game hero. 2.2 MB. |
| Chagy | `public/avatars/chagy-v1.glb` (served by the site), with IPFS `…gdfm` as a backup | Lip-sync, 3 talk clips, wave / cheer / clap, 29 clips. Meshopt compression (27 MB → 2.2 MB). |
| Chagy (idle) | IPFS `…qoi4` | Lip-sync, idle only |

The bundled files load from the site itself, so they don't depend on public IPFS gateways (which often answer "429 Too Many Requests"). A failed download from the site is retried once, and Chagy then falls back to IPFS. `tests/avatar/bundled.test.ts` checks that every bundled file exists, is a valid skinned GLB under 5 MB, only needs extensions the loader supports, and keeps its mouth shapes and clips.

To add more bundled characters, compress the file (`npx @gltf-transform/cli resample in.glb a.glb && npx @gltf-transform/cli meshopt a.glb name-v1.glb`), put it in `public/avatars/` under a versioned name (the folder is cached for a year), and add a preset in `src/avatar/library.ts`. Pick a character in the Avatar tab, or paste one or more CIDs, `ipfs://` links, gateway URLs, or HTTPS `.glb` links into **Add from IPFS or URL**.

- **Gateways:** downloads try the preferred gateway first (default `https://amber-above-tern-129.mypinata.cloud`, changeable under **IPFS gateway**), then gateway.pinata.cloud, ipfs.io and dweb.link.
- **Caching and checks:** IPFS files are cached in the browser after the first download (CIDs are immutable). The header is checked before anything is parsed, and files are capped at 150 MB. The selected avatar is remembered and restored on reload.
- **What the app detects:**

| Model contains | PIXELLOOM uses it for |
| --- | --- |
| ARKit shapes (`jawOpen`, `mouthFunnel`, `mouthSmileLeft`…) | AI and mic lip-sync, camera face tracking, AI emotions |
| `viseme_aa`… (Ready Player Me / Oculus) or `A I U E O` | Lip-sync |
| Head / neck bone | Head tracking and idle sway |
| Jaw bone only | Basic open/close lip-sync |
| `Idle`, `Talk*`, `*Wave*`, `*Cheer*`, `*Applau*` clips | Rest pose, talking body language, gestures |

Extra handling:
- T-pose arms are lowered automatically.
- Clips that start or end in the bind pose are trimmed so loops don't flash a T-pose.
- With no voice available (or **Captions only**), the mouth follows the caption text.

## Dance Studio (uploaded music)

1. Open the **Music** tab and drop in songs (or drop them anywhere on the page).
2. PIXELLOOM decodes each file, resamples it to 22.05 kHz mono and analyses it in a Web Worker (`src/music/analysis.ts`):
   - **Onsets and tempo:** a spectral-flux onset envelope, with kick drums weighted in. Tempo comes from autocorrelation with a 120 BPM prior and comb scoring, then a metrical-level check so kick-snare patterns aren't read at half speed.
   - **Beats and downbeats:** Ellis dynamic-programming beat tracking, and downbeats from low-frequency (kick) accents.
   - **Energy and sections:** an energy curve built from 2-second power averages, and sections cut on bar lines.
   - **Key, scores and mood:** key and mode from Krumhansl profiles; danceability from pulse clarity, pulse salience and tempo fit; mood from energy and valence.
3. Press play. Dancing starts automatically when the song's danceability is at or above the threshold (Auto), or always (Always / the **Dance** button / `D`).
   - **Choreography:** `src/dance/` picks moves per beat in 8-beat phrases: a move, its mirror, a second move, then an accent on beat 8. Each move lands on its beat.
   - **Rigging:** `src/avatar/DanceRig.ts` aims arm bones at target directions, so the same moves fit Mixamo, VRM and generic `bone_*` rigs. Characters without arms (Loomie) bounce, sway and nod.
   - **Timing:** playback uses the AudioContext clock with output-latency compensation, so the dance stays locked to what you hear.
4. Music goes into recordings and WHIP broadcasts, and is lowered while the AI co-host talks.

Only stream music you have the rights to. Copyrighted songs can get DMCA strikes.

## Vibes (taught song reactions)

Based on the mechanic of [MJ-Cat-Core](https://github.com/Zane-dev16/MJ-Cat-Core) (a cat that dances to Michael Jackson): clip the song, embed the clips, train a yes/no classifier, validate by song. In PIXELLOOM it's generalised to any vibe the streamer defines, and it runs entirely in the browser:

1. **Clips:** each analysed song is resampled to 16 kHz and cut into 10 s clips with 50% overlap. Silent clips (below -50 dBFS) are skipped.
2. **Embeddings:** each clip goes through MediaPipe's YAMNet audio embedder (1024-d per ~1 s, about 13 MB downloaded once), summarised as `concat(mean, std, max)` = 3072-d. They're stored in IndexedDB.
3. **Training:** one classifier per vibe is trained in a Web Worker: a nearest-shrunken-centroid model (diagonal LDA with soft-thresholded t-statistics) with probabilities calibrated on leave-one-song-out scores.
   - **Why not LightGBM:** MJ-Cat-Core uses it with a large dataset, but with the handful of songs a streamer labels, boosted trees or logistic regression memorise each song. That was measured during development: logistic regression got 83% on unseen songs, the centroid model 88-100%.
   - **Minimum songs:** a vibe needs **2 "yes" and 2 "no" songs**; songs marked yes for other vibes count as no. With a single song per class, accuracy was at chance in every regime tested.
4. **Accuracy shown in the UI:** "% right on songs it hasn't seen" is leave-one-*song*-out cross-validation, never split by clip, because overlapping clips from one song would leak.
5. **Detection:** with **Follow the song** the vibe can change at the drop; with **One per song** each song gets a single vibe. Detection uses hysteresis (enter at 60%, leave below 40%) so reactions don't flicker.

## PIXPAKO (live game)

PIXPAKO is a 2.5D platformer at `/pixpako/`, linked from the studio's top bar. Its mechanics come from [Miziziziz/TwitchChatPlatformer](https://github.com/Miziziziz/TwitchChatPlatformer), a Godot game where viewers control platformer characters from chat. That repo has no licence, so its code was not copied: the rules were re-implemented in TypeScript, and the reference game's chat players were replaced by the PIXPAKO character. The four monster sprite sheets are the only assets taken from it. They are LuizMelo's *Monsters Creatures Fantasy*, released as CC0 (see `public/pixpako/monsters/CREDITS.md`). The repo's Taiga background pack doesn't state a licence on its store page, so it is not used.

**The character.** `pixpako.glb` from Google Drive (38 MB, Mixamo rig, 11 animations) is bundled in two sizes, both made with `gltf-transform` (meshopt-compressed geometry and animation, WebP textures, every animation kept):
- `public/avatars/pixpako-v2.glb` (2.2 MB, 2048 px textures) for computers.
- `pixpako-lite-v2.glb` (1.3 MB, 1024 px textures) for phones and low-end devices. It needs about 17 MB of GPU memory for textures instead of about 67 MB.
 The same file is the **PIXPAKO** card in the studio's Avatar tab, where it can follow your body and fingers. The file has no idle clip, and its high kick and backflip both sit inside `Backflip_Sweep_Kick`, so the game plays chosen time ranges of each clip (see `CUTS` in `src/pixpako/render/PakoModel.ts`). These ranges were picked by rendering the clips frame by frame.

**Controls.** All inputs are merged every frame, so you can mix them:

| | Keyboard (Windows, macOS, Linux) | Touch (iOS, iPadOS, Android) | Controller (Xbox, PlayStation, Switch Pro) | Camera, standing | Camera, seated |
| --- | --- | --- | --- | --- | --- |
| Walk / run | ← → or A D, hold Shift to run | Hold the left or right side, drag further to run; or swipe ← → | Left stick (a gentle push creeps, most of the way walks, full tilt runs) or D-pad; X or RT also run | Step left or right, further to run | Lean |
| Jump | Space / W / ↑ (hold for higher) | Swipe ↑ (↖ ↗ to steer) | A / ✕ (hold for higher) | Jump | Raise one hand |
| Power jump (1-10) | Hold S / ↓, then jump | Hold the middle, then release | Stick or D-pad down, then A | Squat, then jump | Duck, then raise a hand |
| Kick | J / F (or land on a monster) | Tap | B / ○ | Raise a knee or punch sideways | Punch sideways |
| Block | K / G | Swipe ↓ and hold | RB / LB | Hands in front of your face | Same |
| Dance | E | Two-finger tap | Y / △ | Both hands over your head | Same |

**Game feel.** The hero's movement follows what current platformers do (`src/pixpako/core/hero.ts`):
- **Forgiving timing:** coyote time (0.1 s to jump after leaving a ledge), a 0.14 s jump buffer, and a 0.15 s kick buffer, so a press just before landing or just before the last kick ends still counts.
- **Variable jumps:** let go early for a short hop. Falling is heavier than rising, and a held jump hangs briefly at the top for more air control.
- **Snappy turns:** reversing on the ground uses acceleration plus braking.
- **Ledge assist:** pushing into a ledge whose top is up to 0.65 m above the feet (a jump a little short) pulls PIXPAKO up onto it with a quick climb, and walking into a lip up to 0.35 m steps up. It only works on fixed platforms and never reaches ledges meant for a power jump (the 2.9 m wall in Icicle Steps still needs one).
- **Corner correction:** a head that clips a ledge's corner by up to 0.22 m slides past it instead of stopping the jump.
- **Body language:** PIXPAKO squashes on landing, stretches on take-off and leans into fast runs, in every game. Kicks use the character's real high-kick animation.
- **No ghost inputs:** a button held through a knock-back, or the press that starts or resumes the game (A, Enter, a tap), never jumps or kicks by itself. It has to be let go first.
- **Keyboard:** when left and right are both held, the last one pressed wins (no dead stop), and keys are released if the tab loses focus, so nothing sticks.
- **Touch:** taps on the pause button and other on-screen buttons never count as kicks. On Android phones, hits, power jumps and falls give a short vibration (switch off under Touch & keyboard).

**Controllers** use the browser Gamepad API with the standard mapping, over USB or Bluetooth, and several can be connected at once:
- **Menus:** A confirms, B goes back, Start pauses, and the D-pad or stick picks a level.
- **Rumble:** controllers that support it rumble on stomps, power jumps and falls (Chrome and Edge).


**Camera mode** uses the same MediaPipe Pose model as studio body tracking. The video never leaves the device.
- **Off the main thread:** pose inference runs in a Web Worker (GPU through OffscreenCanvas, with CPU and main-thread fallbacks). It runs on new camera frames only, with one frame in flight, so slow phones drop frames instead of building up lag. The preview shows the backend, frames per second and measured camera-to-move latency.
- **Any distance or camera shape:** moves are measured in torso lengths, after correcting for the frame's aspect ratio. MediaPipe normalises x by width and y by height, so without this a portrait phone camera read sideways moves 1.8× larger than a landscape webcam.
- **Smoothing:** a One Euro filter, so smoothing behaves the same at 15, 30 or 60 fps.
- **Jumps:** take-off is detected from upward speed, within 40 ms of leaving the ground in tests. A squat must be held for 0.22 s, so the knee dip before a normal jump no longer charges a power jump.
- **Kicks:** fire once per knee raise or punch, and re-arm when the limb comes back.
- **Calibration:** automatic once you stand still. It recalibrates by itself if you leave the frame, or move much nearer or farther, and suggests more light when tracking confidence is low.
- **Sensitivity:** a slider (0.6–1.6) scales every distance threshold.
- **Phones:** the screen is kept awake (Wake Lock API) while you play with the camera, and inference pauses when the tab is hidden.
- **Check my moves:** a 40 s guided routine. It prompts each move, shows pass or fail per step with specific advice, and can save the session's tracked points (no video) as JSON.

**Tuning against real bodies.** Saved sessions go into `tests/pixpako/fixtures/`, and every labelled window is replayed in CI:
- **Real recording:** the repo has one, made with the real MediaPipe model in the worker, of MediaPipe's test photo moved through steps and jumps.
- **Simulated sessions:** they cover 15/24/30/60 fps, portrait and landscape, near and far, and noise.
- **Still to add:** recordings of real players. Save a "Check my moves" session and drop it into that folder.

**Phones.**
- **Graphics:** a quality tier is chosen from the device, then adjusted from measured frame times (Auto, Low, Medium or High in settings). It controls pixel ratio, shadows, snow and racer detail.
- **Chat racers:** racers off screen skip animation entirely, and those beyond a per-tier budget animate at half rate.
- **Portrait layout:** the game gets a wide band at the top, with a thumb pad underneath.
- **Download size:** the game page no longer downloads the VRM or MediaPipe main bundles (about 290 KB less JavaScript).

**Chat play** follows the original rules:
- **Commands:** `join` / `join 0-8` (a colour), `r 5` / `l 3` (direction and power 1-10), `r 5 2` (jump when the clock shows 2), chains such as `r 5 l 3`, plus `reset` and `exit`.
- **The clock:** a 6-second cycle that every lift also follows, so timed jumps are repeatable.
- **Lobby:** a player limit, and a re-join wait after losing that only applies when fewer than 5 slots are free. The streamer can always join.
- **Scoreboard:** winners ranked by fewest jumps, a feed of who joined and who fell, and fireworks at the goal.
- **Without a live channel:** connect Twitch read-only (no login), or use "Try a command as a viewer".

**Streaming.** Turn off "PIXPAKO plays too" for a chat-only party, where the camera follows the leading viewer. For OBS, add a Browser Source with `/pixpako/?clean=1&channel=yourchannel`. It starts on its own with no menu.

**Levels.** There are four levels (First Snow, Icicle Steps, Clockwork Lifts, Frost Peak). Finishing one unlocks the next, and best times and par stars are saved in the browser. A test bot plays every level's main path to check that none is impossible (`tests/pixpako/core.test.ts`).

## Gift Engine

`src/gifts/` is shared by every PIXPAKO game. Each paid event is turned into one `GiftEvent` with an approximate value in US cents of viewer spend. That way one tier list, one goal and one leaderboard work across platforms.

| Source | Events | How |
| --- | --- | --- |
| Twitch | Bits, subs, resubs, gifted subs, community gifts, Prime upgrades | The anonymous IRC chat connection already used for chat (no login). A community gift of N subs counts once, not N + 1 times. |
| YouTube | Super Chats, Super Stickers, Jewels gifts (combos count only their growth), memberships, milestones, gifted memberships | The YouTube Data API live chat poll that also reads commands. USD amounts are exact; other currencies are valued by YouTube's tier, so no exchange rates are needed. |
| TikTok, Facebook Stars, tip services | Gifts, coins, Stars, tips, plus chat (so those viewers can play) | **Gift bridge:** a WebSocket (`ws://localhost:PORT` or `wss://`) that a tool you run sends JSON to. TikTok has no official LIVE gift API, so TikTok tools are unofficial and can stop working. |

**Bridge message format** (one JSON object per message):

```json
{ "type": "gift", "platform": "tiktok", "kind": "coins", "user": "ana", "amount": 30, "count": 5, "giftName": "Rose" }
{ "type": "gift", "platform": "facebook", "kind": "stars", "user": "ben", "amount": 200 }
{ "type": "gift", "platform": "other", "kind": "donation", "user": "cy", "usd": 5, "message": "for cocoa" }
{ "type": "chat", "platform": "tiktok", "user": "ana", "text": "join" }
```

The bridge also accepts TikTok-Live-Connector events forwarded as `{ "event": "gift" | "chat", "data": { ... } }`. A streak gift counts once, when the streak ends. Messages are size-limited and validated, and a single event is capped at $10,000, so a misconfigured tool can't wreck the totals.

**Tiers.** Names and minimum amounts can be edited in the PIXPAKO panel. The defaults and what each tier does in the platformer:

| Tier | From | PIXPAKO |
| --- | --- | --- |
| Snowflake | $0.01 | Sparkle and a thank-you in the feed |
| Snowball | $1 | 4 s ice shield |
| Present | $5 | 8 s shield, and a snowstorm clears monsters within 15 m. A centre banner appears from this tier up. |
| Blizzard | $20 | 12 s shield, clears every monster, fireworks |
| Avalanche | $100 | 15 s shield, clears every monster, big fireworks |

**On screen:** a goal bar, the top five supporters this stream, a feed line per gift, and a centre banner for Present and above.
- **Banners:** shown one at a time, biggest waiting gift first. Quick repeats from one supporter merge into a combo ("Rose x12").
- **Rewards:** sound and controller rumble scale with the tier.

**Values per platform unit** (bits, subs, memberships, Jewels, coins, Stars) are rough defaults and can be edited, because prices vary by country.

**Rules built in:**
- **Rehearsal:** test gifts from the simulator (single tier, or a burst of 12) run the full effect path but never count towards totals, the goal or the leaderboard.
- **Fair play:** gameplay effects help the streamer's hero or the whole lobby, and never pick winners among chat players. A gifter's racer only gets a cosmetic supporter star. "Gifts help PIXPAKO" can be switched off to keep alerts only.
- **No gambling:** no random paid rewards and no paid betting.
- **Blocked words:** the studio's blocklist (AI tab) also hides blocked names and gift messages on screen. Those gifts still count.
- **Saved progress:** totals and supporters survive a page reload. "Start a new stream" clears them.

## PIXPAKO Arcade (12 live games)

The PIXPAKO menu has 12 more games next to the platformer (Adventure). Each one is built for a live stream: the streamer plays PIXPAKO with the same controls as the platformer (body on camera, keyboard, touch or controller), chat plays with commands, and gifts from the [Gift Engine](#gift-engine) change the game. Four of them give PIXPAKO a weapon.

| Game | Genre | You | Chat | Gifts | Weapon |
| --- | --- | --- | --- | --- | --- |
| Krampus Raid | Co-op boss fight | Kick: sword up close, snowball from range. Jump the ice waves, block to halve damage. | `!hit`, `!heal` | Big strikes, freeze Krampus, finishing move | Candy-cane sword, snowball blaster |
| Snowball Showdown | Reflex duel | Duck high balls, jump low ones, kick to throw back | `!throw`, `!throw high`, `!throw low`, `!throw lob` | Volleys, a giant snowball, a blizzard | Snowball blaster |
| Pako Blaster | Arcade shooter | Kick to fire (hold for auto), jump to shoot upward | `!spawn goblin` / `mushroom` / `skeleton` / `eye` | Spread, rapid, laser, shield, nuke | Snowball blaster |
| Fort Frost | Tower defence | Walk the map and kick to fire | `!build c3 snow` / `ice` / `cannon`, `!upgrade c3` | Gold, snow airstrikes, freeze, avalanche | Snowball blaster |
| Tug-of-War | Team rivalry | Hold a side and kick for a surge (every 8 s) | `!snow` or `!fire`, then `!pull` | Huge pulls for the gifter's team | |
| Present Tower | Stacking | Kick or jump to drop the swinging present | `!present` (your name goes on it) | Wide golden presents, super glue, extra lives, instant floors | Umbrella (cosmetic) |
| Dance-Off | Rhythm | Left, right, jump, crouch and kick on the beat (116 BPM built-in track) | `!hype` | Fever: double points and disco lights | |
| Sled Derby | Racing | Hold right to push, jump logs and rocks | `!join`, `!boost` | Golden sled and a longer boost, capped at the normal top speed | |
| Pako Quiz | Trivia (60 built-in questions) | Walk onto an answer platform | `a`, `b`, `c` or `d` (faster scores more) | 50/50 for everyone, double points, golden question | |
| Ice Breaker | Brick-breaker | Move to bounce the snowball, kick to launch | `!ball`, `!brick` | Multi-ball, giant umbrella, fireball, laser | Umbrella (cosmetic) |
| Present Push | Puzzle (8 levels) | Push presents onto the gold tiles; block = undo, dance = restart | Vote `u`, `d`, `l`, `r` | Hints, auto-moves, extra undos, skip a level | |
| Pako's Workshop | Idle builder | Kick to hammer, walk to a machine and jump to buy it | `!work`, `!vote elves` / `belt` / `press` / `sleigh` | Rushes (x2 to x5) and elves | Hammer (cosmetic) |

**Rules shared by every game:**
- **Fair play:** in competitive games gifts never buy a win. Sled Derby boosts last longer but never go past the normal top speed, and Tug-of-War pulls are scaled by team size (each pull is worth 0.07 / √players).
- **Rehearsal:** test gifts run every effect but never count towards totals, as in the platformer.
- **Saved progress:** Pako's Workshop saves to this browser (`pixpako.workshop.v1`) and only makes toys while the game is open (no offline earnings).
- **Checked levels:** every Present Push level is solved by a search in the tests, so none is impossible.

**OBS.** `/pixpako/?game=raid&clean=1&channel=yourchannel` starts a game straight away without the menu. Game ids: `raid`, `showdown`, `blaster`, `fort`, `tug`, `tower`, `danceoff`, `derby`, `quiz`, `breaker`, `sokoban`, `workshop`.

**How it's built.** Each game is a pure-logic class in `src/pixpako/arcade/games/` that steps at a fixed 120 Hz and returns a render model (actors, boxes, balls, sprites, markers), a HUD model and events (banners, bursts, sounds, rumble, screen shake). One shared renderer (`render/ArcadeView.ts`) and one HUD (`ui/arcadeHud.ts`) draw every game, so the games stay small and testable without a browser (`tests/arcade/arcade.test.ts`). Weapons are small procedural models (`render/props.ts`) attached to the character's right hand.

## PAKOENGINE (story videos)

`/pakoengine/` turns the PAKO Story Bible into short videos filmed in the PIXPAKO world with the approved PAKO model.

- **The bible as data** (`src/pakoengine/bible.ts`): canon core, PAKO's traits and voice, rules, acts, open mysteries, places, cast, running gags, Seasons 1–3 and the endless series. Every item has a canon level (CANON, PROPOSED, SKIT) and an origin. New material written by PAKOENGINE is tagged "PAKOENGINE draft" and stays unused until the owner approves it. The new material: Season 4 "Lost & Found" (6 episodes), a seventh act, a fourth open mystery (who paid the tab), 41 more invoice lines, 25 PAKO Rates It, 20 Garage Files, 15 Frozen Frame, 15 Ask the Merc, 8 Shield Moments, 24 Christmas Countdown days, and a PAKO Quiz series built from the lore facts.
- **Ten seasons.** Every season has a tagline, a theme, an arc, a season question and a home set. Seasons 1–3 come from the owner's bible. Seasons 4–10 are PAKOENGINE drafts, six episodes each:
  4 *Lost & Found* (returning what he "held"), 5 *Front-Left* (learning to let someone stand beside him), 6 *The Last Second* (ONE, the frozen final second of BIGBANG's countdown, follows him home), 7 *Old Debts* (Mercenary Row, Old Brass, paying it forward), 8 *The Knot* (inside folded time; a deal with MARU, one thread a year), 9 *Christmas Eve, Again* (the anniversary; he does not reach), 10 *Keep the Change* (Christmas finished, the invoice kept, a new tarp moves).
  New drafts: ONE and Old Brass (cast), the Knot and Old Brass's bench (places), "Counting Up" and "Tick." (running gags), two more open mysteries, new lore facts and quiz questions. Every open mystery comes back across seasons and none is ever answered (tests check this).
- **Story layer** (`story.ts`, `craft.ts`): a series spine (premise, series question, theme, the lie PAKO believes and the truth he learns), six world rules that keep ten seasons consistent, character arcs, and 16 threads of setups and payoffs (11 that pay off, 5 open mysteries that only deepen). Every episode has a dramatic question, three hook lines, one concrete detail to linger on and a pinned-comment prompt. Episode 8.5 now says why the machine exists, without answering any open mystery.
- **Edited like a real short:** the first two seconds carry a hook line (A/B/C; batches rotate them so you can compare). Mystery and action episodes cold-open on the decisive moment, then rewind. 60 s episodes open with a faded "previously". The camera cuts at least every 2.6 s, between reaction close-ups, wider angles and close-ups of the prop that carries the scene. A "Part N" marker tells new viewers there is more.
- **Post package:** the line people will quote, a series marker and one honest ask; four or five specific hashtags; the pinned comment; a tease for the next part; the threads the post plants or pays; and its stage on the way from stranger to fan (Discover, Invest, Believe, Belong). All of it is in the post JSON.
- **Copy check** (`style.ts`): flags hype and filler words, clichés, begging calls to action, emoji and exclamation pile-ups, and hashtag spam. Tests run it over every line of the bible and every generated caption; the editor runs it live on your edits.
- **Season trailers:** one per season (title card, tagline, three moments, the season question, never the finale's ending). Batches post a season's trailer right before its first episode.
- **Scripts** (`planner.ts`): the bible's structures for 8 s, 15 s, 30 s, 60 s and 3–8 min compilations (with a recap), 9:16 or 16:9. Scenes borrow time from each other so no line gets cut off. The output JSON follows the bible: title, timed scenes (visual, dialogue, on-screen text, sound), caption, hashtags, thumbnail text, canon level and approval status.
- **Batches and ledger:** story episodes in order, skits in between, a Countdown post every day from 1 to 24 December, no repeated episodes, jokes or invoice lines, and no vibe three times in a row. With "Allow PROPOSED" off, only CANON and SKIT material is used. "Mark as posted" records a post in the ledger.
- **Video** (`render.ts`): eight colourful sets (garage, Yawa Zone, slice shop, CHAGY's lab, Mercenary Row, Christmas street, inside the bubble, the cracked sky), props (tarp machine, stasis bubble, invoice receipt, pizza box, window with plate, BIGBANG countdown, crate, radio, Stasis Shield) and six camera moves. Word-by-word captions, a STORY, SKIT or GAMEPLAY tag, and an "AI-assisted video" mark are always drawn on the frame. Shield Moments need the user's own PIXPAKO recording, because they must show real gameplay.
- **Sound** (`audio.ts`): original music synthesised per vibe (or the user's own track, with a rights checkbox), stings, voice-over placed on its scenes, and music ducked under speech. Everything is rendered offline into one buffer. Voice options: none, browser voice (preview only, because browsers can't record it) and cloud voice through `/api/tts`: free Kokoro in the browser (the default: no key, no limits), free Azure AI Speech (paced to the free tier) or OpenAI. Each character gets a distinct voice and delivery, and lines are saved in the browser.
- **Export:** real-time recording to MP4 where the browser can (H.264 in Chrome), otherwise WebM. Also a thumbnail PNG and the post JSON. Export stays locked until the material is approved and a person ticks the review box.
- **Growth tab:** lore coverage (how many facts fans have seen), the four-stage plan, a guardrails checklist, and a results log (3-second hold, completion, shares, follows per 1,000 views).

## Languages

Both pages are available in English, Español, Português (Brasil), Français and Deutsch.
- **Choosing:** the first visit follows the browser's language. The choice is saved, shared by both pages, and can be changed under Output → Appearance in the studio or at the top of the PIXPAKO settings (the page reloads, settings are kept).
- **How it works (`src/i18n/`):** English text is the key, gettext-style. At startup, before any other code runs, the page's text and labels are swapped for the chosen language, and code calls `tr('Downloading {name}…', { name })`. Only the chosen language's file is downloaded (about 24 kB gzipped), and anything without a translation stays in English.
- **Kept as they are:** chat commands (`!join`, `r 5`…), brand and character names, platform terms, the 60 quiz questions (English only for now), and the AI co-host's prompts.
- **Checks:** `tests/i18n/i18n.test.ts` collects every string on both pages and every `tr()` call, and fails if a language is missing one, has a stale entry, or changes a `{placeholder}` or HTML tag. To add a language, add a dictionary file and a line in `LANGUAGES`; the test lists what to translate.

## Install, offline and reliability

- **Install:** browsers that support it (Chrome, Edge, Android) show an **Install** button in the top bar. On iPhone and iPad use Share → Add to Home Screen. The installed app has shortcuts to the studio and to PIXPAKO.
- **Offline:** a service worker (`public/sw.js`) keeps the app's files, so pages you've opened once also open with no connection. Pages are fetched from the network first, so a new deploy shows straight away; the saved copy is only used when the network fails or takes more than 6 s. Hashed app files, characters and icons are served from the saved copy. The MediaPipe runtime and models and Google Fonts are served from the saved copy and refreshed in the background. APIs, chat, IPFS, AI providers and audio/video range requests always go to the network. The build writes the list of app files into the service worker (`vite.config.ts`), so all of them are saved when it installs, and files left over from old deploys are trimmed.
- **Graphics resets:** if the device takes the 3D view away (WebGL context lost), a notice appears and PIXPAKO pauses the game. three.js rebuilds the scene when the view comes back. If it doesn't come back within 5 s, a Reload button appears (`src/ui/resilience.ts`).
- **Unexpected errors:** uncaught errors show one message at most every 8 s. Cancelled downloads and similar noise are ignored, and the last 20 errors are kept in `window.__pixelloomErrors` for support.
- **Share previews:** both pages have Open Graph and Twitter card tags with 1200×630 images (`public/og/`). On Netlify the build fills in the site's address so the image links are absolute.
- **CI:** `.github/workflows/pixelloom.yml` runs `npm ci`, the tests and the build on every push and pull request that touches the app, and adds a bundle-size summary.

## Body tracking (webcam)

Inspired by [MachineLearningBodyTrackingUnity](https://github.com/camiloNemocon/MachineLearningBodyTrackingUnity) (ThreeDPose in Unity/Barracuda). That project's model is licensed for non-commercial use only and needs Unity, so PIXELLOOM re-implements the same idea in the browser:

1. **Models:** MediaPipe PoseLandmarker (Fast = lite, 5.8 MB; Accurate = full, 9.4 MB) gives 33 world-space 3D points. HandLandmarker (7.8 MB) adds 21 points per hand when **Hands & fingers** is on. Models download on first use; nothing runs until body tracking is switched on and the camera is live.
2. **Smoothing:** a One Euro filter per point (the Unity project uses a fixed Kalman filter). The **Smoothing** slider trades lag for jitter. Parts that leave the frame or lose visibility fade out instead of snapping.
3. **Retargeting:** each bone is aimed along the tracked limb direction in the avatar's rest pose, so it works on VRM, Mixamo, Ready Player Me and most humanoid GLBs without per-rig tuning. Hands aim at the middle-finger knuckle, then twist to match the palm. Finger curls need named finger bones (VRM, Mixamo, RPM).
4. **Modes:** **Upper body** (default) moves the spine, chest, shoulders, arms and hands; legs stay put. **Full body** adds hips, legs and root motion; press **Calibrate** while standing where you'll stream to set the baseline.
5. **With Dance Studio:** **Your moves lead** lets your arms override the dance; **The dance leads** blends your arms in at the strength the dance leaves free.

Limits: Chagy's rig uses generic `bone_*` names, so it gets arms and torso but no fingers. The built-in Loomie has no arms and only follows your torso twist and lean. Expect the best results with good light and your elbows in frame.

## Run locally

```bash
cd pixelloom
npm install
npm run dev        # http://localhost:5173 (camera and mic need localhost or HTTPS)
npm test           # Vitest suite
npm run build      # typecheck (app + functions) and production bundle in dist/
```

The AI proxy only exists on Netlify. Locally, either run `npx netlify dev` from the repo root, or pick **AI → Connection → Direct** and point it at a local model, for example Ollama at `http://localhost:11434/v1` with no key.

## Deploy to Netlify

`netlify.toml` lives at the **repository root** and builds from `pixelloom/`.

1. In Netlify choose **Add new site → Import an existing project** and pick this repo.
2. Set the branch to deploy to `pixelloom`. Netlify reads base, command, publish, and functions from `netlify.toml`, so leave those fields empty.
3. Under **Site configuration → Environment variables**, add the variables below. They are only needed for the AI co-host and cloud voice. Tracking, lip-sync, chat, and output work without them.
4. Deploy. The build runs `npm ci && npm test && npm run build`, so a failing test stops the deploy.

| Variable | Required | Purpose |
| --- | --- | --- |
| `LLM_API_KEY` | for AI | Key for your OpenAI-compatible provider. Never sent to the browser. |
| `LLM_BASE_URL` | no | Defaults to `https://api.openai.com/v1`. Works with OpenRouter, Groq, Together, and similar providers. |
| `LLM_MODEL` | no | Default model. Defaults to `gpt-4o-mini`. |
| `LLM_ALLOWED_MODELS` | no | Comma-separated models the studio may request. Anything else falls back to `LLM_MODEL`. |
| `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` | no | **Free cloud voice** (Azure AI Speech, Free F0 tier: 0.5 million characters a month at no cost, 20 lines a minute). Used first when set. See "Free cloud voice (Azure)" below. |
| `AZURE_SPEECH_VOICE` / `AZURE_SPEECH_ENDPOINT` | no | Default Azure voice (default `en-US-AndrewNeural`; studio voice names like `nova` are mapped to similar Azure voices) and an optional custom endpoint instead of the region. |
| `TTS_PROVIDER` | no | `azure` or `openai`, when both are configured. Default: Azure. |
| `TTS_API_KEY` / `TTS_BASE_URL` / `TTS_MODEL` / `TTS_VOICE` | no | Cloud voice. Falls back to the LLM key and URL, with model `gpt-4o-mini-tts` and voice `nova`. |
| `PIXELLOOM_ACCESS_TOKEN` | **recommended** | Shared secret that users enter in the AI tab. Without it, anyone with your URL can spend your AI credits. |
| `PIXELLOOM_ALLOWED_ORIGINS` | no | Extra origins allowed to call the API, comma-separated. The site's own origin is always allowed. |

See `.env.example` for a copy-paste template.

### Server-side protections

- Keys stay in Netlify env vars. `/api/config` reports only booleans and the default model name.
- Every function checks the origin (cross-site browser calls are rejected), an optional constant-time token, the HTTP method, body size, message schema, and roles. Content length, `max_tokens` (≤ 400), and temperature are clamped. Model overrides are allow-listed.
- Code-based Netlify rate limits apply per IP: 30 req/min on `/api/llm` and 60 req/min on `/api/tts`.
- Upstream error bodies are logged server-side and not returned to the browser.

### Free in-browser voice (Kokoro)

PAKOENGINE's default AI voice needs no setup: Voice-over → AI voice → **Free in browser**. It runs the Kokoro-82M model (Apache-2.0) on the viewer's own device in a web worker: no key, no account, no quota, no cost. The first use downloads about 95 MB (the pinned `kokoro-js` build from jsDelivr and the model from Hugging Face). After that the browser keeps it and it works offline. Every character gets its own Kokoro voice and speed, and generated lines are saved in the browser like Azure lines.

The library is loaded at runtime instead of being bundled, because it contains eSpeak NG (GPL-3.0). See [THIRD_PARTY.md](THIRD_PARTY.md). If a server voice (Azure or OpenAI) isn't configured or runs out, PAKOENGINE falls back to, or points you to, this voice.

### Free cloud voice (Azure)

1. Create a free Azure account at https://azure.microsoft.com/free.
2. In the Azure portal, create a **Speech** resource (Azure AI services → Speech). Choose the **Free F0** pricing tier and a region such as `eastus` or `westeurope`.
3. Open the resource → **Keys and Endpoint**. Copy **Key 1** and the **Location/Region**.
4. In Netlify → Site configuration → Environment variables, add `AZURE_SPEECH_KEY` (the key) and `AZURE_SPEECH_REGION` (for example `eastus`). Add `PIXELLOOM_ACCESS_TOKEN` too, so strangers can't use up your free quota.
5. Redeploy. In PAKOENGINE choose Voice-over → Cloud voice → **Free (Azure)** and press **Test voice**.

The free tier stops at its monthly allowance instead of charging you. PAKOENGINE paces requests to the free tier's 20 lines a minute and saves every line in the browser, so previews and re-exports don't use the allowance again. The studio's cloud voice uses Azure too when it's the only provider configured.

## Going live

**OBS / virtual camera.** Press **Output** (`O`) to open the output window, add it as **Window Capture** in OBS (use Green or Clear background with a Chroma Key if you want to composite), then click **Start Virtual Camera**. The avatar now works as a webcam in Zoom, Meet, Discord, and Teams. Browsers can't register an OS camera directly, so OBS handles that step.

**WHIP (no OBS).** Paste a WHIP endpoint and bearer token in **Output → Go live directly**. This works with Cloudflare Stream, LiveKit, Dolby.io, Twitch WHIP, and MediaMTX. The endpoint must allow CORS from your site.

**Audio.** The mic (optional) and cloud TTS go into recordings and WHIP. Browser TTS plays through your speakers only, so capture desktop audio in OBS if you use it.

## Project layout

```
pixelloom/
├── index.html                 Studio markup (seven tabs, dock, stage)
├── pixpako/index.html         PIXPAKO game page
├── netlify/
│   ├── functions/             llm.ts (streaming proxy), tts.ts, config.ts
│   └── lib/http.ts            Shared validation / auth helpers (not deployed as a function)
├── public/                    favicon, avatars/ (bundled GLBs), pixpako/monsters/ (CC0 sprites)
├── src/
│   ├── main.ts                Bootstraps Studio, panels, shortcuts
│   ├── app/                   Studio (composition root), settings, typed events, FrameClock
│   ├── tracking/              FaceTracker, FrameProcessor, OneEuroFilter, mixFrame, types
│   ├── body/                  BodyTracker (Pose + Hands), solver, BodyFilter, BodyController
│   ├── avatar/                AvatarStage, ProceduralAvatar, VrmAvatar, GlbAvatar, BodyRig, IdleDriver, EmotionTimeline
│   ├── audio/                 AudioEngine, visemes (DSP), textVisemes, speech (engines + Speaker)
│   ├── chat/                  ChatHub, TwitchChat, irc parser, YouTubeChat
│   ├── llm/                   LlmClient, sse, sentences, policy, emotion, StreamerBrain
│   ├── output/                Compositor, text wrap, Recorder, OutputWindow, WhipPublisher
│   ├── gifts/                 Gift Engine: platform parsers, bridge, tiers/goal/leaderboard, alert queue, simulator
│   ├── ui/                    Declarative settings binding, DOM helpers, panels/
│   └── pixpako/               Game: core/ (simulation, no DOM), input/ (keys, gestures, camera), render/ (three.js), main.ts
└── tests/                     Vitest: tracking, audio, chat, llm, output, app, functions, body, pixpako, gifts
```

## Notes and limits

- The Pizzarophuges files are about 26 MB each, and about 22 MB of that is morph-target data. Running them through `gltf-transform` (quantize + meshopt) should cut them to roughly a third; the loader already supports meshopt.
- The MediaPipe model (~4 MB), its WASM runtime, the Google fonts, and the sample VRM load from public CDNs. Vendor them into `public/` for offline or locked-down deployments, and add a Content-Security-Policy once you have.
- YouTube live chat polling uses Data API quota (~5 units per poll). Long streams on the default 10k/day quota need a quota increase.
- Some platforms require disclosure of AI-generated or synthetic content. Check Twitch and YouTube policies before streaming with the AI co-host.
- The pretrained VoxCeleb research code in the repository root is unrelated to PIXELLOOM and keeps its own license.
