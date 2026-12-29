import { useEffect, useState } from 'preact/hooks';
import { api, setParentToken, type ParentOverview } from '../api';
import { bus, rememberOwnPiano, useHubStatus } from '../bus';
import { AVATARS, PinPad, Stars, minutes } from '../common';
import { LADDERS } from '../../../shared/copycat';
import { deckFor } from '../../../shared/notes';
import { COPYCAT, FREE_PLAY, NOTE_GAME } from '../../../shared/plan';
import { DEFAULT_KEY_COLORS, NOTE_NAMES, type KeyColors, type Profile } from '../../../shared/types';
import { version } from '../../../package.json';
import { MusicTab } from './ParentMusic';

const GAMES: Record<string, string> = { [NOTE_GAME]: '🔎 Note game', [COPYCAT]: '🐱 Copycat' };

type Tab = 'progress' | 'children' | 'music' | 'piano';

export function Parent({ onBack, onChanged, colors, onColors }: { onBack: () => void; onChanged: () => void; colors: KeyColors; onColors: (c: KeyColors) => void }) {
  const [state, setState] = useState<'loading' | 'setup' | 'login' | 'in'>('loading');
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('progress');
  useEffect(() => { void api.parentStatus().then((s) => setState(s.configured ? 'login' : 'setup')); }, []);

  if (state === 'loading') return <div class="screen center grow">…</div>;
  if (state !== 'in')
    return (
      <div class="screen">
        <PinPad
          title={state === 'setup' ? 'Choose a 4-digit grown-up PIN' : 'Grown-up PIN'}
          error={error}
          onCancel={onBack}
          onSubmit={async (pin) => {
            try {
              const r = state === 'setup' ? await api.parentSetup(pin) : await api.parentLogin(pin);
              setParentToken(r.token);
              setError('');
              setState('in');
            } catch (e) { setError((e as Error).message); }
          }}
        />
      </div>
    );
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Back" onClick={() => { setParentToken(''); onBack(); }}>←</button>
        {(['progress', 'children', 'music', 'piano'] as Tab[]).map((t) => (
          <button class="link-btn" style={tab === t ? { background: 'var(--accent)' } : {}} onClick={() => setTab(t)}>
            {t === 'progress' ? '📊 Progress' : t === 'children' ? '👧 Children' : t === 'music' ? '🎶 Music' : '🎹 Piano'}
          </button>
        ))}
      </div>
      <div class="parent grow">
        {tab === 'progress' ? <Progress /> : tab === 'children' ? <Children onChanged={onChanged} /> : tab === 'music' ? <MusicTab /> : <PianoTab colors={colors} onColors={onColors} />}
        <p class="small muted">Piano Teacher {version} · free for families and schools, github.com/holgardk/piano-teacher</p>
      </div>
    </div>
  );
}

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function Progress() {
  const [o, setO] = useState<ParentOverview | null>(null);
  useEffect(() => { void api.overview().then(setO); }, []);
  if (!o) return <p>Loading…</p>;
  const title = (id: string) => o.lessons.find((l) => l.id === id)?.title ?? id;
  return (
    <div class="cards">
      {o.summaries.map((s, child) => {
        const max = Math.max(60, ...s.weekSeconds);
        const deck = deckFor(s.profile.readingMode);
        const known = deck.filter((c) => o.notes[child][c.id]?.known).length;
        const reads = s.profile.readingMode !== 'pre';
        const { tap, tune } = o.copycat[child];
        const recent = o.recent.filter((r) => r.profileId === s.profile.id).slice(0, 4);
        return (
          <div class="card">
            <h2>{s.profile.avatar} {s.profile.name}</h2>
            <div>Today: <b>{minutes(s.todaySeconds)}</b> of {s.profile.dailyGoalMin} min · 🔥 {s.streakDays} day streak · ⭐ {s.totalStars}</div>
            <div class="week" aria-label="Last 7 days">
              {s.weekSeconds.map((v) => <div title={`${minutes(v)} min`} style={{ height: `${(v / max) * 100}%` }} />)}
            </div>
            <div class="row small muted" style={{ justifyContent: 'space-between' }}>
              {s.weekSeconds.map((_, i) => <span>{DAYS[(new Date().getDay() - 6 + i + 7) % 7]}</span>)}
            </div>
            <div>🔎 Knows <b>{known}</b> of {deck.length} {reads ? 'written notes' : 'sounds and keys'}</div>
            {!reads && known === deck.length ? <div class="small muted">Written notes come next: choose the reading level "Early reader" in the Children tab.</div> : null}
            <div>🐱 Copies rhythms: step <b>{tap.done}</b> of {LADDERS.tap.length}, tunes: step <b>{tune.done}</b> of {LADDERS.tune.length}</div>
            <div class="small">
              {recent.length === 0 ? <span class="muted">No songs played yet.</span> : recent.map((r) => (
                <div>
                  {r.lessonId === FREE_PLAY ? '🎹 Free play' : GAMES[r.lessonId] ? `${GAMES[r.lessonId]} · ${Math.round(r.accuracy * 100)}% right at once` : <>{title(r.lessonId)} <Stars n={r.stars} /> · {Math.round(r.accuracy * 100)}% · {r.wrong} wrong</>} · {Math.max(1, Math.round(r.durationS / 60))} min
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {o.summaries.length === 0 ? <p class="muted">Add a child in the Children tab.</p> : null}
    </div>
  );
}

function Children({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState<Profile[]>([]);
  const [msg, setMsg] = useState('');
  const load = () => api.profiles().then(setList);
  useEffect(() => { void load(); }, []);
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setMsg(''); await load(); onChanged(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div class="cards">
      {list.map((p) => (
        <div class="card" key={p.id}>
          <div class="row">
            <select value={p.avatar} onChange={(e) => run(() => api.patchProfile(p.id, { avatar: (e.target as HTMLSelectElement).value }))}>
              {AVATARS.map((a) => <option>{a}</option>)}
            </select>
            <input value={p.name} onChange={(e) => run(() => api.patchProfile(p.id, { name: (e.target as HTMLInputElement).value }))} />
          </div>
          <label>Reading level{' '}
            <select value={p.readingMode} onChange={(e) => run(() => api.patchProfile(p.id, { readingMode: (e.target as HTMLSelectElement).value }))}>
              <option value="pre">Pre-reader: pictures + voice only</option>
              <option value="early">Early reader: short words</option>
              <option value="standard">Reader: full tips</option>
            </select>
          </label>
          <label>Notes in the songs{' '}
            <select value={p.noteColors} disabled={p.readingMode === 'pre'} onChange={(e) => run(() => api.patchProfile(p.id, { noteColors: (e.target as HTMLSelectElement).value }))}>
              <option value="fade">Fade from color to black</option>
              <option value="color">Always in color</option>
              <option value="black">Always black</option>
            </select>
            <div class="small muted">{p.readingMode === 'pre' ? 'Written notes start with the reading level "Early reader".' : 'Fade: a note turns black once it is known in the note game.'}</div>
          </label>
          <label>Daily goal (minutes){' '}
            <input type="number" min={5} max={60} value={p.dailyGoalMin} style={{ width: '90px' }} onChange={(e) => run(() => api.patchProfile(p.id, { dailyGoalMin: Number((e.target as HTMLInputElement).value) }))} />
          </label>
          <label><input type="checkbox" checked={p.voice} onChange={(e) => run(() => api.patchProfile(p.id, { voice: (e.target as HTMLInputElement).checked }))} /> Spoken prompts</label>
          <div class="row">
            <button class="link-btn" onClick={() => { const pin = prompt('New 4-digit PIN for this child (leave empty to remove)'); if (pin === null) return; void run(() => api.patchProfile(p.id, { pin: pin === '' ? null : pin })); }}>
              {p.hasPin ? '🔒 Change PIN' : '🔓 Add PIN'}
            </button>
            <button class="link-btn" onClick={() => confirm(`Delete ${p.name} and all progress?`) && run(() => api.deleteProfile(p.id))}>🗑 Delete</button>
          </div>
        </div>
      ))}
      <div class="card">
        <h2>Add a child</h2>
        <button class="big-btn alt" style={{ fontSize: '26px', minHeight: '64px' }} onClick={() => { const name = prompt('Name?'); if (name) void run(() => api.createProfile({ name, avatar: AVATARS[list.length % AVATARS.length] })); }}>＋ New profile</button>
        <div class="error">{msg}</div>
      </div>
    </div>
  );
}

function PianoTab({ colors, onColors }: { colors: KeyColors; onColors: (c: KeyColors) => void }) {
  const s = useHubStatus();
  const [last, setLast] = useState('');
  const [draft, setDraft] = useState<KeyColors>(colors);
  const [saved, setSaved] = useState('');
  useEffect(() => bus.subscribe((e) => { if (e.type === 'on' && e.vel > 0) setLast(`${NOTE_NAMES[e.pitch % 12]}${Math.floor(e.pitch / 12) - 1} · velocity ${e.vel} · from ${e.source}`); }), []);
  const white = [0, 2, 4, 5, 7, 9, 11];
  const own = {
    off: 'not used',
    waiting: '⏳ nothing plugged in yet, or the piano is off',
    on: `✅ ${s.midiName ?? 'connected'}`,
    denied: '❌ blocked: allow MIDI for this page in the browser, then reload',
    unsupported: '❌ not possible here',
  };
  return (
    <div class="cards">
      <div class="card">
        <h2>Piano connection</h2>
        <div>Server: {s.hub ? '✅ connected' : '❌ not connected'}</div>
        <div>Piano Node: {s.node ? `✅ ${s.nodeName ?? 'connected'}` : '❌ not connected'}</div>
        <div>Piano plugged into this device: {own[s.midi]}</div>
        {s.midi === 'off' ? <button class="link-btn" style={{ background: 'var(--accent)' }} onClick={rememberOwnPiano}>Use a piano plugged into this device</button> : null}
        {s.midi === 'unsupported' ? (
          <p class="small muted">
            {isSecureContext
              ? 'Use Chrome or Edge on a computer; iPads cannot hear a piano directly.'
              : `Chrome and Edge only allow this on a secure address: open chrome://flags/#unsafely-treat-insecure-origin-as-secure, add ${location.origin}, choose Enabled and restart the browser.`}
          </p>
        ) : null}
        <div>Play a key to test: <b>{last || 'waiting…'}</b></div>
        <p class="small muted">Computer keyboard also works for testing: A W S E D F T G Y H U J K.</p>
      </div>
      <div class="card">
        <h2>Sticker colors</h2>
        <p class="small muted">Match the stickers you put on the keys.</p>
        <div class="colors">
          {white.map((pc) => (
            <label>{NOTE_NAMES[pc]}
              <input type="color" value={draft[pc]} onInput={(e) => setDraft(draft.map((c, i) => (i === pc ? (e.target as HTMLInputElement).value : c)))} />
            </label>
          ))}
        </div>
        <div class="row">
          <button class="link-btn" onClick={async () => { try { await api.saveSettings(draft); onColors(draft); setSaved('Saved'); } catch (e) { setSaved((e as Error).message); } }}>Save</button>
          <button class="link-btn" onClick={() => setDraft(DEFAULT_KEY_COLORS)}>Reset</button>
          <span class="small muted">{saved}</span>
        </div>
      </div>
    </div>
  );
}
