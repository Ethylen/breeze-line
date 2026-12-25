// Music from YouTube (the Lofi Girl live radio) through the official IFrame Player API.
//
// - Nothing is requested from YouTube before the ride begins with this source switched on.
// - The player is a visible card (.bl-radio): YouTube does not allow hidden or audio-only embeds.
// - Anything can go wrong out there (offline, blocked by a content policy, embedding disabled, the live
//   stream replaced by a new one): then the card disappears and the built-in music simply carries on.
const API_URL = 'https://www.youtube.com/iframe_api';
const API_TIMEOUT = 12000;      // ms to load the API and get the player ready
const STORE = 'bl.radio';

let apiPromise = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ||= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = API_URL; s.async = true;
    s.onerror = () => { s.remove(); apiPromise = null; reject(new Error('YouTube could not be reached')); };
    document.head.append(s);
  });
  return apiPromise;
}

/** `playing`: the radio has taken over from the built-in music. onChange(): that changed. say(text, ms): show a short message. */
export function createRadio({ youtubeId, youtubeLabel, volume, onChange, say }) {
  let on = true, playing = false, failed = false;
  let card = null, player = null, ready = false, timer = 0, token = 0;
  let want = { active: false, muted: false }, sent = null;
  try { on = localStorage.getItem(STORE) !== 'off'; } catch { /* storage may be unavailable */ }

  function setPlaying(p) { if (playing !== p) { playing = p; onChange(); } }

  function close() {
    clearTimeout(timer); token++;
    try { player?.destroy(); } catch { /* already gone */ }
    card?.remove();
    card = player = sent = null; ready = false;
    setPlaying(false);
  }
  function fail(why) {
    console.info(`[radio] ${why}; using the built-in music`);
    failed = true;
    close();
    say(`${youtubeLabel} can’t play here, so the built-in music stays on`, 5200);
  }

  function open() {
    const mine = ++token;
    card = document.createElement('div');
    card.className = 'bl-radio';
    const slot = document.createElement('div');
    card.append(slot);
    document.getElementById('ui').append(card);
    timer = setTimeout(() => fail('the player did not get ready in time'), API_TIMEOUT);
    loadApi().then((YT) => {
      if (mine !== token) return;                              // switched off while loading
      player = new YT.Player(slot, {
        videoId: youtubeId, width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            if (mine !== token) return;
            clearTimeout(timer); ready = true;
            const frame = player.getIframe?.();
            if (frame) frame.title = `${youtubeLabel} on YouTube`;
            player.setVolume(volume);
            apply();
          },
          onStateChange: (e) => {
            if (mine !== token) return;
            // paused with the player's own button: stay quiet, do not bring the built-in music back
            if (e.data === YT.PlayerState.PLAYING) setPlaying(true);
            else if (e.data === YT.PlayerState.ENDED) setPlaying(false);
          },
          onAutoplayBlocked: () => { if (mine === token) say(`Press play on the ${youtubeLabel} player to start the music`, 5200); },
          onError: (e) => { if (mine === token) fail(`YouTube error ${e.data}`); },
        },
      });
    }).catch((err) => { if (mine === token) fail(err.message); });
  }

  /** Bring the player in line with what is wanted; only sends real changes, so its own buttons keep working. */
  function apply() {
    const active = on && want.active;
    if (card) card.hidden = !on || !want.shown;
    if (!ready) return;
    if (!sent || sent.muted !== want.muted) { if (want.muted) player.mute(); else player.unMute(); }
    if (!sent || sent.active !== active) { if (active) player.playVideo(); else player.pauseVideo(); }
    sent = { active, muted: want.muted };
  }

  return {
    label: youtubeLabel,
    /** 0..100 (iPhones and iPads ignore this: there only the hardware buttons set the volume of a video). */
    setVolume(v) { volume = v; if (ready) player.setVolume(v); },
    get on() { return on; },
    get playing() { return playing; },
    setOn(v) {
      on = !!v; failed = false;                                // switching it on again retries
      try { localStorage.setItem(STORE, on ? 'on' : 'off'); } catch { /* ignore */ }
      if (!on) close();
    },
    /** active: music should be heard now; muted: the app's sound switch. */
    update({ active, muted }) {
      want = { active, muted, shown: active || document.hidden };
      if (on && active && !card && !failed) open();
      apply();
    },
  };
}
