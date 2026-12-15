// @ts-check
/**
 * Rule-based fallback: keyword + number extraction with a mood lexicon.
 * Produces the same plan schema as the AI path. Required, not optional:
 * every P0 prompt works with no AI at all.
 */
import { validatePlan, summarize } from './schema.js';

export const CLARIFY_CHIPS = ['Warmer', 'Brighter', 'Slower', 'More bass'];

/** @param {any} s @returns {'A'|'B'} */
function activeDeck(s) {
  const x = s.mixer.crossfader;
  if (x < 50) return 'A';
  if (x > 50) return 'B';
  if (s.decks.B.playing && !s.decks.A.playing) return 'B';
  return 'A';
}
const other = (/** @type {'A'|'B'} */ d) => (d === 'A' ? 'B' : 'A');
const has = (/** @type {string} */ t, /** @type {RegExp} */ re) => re.test(t);
const clampDb = (/** @type {number} */ v) => Math.max(-12, Math.min(12, Math.round(v * 10) / 10));

/**
 * @param {string} input
 * @param {any} state current store state (plain or proxy)
 * @returns {import('./schema.js').Plan}
 */
export function fallbackParser(input, state) {
  const t = ` ${input.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim()} `;
  const active = activeDeck(state);
  /** @type {import('./schema.js').PlanAction[]} */
  const actions = [];
  let rules = 0;
  /** @type {string[]} */
  const notes = [];

  const namedA = /\b(deck|track|side) (a|one)\b/.test(t) || /\b(on|to|for) a$/.test(t.trim());
  const namedB = /\b(deck|track|side) (b|two)\b/.test(t) || /\b(on|to|for) b$/.test(t.trim());
  /** @type {'A'|'B'|null} */
  const named = namedA && !namedB ? 'A' : namedB && !namedA ? 'B' : null;

  const evenly = has(t, /\b(evenly|50 ?\/ ?50|fifty.fifty|equal(ly)?|both (tracks|decks) (together|equally)|(to the )?(middle|centre|center))\b/);
  const wantsTransition = has(t, /\b(transition|blend|fade|crossfade|cross.fade|switch( over)? to|mix (in|into)|bring in|go to the other|move to)\b/);
  /** @type {'A'|'B'|'center'|null} */
  let xfTo = null;
  if (evenly && has(t, /\b(blend|both|mix|crossfader|fader|evenly|middle|centre|center)\b/)) xfTo = 'center';
  else if (wantsTransition) xfTo = named ?? other(active);

  let duration = 8;
  const secs = t.match(/\b(?:over|in|for|across)\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)\b/);
  const beats = t.match(/\b(?:over|in|for|across)\s+(\d+)\s*(?:beats?|bars?)\b/);
  if (secs) duration = Number(secs[1]);
  else if (beats) {
    const n = Number(beats[1]) * (/bars?/.test(beats[0]) ? 4 : 1);
    const d = state.decks[active];
    const bpm = d.bpm ? d.bpm * d.rate : 120;
    duration = (n * 60) / bpm;
  } else if (has(t, /\b(quick|quickly|fast|sudden|suddenly|instant|now)\b/)) duration = 2;
  else if (has(t, /\b(slow|slowly|smooth|smoothly|gradual|gradually|gentle|gently|long)\b/)) duration = 12;
  if (xfTo === 'center' && !secs && !beats && !has(t, /\b(slow|slowly|smooth|smoothly|gradual|gradually)\b/)) duration = 1;

  if (xfTo) {
    actions.push({ type: 'crossfade', to: xfTo, durationSec: duration });
    rules++;
  }

  // EQ and tempo go to the incoming deck during a transition, else the named or active deck.
  /** @type {'A'|'B'} */
  const target = xfTo === 'A' || xfTo === 'B' ? xfTo : named ?? active;
  const eq = state.decks[target].eq;
  /** @type {{ low: number, mid: number, high: number }} */
  const delta = { low: 0, mid: 0, high: 0 };
  /** @type {Record<string, number>} absolute targets */
  const absolute = {};

  if (has(t, /\b(reset|flatten|flat|clear|zero)\b.*\b(eq|equali[sz]er|tone|bands?)\b|\b(eq|equali[sz]er)\b.*\b(reset|flat)\b/)) {
    const decks = named ? [named] : /** @type {const} */ (['A', 'B']);
    for (const d of decks) for (const b of /** @type {const} */ (['low', 'mid', 'high'])) actions.push({ type: 'eq', deck: d, band: b, gainDb: 0 });
    rules++;
  } else {
    const strongWarm = has(t, /\b(rainy|rain|lo-?fi|lofi|night)\b/) && has(t, /\b(rainy|rain|lo-?fi|lofi|warm|warmer|cozy|mellow)\b/);
    if (has(t, /\b(warm|warmer|warmth|cozy|cosy|rainy|lo-?fi|lofi|mellow|softer|soft)\b/)) {
      delta.high += strongWarm ? -6 : -4;
      delta.low += strongWarm ? 3 : 2;
      rules++;
    }
    if (has(t, /\b(bright|brighter|crisp|crisper|airy|sparkle|sparkly|shiny|clearer)\b/)) {
      delta.high += 4;
      delta.mid -= 1;
      rules++;
    }
    if (has(t, /\b(energetic|energy|lively|hype|upbeat|pumping)\b/)) {
      delta.mid += 2;
      rules++;
    }
    if (has(t, /\b(radio|am radio|old.?school radio|vintage|telephone|tinny)\b/)) {
      delta.low -= 2;
      delta.mid += 2;
      delta.high -= 4;
      rules++;
    }
    if (has(t, /\b(dark|darker|muffled|underwater)\b/)) {
      delta.high -= 5;
      rules++;
    }

    // Explicit band moves: "more bass", "cut the highs", "boost mids".
    const UP = '(more|boost|raise|add|increase|turn up|pump up|louder)';
    const DOWN = '(less|cut|reduce|lower|kill|remove|drop|turn down|decrease|no)';
    const BASS = '(bass|lows?|low end|sub|kick)';
    const MIDS = '(mids?|middle|vocals?)';
    const HIGHS = '(highs?|treble|tops?|high end|hi-?hats?|cymbals?)';
    const bandRe = (/** @type {string} */ verb, /** @type {string} */ band) => new RegExp(`\\b${verb}\\s+(?:the\\s+|some\\s+|a bit of\\s+|of the\\s+)?${band}\\b`);

    if (has(t, bandRe(DOWN, BASS))) (delta.low -= 6), rules++;
    else if (has(t, bandRe(UP, BASS)) || has(t, /\b(punchy|punchier|club|heavy|heavier|bassy|boomy|thump)\b/) || has(t, /\bbass(ier)?\b/)) {
      delta.low += 5;
      rules++;
    }
    if (has(t, bandRe(DOWN, HIGHS))) (absolute.high = Math.min(eq.high - 6, -6)), rules++;
    else if (has(t, bandRe(UP, HIGHS))) (delta.high += 4), rules++;
    if (has(t, bandRe(DOWN, MIDS))) (delta.mid -= 4), rules++;
    else if (has(t, bandRe(UP, MIDS))) (delta.mid += 3), rules++;

    for (const band of /** @type {const} */ (['low', 'mid', 'high'])) {
      if (band in absolute) {
        actions.push({ type: 'eq', deck: target, band, gainDb: clampDb(absolute[band]) });
      } else if (delta[band] !== 0) {
        actions.push({ type: 'eq', deck: target, band, gainDb: clampDb(eq[band] + delta[band]) });
      }
    }
  }

  const bpmMatch =
    t.match(/\b(\d{2,3}(?:\.\d)?)\s*-?\s*bpm\b/) ||
    t.match(/\b(?:slow|speed|bring|take|set|drop|tempo|bpm|pitch)\b[a-z ]{0,20}?\bto\s+(\d{2,3}(?:\.\d)?)\b/);
  const matchTempo = has(t, /\b(match|sync|align|lock)\b.*\b(tempos?|bpms?|beats?|speeds?|decks?|tracks?)\b/);
  if (bpmMatch) {
    actions.push({ type: 'tempo', deck: target, bpm: Number(bpmMatch[1]) });
    rules++;
  } else if (matchTempo) {
    const src = state.decks[active];
    const incoming = other(active);
    if (src.bpm) actions.push({ type: 'tempo', deck: incoming, bpm: Math.round(src.bpm * src.rate * 10) / 10 });
    else notes.push(`Tempo can’t be matched: Deck ${active} has no detected BPM.`);
    rules++;
  } else if (has(t, /\b(slower|slow (it )?down|chill(er)? tempo|less fast)\b/)) {
    const d = state.decks[target];
    if (d.bpm) actions.push({ type: 'tempo', deck: target, bpm: Math.round(d.bpm * d.rate * 0.92) });
    else notes.push(`Tempo skipped: Deck ${target} has no detected BPM yet.`);
    rules++;
  } else if (has(t, /\b(faster|speed (it )?up|quicker tempo)\b/)) {
    const d = state.decks[target];
    if (d.bpm) actions.push({ type: 'tempo', deck: target, bpm: Math.round(d.bpm * d.rate * 1.08) });
    else notes.push(`Tempo skipped: Deck ${target} has no detected BPM yet.`);
    rules++;
  }

  // Ambiguous → ask, don't guess
  if (!rules) {
    return {
      summary: 'Not sure what to change — pick a direction',
      actions: [],
      confidence: 0,
      suggestions: CLARIFY_CHIPS,
    };
  }

  const plan = validatePlan({ summary: '', actions, confidence: Math.min(0.9, 0.55 + rules * 0.1) }, state);
  plan.summary = summarize(plan.actions);
  const allNotes = [...(plan.notes ?? []), ...notes];
  if (allNotes.length) plan.notes = allNotes;
  if (!plan.actions.length) plan.summary = 'Nothing to change yet';
  return plan;
}
