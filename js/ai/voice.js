// @ts-check
/**
 * Voice prompts via the Web Speech API — on-device only.
 * The PRD's privacy rule says audio and transcripts must never leave the device, so the
 * recogniser runs with processLocally (or the older ondevice-only mode). If the browser
 * cannot guarantee on-device recognition, the mic is disabled with an explanation.
 */
import { SpeechError } from '../util/errors.js';
import { log } from '../util/diagnostics.js';

/** Human messages for Web Speech error codes (shown under the prompt box). */
const SPEECH_ERRORS = {
  'no-speech': 'I didn’t hear anything. Check that the right microphone is selected and speak after the mic turns red.',
  'audio-capture': 'No microphone was found. Connect one, or pick it in Chrome’s site settings, then try again.',
  'language-not-supported': 'The English on-device speech pack isn’t ready. Open Settings → Install on-device speech.',
  network: 'Speech recognition tried to use the network, so it was stopped to keep your audio private.',
  'bad-grammar': 'Voice input stopped unexpectedly. Try again or type your prompt.',
};

const LANG = 'en-US';

export class VoiceService {
  /** @param {ReturnType<typeof import('../store/store.js').createStore>} store */
  constructor(store) {
    this.store = store;
    /** @type {any} */
    this.SR = /** @type {any} */ (self).SpeechRecognition || /** @type {any} */ (self).webkitSpeechRecognition || null;
    /** @type {any} */
    this.rec = null;
    this.listening = false;
  }

  /** @param {Record<string, string>} voice */
  set(voice) {
    this.store.dispatch({ type: 'SET_VOICE', voice });
  }

  /** How (if at all) this browser can keep recognition on the device. */
  onDeviceApi() {
    const SR = this.SR;
    if (!SR) return null;
    if (typeof SR.available === 'function' && 'processLocally' in SR.prototype) return 'processLocally';
    if (typeof SR.availableOnDevice === 'function') return 'legacy';
    return null;
  }

  async init() {
    if (!this.SR) {
      this.set({ status: 'unsupported', reason: 'Voice input isn’t supported in this browser. Typing works the same.' });
      return;
    }
    const api = this.onDeviceApi();
    if (!api) {
      this.set({
        status: 'unsupported',
        reason: 'This browser can only recognise speech on a server, so voice is off to keep your audio private.',
      });
      return;
    }
    try {
      const status =
        api === 'processLocally'
          ? await this.SR.available({ langs: [LANG], processLocally: true })
          : await this.SR.availableOnDevice(LANG);
      if (status === 'available') this.set({ status: 'ready', reason: '' });
      else if (status === 'downloadable' || status === 'downloading')
        this.set({ status: 'needs-install', reason: 'Voice needs a one-time on-device speech pack.' });
      else this.set({ status: 'unsupported', reason: 'On-device speech recognition isn’t available for English here.' });
    } catch {
      this.set({ status: 'unsupported', reason: 'On-device speech recognition isn’t available here.' });
    }
  }

  /** Install the on-device language pack (user gesture). */
  async install() {
    const api = this.onDeviceApi();
    this.set({ status: 'installing', reason: 'Installing the on-device speech pack…' });
    try {
      const ok =
        api === 'processLocally'
          ? await this.SR.install({ langs: [LANG], processLocally: true })
          : await this.SR.installOnDevice(LANG);
      if (ok === false) throw new Error('install refused');
      this.set({ status: 'ready', reason: '' });
      return true;
    } catch {
      this.set({ status: 'needs-install', reason: 'The speech pack couldn’t be installed. Try again later.' });
      return false;
    }
  }

  /** Push-to-talk toggle. Resolves with the final transcript (or ''). */
  async toggle() {
    if (this.listening) {
      this.rec?.stop();
      return '';
    }
    const status = this.store.state.ui.voice.status;
    if (status === 'needs-install') {
      const ok = await this.install();
      if (!ok) throw new SpeechError(this.store.state.ui.voice.reason);
    } else if (status !== 'ready') {
      throw new SpeechError(this.store.state.ui.voice.reason || 'Voice input is not available.');
    }
    return this.listen();
  }

  listen() {
    return new Promise((resolve, reject) => {
      const rec = new this.SR();
      const api = this.onDeviceApi();
      if (api === 'processLocally') rec.processLocally = true;
      else rec.mode = 'ondevice-only';
      rec.lang = LANG;
      rec.interimResults = true;
      // Keep listening across short pauses between words; stop after a quiet gap instead.
      rec.continuous = true;
      rec.maxAlternatives = 1;
      let finalText = '';
      let silenceTimer = 0;
      const SILENCE_MS = 1800; // stop this long after the last word
      const MAX_MS = 12000; // never listen longer than this
      const maxTimer = setTimeout(() => rec.stop(), MAX_MS);
      const armSilence = () => {
        clearTimeout(silenceTimer);
        silenceTimer = window.setTimeout(() => rec.stop(), SILENCE_MS);
      };
      rec.onstart = () => {
        this.listening = true;
        this.set({ status: 'listening', transcript: '', reason: 'Listening… say your prompt in English. Press the mic again to stop.' });
        silenceTimer = window.setTimeout(() => rec.stop(), 7000); // nothing said at all
      };
      rec.onresult = (/** @type {any} */ e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += ` ${r[0].transcript}`;
          else interim += r[0].transcript;
        }
        this.set({ transcript: (finalText + interim).replace(/\s+/g, ' ').trim() });
        armSilence();
      };
      let failed = false;
      rec.onerror = (/** @type {any} */ e) => {
        this.listening = false;
        failed = true;
        log('speech', `SpeechRecognition error: ${e.error}${e.message ? ` — ${e.message}` : ''}`);
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          this.set({ status: 'denied', reason: 'Microphone permission was blocked. Allow it from the icon next to the address bar, then reload.' });
          reject(new SpeechError('Microphone permission was blocked. You can still type prompts.'));
        } else if (e.error === 'aborted') {
          this.set({ status: 'ready', reason: '' });
          resolve('');
        } else {
          const msg = /** @type {Record<string, string>} */ (SPEECH_ERRORS)[e.error] ?? `Voice input stopped (${e.error}). Try again or type your prompt.`;
          this.set({ status: 'ready', reason: msg });
          reject(new SpeechError(msg));
        }
      };
      rec.onend = () => {
        clearTimeout(silenceTimer);
        clearTimeout(maxTimer);
        this.listening = false;
        const text = finalText.replace(/\s+/g, ' ').trim();
        if (this.store.state.ui.voice.status === 'listening') {
          this.set({
            status: 'ready',
            reason: text || failed ? '' : 'I didn’t catch any words. Check your microphone and try again.',
          });
        }
        resolve(text);
      };
      this.rec = rec;
      try {
        rec.start();
      } catch (err) {
        reject(new SpeechError('Voice input could not start.'));
      }
    });
  }
}
