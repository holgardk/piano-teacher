import { describe, expect, it } from 'vitest';
import tonejs from '@tonejs/midi';
import { zipSync, strToU8 } from 'fflate';
import { ImportError, importSong, slug, sniff } from '../server/import';
import { cleanTitle } from '../server/import/common';

const { Midi } = tonejs;
type Midi = InstanceType<typeof Midi>;
const midiBytes = (build: (m: Midi) => void, bpm = 90): Uint8Array => {
  const m = new Midi();
  m.header.setTempo(bpm);
  m.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4] });
  build(m);
  return m.toArray();
};
const ticks = (m: Midi, beats: number) => Math.round(beats * m.header.ppq);

describe('MIDI import', () => {
  it('reads a one-track melody into the right hand with tempo and time signature', () => {
    const bytes = midiBytes((m) => {
      m.name = 'Little Tune';
      const t = m.addTrack();
      [60, 62, 64].forEach((p, i) => t.addNote({ midi: p, ticks: ticks(m, i), durationTicks: ticks(m, 1) }));
    });
    const s = importSong(bytes, 'tune.mid');
    expect(s.title).toBe('Little Tune');
    expect(s.bpm).toBe(90);
    expect(s.timeSig).toEqual([3, 4]);
    expect(s.notes.map((n) => [n.pitch, n.at, n.beats, n.hand])).toEqual([[60, 0, 1, 'R'], [62, 1, 1, 'R'], [64, 2, 1, 'R']]);
    expect(s.level).toBe(1);
    expect(s.source).toBe('midi');
  });

  it('puts a high track in the right hand and a low track in the left', () => {
    const bytes = midiBytes((m) => {
      m.addTrack().addNote({ midi: 72, ticks: 0, durationTicks: ticks(m, 2) });
      m.addTrack().addNote({ midi: 48, ticks: 0, durationTicks: ticks(m, 2) });
    });
    const s = importSong(bytes, 'two.mid');
    expect(s.notes.find((n) => n.pitch === 72)!.hand).toBe('R');
    expect(s.notes.find((n) => n.pitch === 48)!.hand).toBe('L');
  });

  it('splits a single track at middle C when there is real bass material', () => {
    const bytes = midiBytes((m) => {
      const t = m.addTrack();
      for (let i = 0; i < 8; i++) t.addNote({ midi: i % 2 ? 72 : 43, ticks: ticks(m, i), durationTicks: ticks(m, 1) });
    });
    const s = importSong(bytes, 'one.mid');
    expect(new Set(s.notes.filter((n) => n.pitch < 60).map((n) => n.hand))).toEqual(new Set(['L']));
    expect(new Set(s.notes.filter((n) => n.pitch >= 60).map((n) => n.hand))).toEqual(new Set(['R']));
  });

  it('rounds sloppy timing to a grid and skips drums and out-of-range notes', () => {
    const bytes = midiBytes((m) => {
      const t = m.addTrack();
      t.addNote({ midi: 60, ticks: ticks(m, 0.02), durationTicks: ticks(m, 0.97) });
      t.addNote({ midi: 62, ticks: ticks(m, 1.03), durationTicks: ticks(m, 1.05) });
      t.addNote({ midi: 5, ticks: ticks(m, 2), durationTicks: ticks(m, 1) }); // below the piano
      const d = m.addTrack();
      d.channel = 9;
      d.addNote({ midi: 36, ticks: 0, durationTicks: 100 });
    });
    const s = importSong(bytes, 'sloppy.mid');
    expect(s.notes.map((n) => [n.pitch, n.at, n.beats])).toEqual([[60, 0, 1], [62, 1, 1]]);
    expect(s.warnings?.join(' ')).toMatch(/outside the piano/);
  });

  it('refuses a MIDI file with no notes', () => {
    expect(() => importSong(midiBytes((m) => m.addTrack()), 'empty.mid')).toThrow(ImportError);
  });
});

const xmlScore = (body: string, extra = '') => `<?xml version="1.0"?>
<score-partwise version="3.1">
  <work><work-title>Demo Piece</work-title></work>
  <identification><creator type="composer">A. Composer</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${body}</part>${extra}
</score-partwise>`;

const TWO_STAFF = xmlScore(`
  <measure number="1">
    <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>
    <direction><sound tempo="80"/></direction>
    <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><staff>1</staff>
      <notations><technical><fingering>3</fingering></technical></notations></note>
    <note><pitch><step>E</step><octave>5</octave></pitch><chord/><duration>2</duration><staff>1</staff></note>
    <note><rest/><duration>2</duration><staff>1</staff></note>
    <note><pitch><step>D</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><staff>1</staff></note>
    <backup><duration>8</duration></backup>
    <note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration><staff>2</staff></note>
  </measure>
  <measure number="2">
    <note><grace/><pitch><step>B</step><octave>4</octave></pitch><staff>1</staff></note>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><staff>1</staff><tie type="start"/></note>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><staff>1</staff><tie type="stop"/></note>
    <barline><repeat direction="backward"/></barline>
  </measure>`);

describe('MusicXML import', () => {
  const s = importSong(strToU8(TWO_STAFF), 'demo.musicxml');

  it('reads title, composer, tempo, and time signature', () => {
    expect(s.title).toBe('Demo Piece');
    expect(s.composer).toBe('A. Composer');
    expect(s.bpm).toBe(80);
    expect(s.timeSig).toEqual([4, 4]);
    expect(s.source).toBe('musicxml');
  });

  it('puts staff 1 in the right hand and staff 2 in the left, with chords, rests and backup', () => {
    const at = (p: number) => s.notes.filter((n) => n.pitch === p);
    expect(at(72)[0]).toMatchObject({ at: 0, beats: 1, hand: 'R' });
    expect(at(76)[0]).toMatchObject({ at: 0, beats: 1, hand: 'R' }); // chord
    expect(at(75)[0]).toMatchObject({ at: 2, beats: 2, hand: 'R' }); // after a one-beat rest, D sharp
    expect(at(48)[0]).toMatchObject({ at: 0, beats: 4, hand: 'L' });
  });

  it('keeps the fingering written in the file', () => {
    expect(s.notes.find((n) => n.pitch === 72)!.finger).toBe(3);
    expect(s.notes.find((n) => n.pitch === 76)!.finger).toBeUndefined();
  });

  it('joins tied notes, plays repeats, skips grace notes and says so', () => {
    expect(s.notes.filter((n) => n.pitch === 67)).toMatchObject([{ at: 4, beats: 4 }, { at: 12, beats: 4 }]);
    expect(s.notes.some((n) => n.pitch === 71)).toBe(false);
    expect(s.warnings).toEqual(['1 grace notes were skipped.']);
  });

  it('assumes a tempo when the file has none and says so', () => {
    const noTempo = xmlScore('<measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note></measure>');
    const r = importSong(strToU8(noTempo), 'x.xml');
    expect(r.bpm).toBe(100);
    expect(r.warnings!.join(' ')).toMatch(/no tempo/);
  });

  it('reads a compressed .mxl through its container file', () => {
    const mxl = zipSync({
      'META-INF/container.xml': strToU8('<?xml version="1.0"?><container><rootfiles><rootfile full-path="score/main.xml"/></rootfiles></container>'),
      'score/main.xml': strToU8(TWO_STAFF),
    });
    const r = importSong(mxl, 'demo.mxl');
    expect(r.title).toBe('Demo Piece');
    expect(r.notes.length).toBe(s.notes.length);
  });

  it('puts two single-staff parts into two hands by pitch', () => {
    const two = `<?xml version="1.0"?><score-partwise><part-list/>
      <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration></note></measure></part>
      <part id="P2"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration></note></measure></part>
    </score-partwise>`;
    const r = importSong(strToU8(two), 'two.xml');
    expect(r.notes.find((n) => n.pitch === 72)!.hand).toBe('R');
    expect(r.notes.find((n) => n.pitch === 48)!.hand).toBe('L');
  });

  it('rejects time-wise scores and non-score XML with a clear message', () => {
    expect(() => importSong(strToU8('<?xml version="1.0"?><score-timewise></score-timewise>'), 'a.xml')).toThrow(/Time-wise/);
    expect(() => importSong(strToU8('<?xml version="1.0"?><html></html>'), 'a.xml')).toThrow(/not a MusicXML/);
  });
});

describe('file sniffing and limits', () => {
  it('recognises MIDI by its header and rejects other files', () => {
    expect(sniff(midiBytes((m) => m.addTrack()))).toBe('midi');
    expect(() => importSong(strToU8('hello world'), 'a.txt')).toThrow(/Unknown file type/);
    expect(() => importSong(new Uint8Array(9 * 1024 * 1024), 'big.mid')).toThrow(/too big/);
  });

  it('tidies titles', () => {
    expect(cleanTitle('BAA, BAA,\nBLACK SHEEP.')).toBe('Baa, Baa, Black Sheep');
    expect(cleanTitle("THE HOUSE OF THE RISING SUN")).toBe('The House of the Rising Sun');
    expect(cleanTitle("I'LL TELL ME MA")).toBe("I'll Tell Me Ma");
    expect(cleanTitle('MENUET II, BWV ANH. 114')).toBe('Menuet II, BWV Anh. 114');
    expect(cleanTitle('Skye Boat Song, The')).toBe('The Skye Boat Song');
    expect(cleanTitle('Sonata in C, K. 545')).toBe('Sonata in C, K. 545');
    expect(cleanTitle('Wait...')).toBe('Wait...');
  });

  it('makes safe file-name slugs', () => {
    expect(slug('Für Elise (A section)')).toBe('fur-elise-a-section');
    expect(slug('../../etc/passwd')).toBe('etc-passwd');
    expect(slug('!!!')).toBe('song');
  });
});

describe('MIDI details', () => {
  /** @tonejs/midi writes the key signature wrongly, so it is put right here: sharps (+) or flats (-). */
  const withKey = (bytes: Uint8Array, key: number): Uint8Array => {
    const i = bytes.findIndex((b, j) => b === 0xff && bytes[j + 1] === 0x59 && bytes[j + 2] === 2);
    bytes.set([key & 0xff, 0], i + 3);
    return bytes;
  };
  const melody = (pitches: number[], signature = false) =>
    midiBytes((m) => {
      if (signature) m.header.keySignatures.push({ ticks: 0, key: 'C', scale: 'major' });
      const t = m.addTrack();
      pitches.forEach((midi, i) => t.addNote({ midi, ticks: ticks(m, i), durationTicks: ticks(m, 1) }));
    });
  const flats = (bytes: Uint8Array) => importSong(bytes, 'x.mid').notes.filter((n) => n.alter === -1).map((n) => n.pitch);

  it('reads a pickup written as a short first bar', () => {
    const s = importSong(midiBytes((m) => {
      m.header.timeSignatures.splice(0, 1, { ticks: 0, timeSignature: [1, 4] }, { ticks: ticks(m, 1), timeSignature: [3, 4] });
      const t = m.addTrack();
      [67, 72].forEach((midi, i) => t.addNote({ midi, ticks: ticks(m, i), durationTicks: ticks(m, 1) }));
    }), 'pickup.mid');
    expect(s.timeSig).toEqual([3, 4]);
    expect(s.notes.map((n) => n.at)).toEqual([2, 3]);
  });

  it('writes flats when the key has them, and works out the key when the file does not say', () => {
    expect(flats(withKey(melody([70, 63, 66], true), -2))).toEqual([70, 63]); // F sharp stays a sharp
    expect(flats(melody([70, 72, 74, 75, 77, 79, 81, 82]))).toEqual([70, 75, 82]);
    expect(flats(melody([62, 64, 65, 67, 69, 70, 73, 74]))).toEqual([70]); // D minor: C sharp stays a sharp
    expect(flats(melody([76, 75, 76, 75, 76, 71, 74, 72, 69]))).toEqual([]); // Für Elise: D sharp
  });

  it('lets a note last until the next one when it is let go a little early, but keeps staccato and rests', () => {
    const s = importSong(midiBytes((m) => {
      const t = m.addTrack();
      for (const [midi, at, len] of [[60, 0, 0.8], [62, 1, 0.4], [64, 1.5, 0.45], [65, 2, 0.3], [67, 3, 1], [60, 5, 0.8]]) t.addNote({ midi, ticks: ticks(m, at), durationTicks: ticks(m, len) });
    }), 'legato.mid');
    expect(s.notes.map((n) => n.beats)).toEqual([1, 0.5, 0.5, 0.25, 1, 0.75]);
  });

  it('keeps only the piano when other instruments play along', () => {
    const s = importSong(midiBytes((m) => {
      const [left, right, violin] = [m.addTrack(), m.addTrack(), m.addTrack()];
      left.addNote({ midi: 48, ticks: 0, durationTicks: ticks(m, 1) });
      right.addNote({ midi: 60, ticks: 0, durationTicks: ticks(m, 1) });
      violin.channel = 1;
      violin.instrument.number = 40;
      violin.addNote({ midi: 84, ticks: 0, durationTicks: ticks(m, 1) });
    }), 'trio.mid');
    expect(s.notes.map((n) => n.pitch)).toEqual([48, 60]);
    expect(s.warnings!.join(' ')).toMatch(/Only the piano.*violin/i);
  });

  it('puts two crossing hands on the right tracks', () => {
    const s = importSong(midiBytes((m) => {
      const [left, right] = [m.addTrack(), m.addTrack()];
      [48, 72, 48].forEach((midi, i) => left.addNote({ midi, ticks: ticks(m, i), durationTicks: ticks(m, 1) }));
      [64, 65, 67].forEach((midi, i) => right.addNote({ midi, ticks: ticks(m, i), durationTicks: ticks(m, 1) }));
    }), 'cross.mid');
    expect(s.notes.filter((n) => n.hand === 'L').map((n) => n.pitch)).toEqual([48, 72, 48]); // the left hand reaches over once
  });
});

describe('MusicXML details', () => {
  const note = (step: string, { before = '', after = '', alter = '' } = {}) => `<note>${before}<pitch><step>${step}</step>${alter}<octave>4</octave></pitch><duration>1</duration>${after}</note>`;
  const measure = (body: string) => `<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${body}</measure>`;
  const read = (body: string, extra = '') => importSong(strToU8(xmlScore(body, extra)), 'x.xml');

  it('starts a pickup late in its bar, so that the bar lines are in the right place', () => {
    expect(read(`${measure(note('G'))}<measure number="2">${note('C').repeat(4)}</measure>`).notes.map((n) => n.at)).toEqual([3, 4, 5, 6, 7]);
  });

  it('remembers flats, and sharps that are not on a black key', () => {
    const s = read(measure(note('B', { alter: '<alter>-1</alter>' }) + note('F', { alter: '<alter>1</alter>' }) + note('E', { alter: '<alter>1</alter>' }) + note('C')));
    expect(s.notes.map((n) => [n.pitch, n.alter])).toEqual([[70, -1], [66, undefined], [65, 1], [60, undefined]]);
  });

  it('keeps the words of the first verse and leaves out cue notes', () => {
    const s = read(measure([
      note('C', { after: '<lyric number="1"><syllabic>begin</syllabic><text>Twin</text></lyric><lyric number="2"><text>When</text></lyric>' }),
      note('D', { before: '<cue/>' }),
      note('E', { after: '<lyric number="1"><syllabic>end</syllabic><text>kle</text></lyric>' }),
      note('F'),
    ].join('')));
    expect(s.notes.map((n) => [n.at, n.word])).toEqual([[0, 'Twin-'], [2, 'kle'], [3, undefined]]);
  });

  it('takes the word and the finger number of either voice when two voices share a note', () => {
    const s = read(measure([
      note('C', { after: '<voice>1</voice><notations><technical><fingering>1</fingering></technical></notations><lyric><syllabic>end</syllabic><text>ty</text></lyric>' }),
      '<backup><duration>1</duration></backup>',
      note('C', { after: '<voice>2</voice>' }).replace('<duration>1<', '<duration>4<'),
    ].join('')));
    expect(s.notes).toMatchObject([{ pitch: 60, beats: 4, word: 'ty', finger: 1 }]);
  });

  it('gives the word of a chord to the note that is new in it', () => {
    const lyric = '<lyric><syllabic>single</syllabic><text>a</text></lyric>';
    const s = read(measure(note('G', { after: '<tie type="start"/>' }) + note('G', { after: `<tie type="stop"/>${lyric}` }) + note('B', { before: '<chord/>' }) + note('D')));
    expect(s.notes.map((n) => [n.pitch, n.beats, n.word])).toEqual([[67, 2, undefined], [71, 1, 'a'], [62, 1, undefined]]);
  });

  it('leaves out the number of the verse and sings the next verse on a repeat', () => {
    const first = '<lyric number="1"><syllabic>single</syllabic><text>1. {</text><elision/><syllabic>begin</syllabic><text>Twin</text></lyric><lyric number="2"><syllabic>single</syllabic><text>2 When</text></lyric>';
    const s = read(measure(note('C', { after: first }) + note('D', { after: '<lyric number="1"><syllabic>end</syllabic><text>kle</text></lyric>' }) + '<barline><repeat direction="backward"/></barline>'));
    expect(s.notes.map((n) => n.word)).toEqual(['Twin-', 'kle', 'When', undefined]);
  });

  it('goes back to the sign and stops at "Fine"', () => {
    const above = (body: string) => `<direction>${body}</direction>`;
    const words = (text: string) => `<direction-type><words>${text}</words></direction-type>`;
    const s = read([
      measure(note('C').repeat(4)),
      measure(above('<direction-type><segno/></direction-type><sound segno="1"/>') + note('D').repeat(4)),
      measure(above(words('Fine')) + note('E').repeat(4)),
      measure(note('F').repeat(4) + above(`${words('D.S.')}<sound dacapo="yes"/>`)),
    ].join(''));
    expect(s.notes.filter((n) => n.at % 4 === 0).map((n) => n.pitch)).toEqual([60, 62, 64, 65, 62, 64]);
    const on = read([
      measure(note('C').repeat(4) + above(`${words('go to the sign: D.S.')}<sound tocoda="3"/>`)),
      measure(note('D').repeat(4) + '<barline><repeat direction="backward"/></barline>'),
      measure(above('<sound segno="3"/>') + note('E').repeat(4)),
    ].join(''));
    expect(on.notes.filter((n) => n.at % 4 === 0).map((n) => n.pitch)).toEqual([60, 62, 60, 64]);
  });

  it('plays first and second endings', () => {
    const left = (body: string) => `<barline location="left">${body}</barline>`;
    const right = (body: string) => `<barline location="right">${body}</barline>`;
    const s = read([
      measure(note('C').repeat(4)),
      measure(left('<ending number="1" type="start"/>') + note('D').repeat(4)),
      measure(note('E').repeat(4) + right('<ending number="1" type="stop"/><repeat direction="backward"/>')),
      measure(left('<ending number="2" type="start"/>') + note('F').repeat(4) + right('<ending number="2" type="discontinue"/>')),
      measure(note('G').repeat(4)),
    ].join(''));
    expect(s.notes.filter((n) => n.at % 4 === 0).map((n) => n.pitch)).toEqual([60, 62, 64, 60, 65, 67]);
  });

  it('takes only the piano when a singer has a part too', () => {
    const s = read(measure(note('C').repeat(4)), `<part id="P2"><measure number="1"><attributes><divisions>1</divisions><staves>2</staves></attributes>${note('E', { after: '<staff>1</staff>' }).repeat(4)}</measure></part>`);
    expect(s.notes.map((n) => n.pitch)).toEqual([64, 64, 64, 64]);
    expect(s.warnings!.join(' ')).toMatch(/Only the piano part/);
  });

  it('reads older text encodings', () => {
    const latin = TWO_STAFF.replace(/<\?xml[^>]*\?>/, '<?xml version="1.0" encoding="ISO-8859-1"?>').replace('Demo Piece', 'Für Elise');
    expect(importSong(Uint8Array.from(latin, (c) => c.charCodeAt(0)), 'x.xml').title).toBe('Für Elise');
    const utf16 = new Uint8Array(2 + TWO_STAFF.length * 2);
    utf16.set([0xff, 0xfe]);
    [...TWO_STAFF].forEach((c, i) => { utf16[2 + i * 2] = c.charCodeAt(0); });
    expect(importSong(utf16, 'x.xml').title).toBe('Demo Piece');
  });
});
