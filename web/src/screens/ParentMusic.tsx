import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { count } from '../common';
import { tierOf, type SongSummary } from '../../../shared/types';

const ACCEPT = '.mid,.midi,.musicxml,.xml,.mxl,.abc';

/** Grown-up tab: add MIDI, MusicXML or ABC files, fix a song's level or title, remove songs. */
export function MusicTab() {
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [added, setAdded] = useState<SongSummary[]>([]);
  const load = () => api.songs(0).then(setSongs);
  useEffect(() => { void load(); }, []);
  const mine = songs.filter((s) => s.source !== 'builtin');

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setMsg('');
    const ok: SongSummary[] = [];
    const bad: string[] = [];
    for (const f of Array.from(files)) {
      try { ok.push(await api.importSong(f)); } catch (e) { bad.push(`${f.name}: ${(e as Error).message}`); }
    }
    setAdded(ok);
    setMsg(bad.join('\n'));
    setBusy(false);
    await load();
  };

  const save = async (id: string, patch: { title?: string; level?: number }) => {
    try { await api.patchSong(id, patch); await load(); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div class="cards">
      <div class="card">
        <h2>Add music</h2>
        <p class="small muted">
          Use MIDI (.mid), MusicXML (.musicxml, .xml, .mxl) or ABC (.abc) files. The app works out a level and splits the hands.
          MusicXML gives the best sheet music: it knows the hands, the fingering and the words; MIDI only knows which keys go down. Sheet-music PDFs and photos are not supported;
          convert them to MusicXML first. Only add music you are allowed to use (for example public-domain pieces from IMSLP or MuseScore files whose licence permits it).
        </p>
        <input type="file" accept={ACCEPT} multiple disabled={busy} onChange={(e) => void upload((e.target as HTMLInputElement).files)} aria-label="Choose music files" />
        {busy ? <p>Reading…</p> : null}
        {msg ? <pre class="small warn" style={{ whiteSpace: 'pre-wrap' }}>{msg}</pre> : null}
        {added.map((s) => (
          <p class="small">
            ✅ <b>{s.title}</b>: {tierOf(s.level).name} (level {s.level}), {s.hands === 'RL' ? 'both hands' : s.hands === 'R' ? 'right hand' : 'left hand'}, {count(s.bars, 'bar')}.
            {s.warnings?.length ? <span class="warn"> {s.warnings.join(' ')}</span> : null}
          </p>
        ))}
      </div>
      <div class="card">
        <h2>Added songs ({mine.length})</h2>
        {mine.length === 0 ? <p class="small muted">Nothing added yet.</p> : null}
        {mine.map((s) => (
          <div class="row" style={{ flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
            <input value={s.title} style={{ width: '260px' }} aria-label="Title" onChange={(e) => void save(s.id, { title: (e.target as HTMLInputElement).value })} />
            <label>Level{' '}
              <select value={s.level} onChange={(e) => void save(s.id, { level: Number((e.target as HTMLSelectElement).value) })}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option value={n}>{n} {tierOf(n).name}{n === s.autoLevel ? ' (auto)' : ''}</option>)}
              </select>
            </label>
            <button class="link-btn" onClick={async () => { if (confirm(`Remove "${s.title}"?`)) { await api.deleteSong(s.id); await load(); } }}>🗑 Remove</button>
          </div>
        ))}
        <p class="small muted">Built-in songs cannot be edited. The level is an estimate from the notes: change it if a song feels easier or harder than it says.</p>
      </div>
    </div>
  );
}
