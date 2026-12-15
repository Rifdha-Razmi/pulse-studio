// @ts-check
/** Session history timeline dialog (last 20 sessions: date, tracks, duration; open or delete). */
import { byId, openDialog } from './shell.js';
import { confirmAction } from './confirm.js';
import { announce, announceError } from '../util/announce.js';
import { storageEstimate, formatBytes } from '../storage/session-service.js';

const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** @param {number} ms */
function duration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'under a minute';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/**
 * @param {{
 *   sessions: import('../storage/session-service.js').SessionService,
 *   open: (rec: any) => Promise<void>,
 *   startNew: () => Promise<void>,
 *   onChange: () => void,
 * }} deps
 */
export function createSessionsUI({ sessions, open, startNew, onChange }) {
  const dlg = byId('sessions-dialog');
  const list = byId('sessions-list');
  const quota = byId('sessions-quota');

  byId('new-session-btn').addEventListener('click', async () => {
    await startNew();
    dlg.close();
    announce('Started a new session');
  });

  async function render() {
    const all = await sessions.list();
    list.replaceChildren();
    if (!all.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No sessions yet. Your work saves automatically as you mix.';
      list.append(li);
      return;
    }
    for (const s of all) {
      const current = s.id === sessions.id;
      const li = document.createElement('li');
      li.className = current ? 'current' : '';
      const time = document.createElement('time');
      time.dateTime = new Date(s.updatedAt).toISOString();
      time.textContent = fmt.format(new Date(s.updatedAt));
      const tracks = [s.decks?.A?.track?.name, s.decks?.B?.track?.name].filter(Boolean);
      const t = document.createElement('p');
      t.className = 'tl-tracks';
      t.textContent = tracks.length ? tracks.join('  +  ') : 'No tracks';
      const meta = document.createElement('p');
      meta.className = 'tl-meta';
      meta.textContent = `${duration(s.activeMs || 0)} · ${s.history?.count ?? 0} edits`;
      const body = document.createElement('div');
      body.className = 'tl-body';
      body.append(time, t, meta);

      const actions = document.createElement('div');
      actions.className = 'tl-actions';
      if (current) {
        const pill = document.createElement('span');
        pill.className = 'pill';
        pill.textContent = 'Current';
        actions.append(pill);
      } else {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'tb-btn';
        openBtn.textContent = 'Open';
        openBtn.setAttribute('aria-label', `Open session from ${time.textContent}`);
        openBtn.addEventListener('click', async () => {
          dlg.close();
          await open(s);
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'tb-btn danger';
        del.textContent = 'Delete';
        del.setAttribute('aria-label', `Delete session from ${time.textContent}`);
        del.addEventListener('click', async () => {
          const ok = await confirmAction({
            title: 'Delete this session?',
            message: `The session from ${time.textContent} will be removed from this device. Audio not used by other sessions is deleted too.`,
          });
          if (!ok) return;
          try {
            await sessions.remove(s.id);
            announce('Session deleted');
            onChange();
            await render();
            /** @type {HTMLElement | null} */ (list.querySelector('button') ?? byId('new-session-btn'))?.focus();
          } catch {
            announceError('Couldn’t delete that session.');
          }
        });
        actions.append(openBtn, del);
      }
      li.append(body, actions);
      list.append(li);
    }
  }

  return {
    /** @param {{ quotaWarning?: boolean }} [opts] */
    async show(opts = {}) {
      await render();
      quota.hidden = !opts.quotaWarning;
      if (opts.quotaWarning) {
        const e = await storageEstimate();
        quota.textContent = `Storage is full (${formatBytes(e.usage)} of ${formatBytes(e.quota)} used). Delete old sessions to free space.`;
      }
      openDialog(dlg, { transition: true });
    },
    render,
  };
}
