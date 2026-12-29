import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api';
import { HandSign } from '../Hand';
import { Stars, count } from '../common';
import { TIERS, tierOf, type Help, type KeyColors, type PlayMode, type Profile, type SongSummary } from '../../../shared/types';
import type { BlackNotes } from '../../../shared/notes';
import { lessonIdFor, parseLessonId, type HandChoice } from '../../../shared/songs';
import { Listen } from './Listen';

type Play = (lessonId: string, mode: PlayMode, help: Help) => void;

const HAND_LABEL: Record<HandChoice, string> = { R: 'Right', L: 'Left', RL: 'Both' };
const HELP: { id: Help; icon: string; label: string; about: string }[] = [
  { id: 'full', icon: '🔆', label: 'Full help', about: 'Keys light up and the song waits for you.' },
  { id: 'some', icon: '🌤️', label: 'Hints', about: 'A key lights up only if you pause or make a mistake.' },
  { id: 'none', icon: '🌙', label: 'No help', about: 'Just the music in front of you. The song still waits.' },
];
/** With more songs than this there is a search box. */
const MANY_SONGS = 12;
/** With more parts than this the buttons only show a number. */
const MANY_PARTS = 6;

/** Tells what a song is about to a child who cannot read its title yet. */
export const Cover = ({ song }: { song: Pick<SongSummary, 'pic' | 'icon'> }) =>
  song.pic ? <img class="cover" src={`/pics/${song.pic}`} alt="" loading="lazy" /> : <span class="cover">{song.icon ?? '🎵'}</span>;

const bestStars = (s: SongSummary) => Math.max(s.stars.R, s.stars.L, s.stars.RL);

/** All songs from beginner to master. After a lesson (`from`) the page of its song is open straight away. */
export function Library({ profile, colors, black, from, onPlay, onBack }: { profile: Profile; colors: KeyColors; black: BlackNotes; from?: string; onPlay: Play; onBack: () => void }) {
  const played = from ? parseLessonId(from) : null;
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tier, setTier] = useState(-1);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<SongSummary | null>(null);
  useEffect(() => {
    void api.songs(profile.id).then((list) => {
      setSongs(list);
      setOpen(list.find((s) => s.id === played?.songId) ?? null);
    }).catch(() => setFailed(true));
  }, [profile.id]);
  const grouped = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const found = (songs ?? []).filter((s) => words.every((w) => `${s.title} ${s.composer ?? ''}`.toLowerCase().includes(w)));
    return TIERS.map((t, i) => ({ t, i, songs: found.filter((s) => tierOf(s.level) === t) }));
  }, [songs, search]);

  if (open) return <SongSheet key={open.id} song={open} played={open.id === played?.songId ? played.hand : undefined} profile={profile} colors={colors} black={black} onClose={() => setOpen(null)} onPlay={onPlay} />;
  return (
    <div class="screen">
      <div class="row">
        <button class="icon-btn" aria-label="Back" onClick={onBack}>←</button>
        <h2>📚 Music library</h2>
        <div class="grow" />
        {(songs?.length ?? 0) > MANY_SONGS && profile.readingMode !== 'pre' ? (
          <input class="search" placeholder="Search" aria-label="Search" value={search} onInput={(e) => { setSearch((e.target as HTMLInputElement).value); setTier(-1); }} />
        ) : null}
      </div>
      <div class="tiers" role="tablist">
        <button class={`chip ${tier === -1 ? 'on' : ''}`} onClick={() => setTier(-1)}>All</button>
        {grouped.map(({ t, i, songs: ss }) => (
          <button class={`chip ${tier === i ? 'on' : ''}`} disabled={ss.length === 0} onClick={() => setTier(i)}>{t.icon} {t.name} <b>{ss.length}</b></button>
        ))}
      </div>
      <div class="grow library">
        {failed ? <p class="muted">The library did not load. Go back and try again.</p> : songs === null ? <p class="muted">Loading…</p> : null}
        {songs?.length === 0 ? <p class="muted">No songs yet. A grown-up can add some in ⚙️.</p> : null}
        {songs?.length && grouped.every((g) => g.songs.length === 0) ? <p class="muted">No songs match.</p> : null}
        {grouped.filter(({ i }) => tier === -1 || tier === i).map(({ t, songs: ss }) =>
          ss.length === 0 ? null : (
            <section>
              <h3>{t.icon} {t.name} <span class="muted small">{t.from === t.to ? `level ${t.from}` : `levels ${t.from} to ${t.to}`}</span></h3>
              <div class="song-cards">
                {ss.map((s) => (
                  <button class="song-card" onClick={() => setOpen(s)}>
                    <Cover song={s} />
                    <span class="title">{s.title}</span>
                    <span class="small muted">{s.composer ?? ' '}</span>
                    <span class="row" style={{ gap: '8px' }}>
                      <span class="pill">Lv {s.level}</span>
                      <span class="pill">{s.hands === 'RL' ? '🙌' : '✋'}</span>
                      <Stars n={bestStars(s)} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ),
        )}
      </div>
    </div>
  );
}

function SongSheet({ song, played, profile, colors, black, onClose, onPlay }: { song: SongSummary; played?: HandChoice; profile: Profile; colors: KeyColors; black: BlackNotes; onClose: () => void; onPlay: Play }) {
  const readsWell = profile.readingMode !== 'pre';
  const both = song.hands === 'RL';
  // a song for one hand can be played by either
  const hands: HandChoice[] = both ? ['R', 'L', 'RL'] : [song.hands, song.hands === 'R' ? 'L' : 'R'];
  const locked = (h: HandChoice) => h === 'RL' && !(song.stars.R >= 1 && song.stars.L >= 1);
  // go on where the child left off: the first hand, and the first part of it, without a star
  const begun = (h: HandChoice) => song.stars[h] === 0 && song.partStars[h].some((n) => n > 0);
  const [hand, setHand] = useState<HandChoice>(
    (both ? hands.find((h) => song.stars[h] === 0 && !locked(h)) : played ?? hands.find(begun) ?? hands.find((h) => song.stars[h] > 0)) ?? song.hands,
  );
  const [picked, setPicked] = useState<number | null>(null);
  const [chosenHelp, setHelp] = useState<Help | null>(null);
  const [best, setBest] = useState<{ learn: number; beat: Record<string, number> } | null>(null);
  const [listening, setListening] = useState(false);
  const parts = song.parts[hand].length > 1 ? song.parts[hand] : [];
  const part = picked !== null && (picked === 0 || parts.includes(picked)) ? picked : parts.find((_, i) => song.partStars[hand][i] === 0) ?? 0;
  const id = lessonIdFor(song.id, hand, part);
  useEffect(() => { setBest(null); void api.best(id, profile.id).then(setBest).catch(() => setBest({ learn: 0, beat: {} })); }, [id, profile.id]);

  // two stars with every key lit: time to look at the notes instead of the lights
  const help = !readsWell ? 'full' : chosenHelp ?? ((best?.learn ?? 0) >= 2 ? 'some' : 'full');
  const canBeat = (best?.learn ?? 0) >= 1;
  const t = tierOf(song.level);
  if (listening) return <Listen lessonId={id} title={song.title} profile={profile} colors={colors} black={black} onBack={() => setListening(false)} />;
  return (
    <div class="screen">
      <div class="row"><button class="icon-btn" aria-label="Back" onClick={onClose}>←</button><h2>{song.title}</h2></div>
      <div class="sheet grow">
        <div class="about">
          <Cover song={song} />
          <div>
            <p class="muted">
              {song.composer ? `${song.composer} · ` : ''}{t.icon} {t.name}, level {song.level} · {count(song.bars, 'bar')}
              {song.level !== song.autoLevel ? ' (level set by a grown-up)' : ''}
            </p>
            {song.warnings?.length ? <p class="small warn">Heads up: {song.warnings.join(' ')}</p> : null}
            {song.source === 'builtin' ? <p class="credit muted">{song.license}</p> : null}
          </div>
        </div>

        <div class="opt">
          <h3>Which hand?</h3>
          <div class="choices">
            {hands.map((h) => (
              <button class={`choice ${hand === h ? 'on' : ''}`} disabled={locked(h)} onClick={() => setHand(h)}>
                {locked(h) ? '🔒' : <HandSign hands={h} />} {HAND_LABEL[h]} {locked(h) ? null : <Stars n={song.stars[h]} />}
              </button>
            ))}
          </div>
          {readsWell && both && locked('RL') ? <p class="small muted">Learn each hand on its own first (one star each). Then both hands together opens.</p> : null}
        </div>

        {parts.length > 0 ? (
          <div class="opt">
            <h3>Which part?</h3>
            <div class={parts.length > MANY_PARTS ? 'choices many' : 'choices'}>
              {parts.map((n, i) => (
                <button class={`choice ${part === n ? 'on' : ''}`} aria-label={`Part ${n}`} onClick={() => setPicked(n)}>
                  {parts.length > MANY_PARTS ? n : `Part ${n}`}{song.partStars[hand][i] > 0 ? ' ✓' : ''}
                </button>
              ))}
              <button class={`choice ${part === 0 ? 'on' : ''}`} onClick={() => setPicked(0)}>All</button>
            </div>
          </div>
        ) : null}

        {readsWell ? (
          <div class="opt">
            <h3>How much help?</h3>
            <div class="choices">
              {HELP.map((h) => (
                <button class={`choice ${help === h.id ? 'on' : ''}`} onClick={() => setHelp(h.id)}>{h.icon} {h.label}</button>
              ))}
            </div>
            <p class="small muted">{HELP.find((h) => h.id === help)!.about}</p>
          </div>
        ) : null}
      </div>
      <div class="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
        <button class="big-btn alt" onClick={() => setListening(true)}>👂 Listen</button>
        <button class="big-btn" onClick={() => onPlay(id, 'learn', help)}>▶ Learn it</button>
        <button class="big-btn alt" disabled={!canBeat} onClick={() => onPlay(id, 'beat', 'full')}>🥁 Play along</button>
      </div>
      {!canBeat && readsWell ? <p class="small muted center">Play along opens after one star in Learn it.</p> : null}
    </div>
  );
}
