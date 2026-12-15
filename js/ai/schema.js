// @ts-check
import { PromptValidationError } from '../util/errors.js';

/**
 * Plan schema shared by the on-device AI path and the fallback parser.
 * Passed to the Prompt API as responseConstraint so the model returns valid JSON.
 * `suggestions` carries clarifying chips when the prompt is ambiguous.
 */
export const PLAN_SCHEMA = {
  type: 'object',
  required: ['summary', 'actions', 'confidence'],
  additionalProperties: false,
  properties: {
    summary: { type: 'string' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    suggestions: { type: 'array', items: { type: 'string' }, maxItems: 4 },
    actions: {
      type: 'array',
      maxItems: 8,
      items: {
        anyOf: [
          {
            type: 'object',
            required: ['type', 'to', 'durationSec'],
            properties: {
              type: { const: 'crossfade' },
              to: { enum: ['A', 'B', 'center'] },
              durationSec: { type: 'number', minimum: 0.5, maximum: 32 },
            },
          },
          {
            type: 'object',
            required: ['type', 'deck', 'band', 'gainDb'],
            properties: {
              type: { const: 'eq' },
              deck: { enum: ['A', 'B'] },
              band: { enum: ['low', 'mid', 'high'] },
              gainDb: { type: 'number', minimum: -12, maximum: 12 },
            },
          },
          {
            type: 'object',
            required: ['type', 'deck', 'bpm'],
            properties: {
              type: { const: 'tempo' },
              deck: { enum: ['A', 'B'] },
              bpm: { type: 'number', minimum: 60, maximum: 180 },
            },
          },
        ],
      },
    },
  },
};

/**
 * @typedef {{ type: 'crossfade', to: 'A'|'B'|'center', durationSec: number }
 *   | { type: 'eq', deck: 'A'|'B', band: 'low'|'mid'|'high', gainDb: number }
 *   | { type: 'tempo', deck: 'A'|'B', bpm: number }} PlanAction
 * @typedef {{ summary: string, actions: PlanAction[], confidence: number, suggestions?: string[], notes?: string[] }} Plan
 */

/** @param {number} v @param {number} a @param {number} b */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
const DECK = new Set(['A', 'B']);
const BAND = new Set(['low', 'mid', 'high']);

/**
 * Validate and clamp a plan: EQ ±12 dB, BPM 60–180, duration 0.5–32 s.
 * Unknown action types are dropped. Throws PromptValidationError if the shape is wrong.
 * When `state` is given, tempo actions on decks without a detected BPM are dropped with a note.
 * @param {any} raw
 * @param {any} [state]
 * @returns {Plan}
 */
export function validatePlan(raw, state) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PromptValidationError('Plan is not an object');
  if (!Array.isArray(raw.actions)) throw new PromptValidationError('Plan has no actions array');
  /** @type {PlanAction[]} */
  const actions = [];
  /** @type {string[]} */
  const notes = [];
  const seen = new Map();

  for (const a of raw.actions.slice(0, 12)) {
    if (!a || typeof a !== 'object') continue;
    /** @type {PlanAction | null} */
    let clean = null;
    if (a.type === 'eq' && DECK.has(a.deck) && BAND.has(a.band) && Number.isFinite(Number(a.gainDb))) {
      clean = { type: 'eq', deck: a.deck, band: a.band, gainDb: r1(clamp(Number(a.gainDb), -12, 12)) };
    } else if (a.type === 'tempo' && DECK.has(a.deck) && Number.isFinite(Number(a.bpm))) {
      clean = { type: 'tempo', deck: a.deck, bpm: r1(clamp(Number(a.bpm), 60, 180)) };
      if (state && !state.decks[a.deck].bpm) {
        notes.push(`Tempo skipped: Deck ${a.deck} has no detected BPM yet.`);
        clean = null;
      }
    } else if (a.type === 'crossfade' && (DECK.has(a.to) || a.to === 'center')) {
      const d = Number(a.durationSec);
      clean = { type: 'crossfade', to: a.to, durationSec: r1(clamp(Number.isFinite(d) ? d : 8, 0.5, 32)) };
    }
    if (!clean) continue;
    // Later actions on the same target replace earlier ones.
    const key = clean.type === 'eq' ? `eq.${clean.deck}.${clean.band}` : clean.type === 'tempo' ? `tempo.${clean.deck}` : 'xf';
    if (seen.has(key)) actions[seen.get(key)] = clean;
    else {
      seen.set(key, actions.length);
      actions.push(clean);
    }
  }

  const conf = Number(raw.confidence);
  /** @type {Plan} */
  const plan = {
    summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim().slice(0, 160) : summarize(actions),
    actions,
    confidence: Number.isFinite(conf) ? clamp(conf, 0, 1) : 0.5,
  };
  if (Array.isArray(raw.suggestions)) {
    const s = raw.suggestions.filter((x) => typeof x === 'string' && x.trim()).slice(0, 4).map((x) => x.trim().slice(0, 40));
    if (s.length) plan.suggestions = s;
  }
  if (notes.length) plan.notes = notes;
  return plan;
}

/** @param {PlanAction[]} actions */
export function summarize(actions) {
  if (!actions.length) return 'No changes';
  const parts = [];
  const xf = actions.find((a) => a.type === 'crossfade');
  if (xf && xf.type === 'crossfade') parts.push(xf.to === 'center' ? 'Blend both decks evenly' : `Crossfade to Deck ${xf.to}`);
  if (actions.some((a) => a.type === 'eq')) parts.push('shape the EQ');
  const t = actions.find((a) => a.type === 'tempo');
  if (t && t.type === 'tempo') parts.push(`set ${t.bpm} BPM`);
  const s = parts.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** @param {number} db */
const signed = (db) => (db > 0 ? `+${db}` : db < 0 ? `−${Math.abs(db)}` : '0');

/**
 * Plain-language line for one action, for the preview card.
 * @param {PlanAction} a
 * @param {any} state
 */
export function describeAction(a, state) {
  const bandName = { low: 'Bass (low)', mid: 'Mids', high: 'Treble (high)' };
  if (a.type === 'eq') {
    const prev = state.decks[a.deck].eq[a.band];
    return `Deck ${a.deck} ${bandName[a.band]}: ${signed(prev)} dB → ${signed(a.gainDb)} dB`;
  }
  if (a.type === 'tempo') {
    const d = state.decks[a.deck];
    const cur = d.bpm ? Math.round(d.bpm * d.rate * 10) / 10 : null;
    return `Deck ${a.deck} tempo: ${cur ?? '?'} → ${a.bpm} BPM`;
  }
  if (a.to === 'center') return `Crossfader to the middle (50/50) over ${a.durationSec} s`;
  return `Crossfade to Deck ${a.to} over ${a.durationSec} s`;
}
