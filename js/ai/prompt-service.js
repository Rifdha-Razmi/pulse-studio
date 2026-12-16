// @ts-check
/**
 * Vibe prompt pipeline: capture → context → interpret (on-device AI or fallback) → validate.
 * The on-device model is reached only through the global LanguageModel interface
 * (window.ai is treated as absent). Prompts never leave the device.
 */
import { PLAN_SCHEMA, validatePlan } from './schema.js';
import { fallbackParser } from './fallback-parser.js';
import { PromptValidationError } from '../util/errors.js';
import { log } from '../util/diagnostics.js';

/** How long one on-device AI attempt may take before basic mode answers instead. */
const AI_TIMEOUT_MS = 20000;

const LM_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

const SYSTEM_PROMPT = `You turn a DJ's plain-English request into a JSON mix plan for a two-deck mixer.
Allowed actions:
- {"type":"crossfade","to":"A"|"B"|"center","durationSec":0.5-32}  (move the crossfader; "center" = 50/50 blend)
- {"type":"eq","deck":"A"|"B","band":"low"|"mid"|"high","gainDb":-12..12}  (ABSOLUTE target gain; low shelf 250 Hz, peak 1 kHz, high shelf 4 kHz)
- {"type":"tempo","deck":"A"|"B","bpm":60..180}  (target tempo; only for a deck with a known BPM)
Rules: warm/cozy/rainy/lo-fi = cut highs 4-6 dB and add 2-3 dB low. Bright/crisp/airy = add 3-5 dB high, mid -1. Punchy/club/bass = low +4..+6.
Transition/blend/switch = crossfade to the other deck, default 8 s; quick = 2 s; smooth/gradual = 12-16 s.
During a transition, apply EQ and tempo to the incoming deck. Otherwise use the deck the user names, else the active deck.
"Reset the EQ" = every band 0 dB on both decks. If the request is too vague to act on (e.g. "make it better"),
return no actions and 4 short "suggestions" such as "Warmer", "Brighter", "Slower", "More bass".
Always include a short "summary" and a "confidence" between 0 and 1. Reply with JSON only.`;

/** @param {string} text @param {any} s */
function buildPrompt(text, s) {
  const deck = (/** @type {'A'|'B'} */ id) => {
    const d = s.decks[id];
    return {
      track: d.track?.name ?? null,
      bpm: d.bpm ? Math.round(d.bpm * d.rate * 10) / 10 : null,
      playing: d.playing,
      eq: { ...d.eq },
    };
  };
  const x = s.mixer.crossfader;
  const context = {
    activeDeck: x < 50 ? 'A' : x > 50 ? 'B' : s.decks.B.playing && !s.decks.A.playing ? 'B' : 'A',
    crossfader: x,
    decks: { A: deck('A'), B: deck('B') },
  };
  return `Current mixer state: ${JSON.stringify(context)}\nRequest: "${text}"`;
}

export class PromptService {
  /** @param {ReturnType<typeof import('../store/store.js').createStore>} store */
  constructor(store) {
    this.store = store;
    /** @type {any} */
    this.session = null;
    this.creating = null;
    this.pollTimer = 0;
    /** @type {Promise<void> | null} */
    this.warming = null;
  }

  get supported() {
    return typeof self !== 'undefined' && 'LanguageModel' in self;
  }

  /** @param {Record<string, unknown>} ai */
  setAi(ai) {
    this.store.dispatch({ type: 'SET_AI', ai });
  }

  /** Detect availability. Creates the session right away only if the model is already "available". */
  async init() {
    if (!this.supported) {
      this.setAi({ mode: 'basic', availability: 'unavailable' });
      return;
    }
    try {
      const LM = /** @type {any} */ (self).LanguageModel;
      const availability = await LM.availability(LM_OPTIONS);
      this.setAi({ availability, mode: 'basic' });
      if (availability === 'available') await this.createSession();
      // A reload during the download doesn't stop Chrome's download: re-attach to it
      // (or, if the browser wants a click first, keep checking until it finishes).
      else if (availability === 'downloading') {
        await this.createSession();
        if (!this.session) this.watchDownload();
      }
    } catch (err) {
      log('warn', `LanguageModel.availability failed: ${err}`);
      this.setAi({ mode: 'basic', availability: 'unavailable' });
    }
  }

  /** Must be called from a user gesture when the model is "downloadable"/"downloading". */
  async enable() {
    if (!this.supported || this.session) return;
    await this.createSession();
  }

  /**
   * The first prompt after the model loads is slow (the model is moved onto the GPU).
   * Done once, when the user starts on a prompt (not at page load, where it would
   * compete with the mixer and visualiser for the GPU).
   */
  warmUp() {
    if (this.warmed || !this.session) return;
    this.warmed = true;
    const run = () => {
      const session = this.session;
      if (!session) return;
      this.warming = (async () => {
        try {
          const clone = await session.clone();
          await clone.prompt('Reply with {}', { responseConstraint: { type: 'object' } });
          clone.destroy?.();
        } catch (err) {
          log('warn', `AI warm-up failed: ${err}`);
        } finally {
          this.warming = null;
        }
      })();
    };
    run();
  }

  /** Poll availability while Chrome finishes a download started earlier; then turn AI on. */
  watchDownload() {
    if (this.pollTimer) return;
    const LM = /** @type {any} */ (self).LanguageModel;
    this.pollTimer = setInterval(async () => {
      try {
        const a = await LM.availability(LM_OPTIONS);
        if (a === 'available') {
          clearInterval(this.pollTimer);
          this.pollTimer = 0;
          await this.createSession();
        } else if (a !== 'downloading') {
          clearInterval(this.pollTimer);
          this.pollTimer = 0;
          this.setAi({ availability: a });
        }
      } catch {
        /* try again next tick */
      }
    }, 15000);
  }

  async createSession() {
    if (this.creating) return this.creating;
    const LM = /** @type {any} */ (self).LanguageModel;
    this.creating = (async () => {
      try {
        this.session = await LM.create({
          ...LM_OPTIONS,
          initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
          monitor: (/** @type {EventTarget} */ m) => {
            m.addEventListener('downloadprogress', (/** @type {any} */ e) => {
              this.setAi({ availability: 'downloading', progress: e.loaded ?? 0 });
            });
          },
        });
        this.setAi({ mode: 'ai', availability: 'available', progress: 1 });
      } catch (err) {
        log('warn', `LanguageModel.create failed: ${err}`);
        this.session = null;
        this.setAi({ mode: 'basic' });
        if (this.store.state.ui.ai.availability === 'downloading') this.watchDownload();
      } finally {
        this.creating = null;
      }
    })();
    return this.creating;
  }

  /**
   * @param {string} text
   * @returns {Promise<{ plan: import('./schema.js').Plan, source: 'ai'|'basic', ms: number }>}
   */
  async interpret(text) {
    const state = this.store.state;
    performance.mark('prompt:start');
    let source = /** @type {'ai'|'basic'} */ ('basic');
    let plan = null;

    if (this.session) {
      if (this.warming) await this.warming;
      let timedOut = false;
      for (let attempt = 0; attempt < 2 && !plan && !timedOut; attempt++) {
        try {
          const stricter = attempt === 1 ? '\nReturn ONLY a JSON object that matches the schema. No prose.' : '';
          const ctrl = new AbortController();
          const timer = setTimeout(() => {
            timedOut = true;
            ctrl.abort(new DOMException('On-device AI took too long', 'TimeoutError'));
          }, AI_TIMEOUT_MS);
          const clone = await this.session.clone();
          let raw;
          try {
            raw = await clone.prompt(buildPrompt(text, state) + stricter, {
              responseConstraint: PLAN_SCHEMA,
              signal: ctrl.signal,
            });
          } finally {
            clearTimeout(timer);
            clone.destroy?.();
          }
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            throw new PromptValidationError('Model reply was not JSON');
          }
          plan = validatePlan(parsed, state);
          if (!plan.actions.length && !plan.suggestions?.length && !plan.notes?.length) {
            throw new PromptValidationError('Model returned an empty plan');
          }
          source = 'ai';
        } catch (err) {
          plan = null;
          // A timeout won't get faster on a retry: answer with basic mode straight away.
          if (timedOut) log('info', `On-device AI took longer than ${AI_TIMEOUT_MS / 1000} s, so basic mode answered.`);
          else log('warn', `AI attempt ${attempt + 1} failed: ${err}`);
        }
      }
      if (!plan) {
        plan = fallbackParser(text, state);
        (plan.notes ??= []).push(
          timedOut ? 'On-device AI took too long, so basic mode answered.' : 'On-device AI’s reply wasn’t usable, so basic mode answered.',
        );
      }
    }
    if (!plan) plan = fallbackParser(text, state);
    const xf = plan.actions.find((a) => a.type === 'crossfade');
    if (xf && xf.type === 'crossfade' && xf.to !== 'center') {
      const d = state.decks[xf.to];
      if (d.status === 'ready' && !d.playing) (plan.notes ??= []).push(`Deck ${xf.to} is paused — press Play on it to hear the transition.`);
      if (d.status !== 'ready') (plan.notes ??= []).push(`Deck ${xf.to} has no track loaded yet.`);
    }

    performance.mark('prompt:end');
    const m = performance.measure('prompt:interpret', 'prompt:start', 'prompt:end');
    return { plan, source, ms: Math.round(m.duration) };
  }

  dispose() {
    this.session?.destroy?.();
    this.session = null;
  }
}
