// @ts-check
// Draws a deck's scrolling waveform on an OffscreenCanvas, off the main thread.
import { WaveformRenderer } from '../render/waveform-renderer.js';

/** @type {WaveformRenderer | null} */
let r = null;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'INIT') {
    r = new WaveformRenderer(m.canvas);
    r.setColors(m.colors);
    r.setSize(m.width, m.height, m.dpr);
    return;
  }
  if (!r) return;
  switch (m.type) {
    case 'RESIZE':
      r.setSize(m.width, m.height, m.dpr);
      break;
    case 'PEAKS':
      r.setPeaks(m.peaks, m.bucketsPerSec, m.duration);
      break;
    case 'CLEAR':
      r.setPeaks(null, 150, 0);
      break;
    case 'TRANSPORT':
      r.setTransport(m.transport);
      break;
    case 'CUE':
      r.setCue(m.cueAt);
      break;
    case 'COLORS':
      r.setColors(m.colors);
      break;
    case 'PAUSE':
      r.stop();
      break;
  }
};
