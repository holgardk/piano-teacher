// The pieces of the library that come from a file in this folder (the tunes in tunes.abc carry their own details).
// `npx tsx tools/make-songs.ts` turns all of them into content/songs.
// Never change an id: the children's stars are stored under it.

export interface Piece {
  id: string;
  /** path in this folder */
  file: string;
  title: string;
  composer: string;
  /** tells the piece to a child who cannot read yet */
  icon: string;
  /** other words for the ones in the file: the same number of syllables, a hyphen where the word goes on */
  words?: Record<string, string>;
  /** 1 easy to 9 very difficult, as the publisher Henle grades it, or our own guess where they do not have it; without it the level is estimated */
  grade?: number;
  /** quarter notes per minute, where the file does not say it or means something else */
  bpm?: number;
  /** which of the pieces in the file, from 0 */
  pick?: number;
  /** da capo: the beginning is played again after the end, for this many beats */
  again?: number;
  /** where it comes from and why we may use it */
  license: string;
}

const book = (folder: string, credit: string) => (name: string, icon: string, title: string, words?: Piece['words']): Piece => ({
  id: `${folder}-${name}`,
  file: `${folder}/${name}.mxl`,
  title,
  composer: 'Traditional, arr. Moffat',
  icon,
  words,
  license: `${credit}${words ? ' A few words were changed.' : ''}`,
});

// Two song books for children, set by Alfred Moffat (1866 to 1950). Their pictures are not here: they are under copyright until 2037 where it lasts
// for 70 years after the artist's death. Left out: songs about hitting, shooting or losing children, and three whose tune is not the one sung today.
const nursery = book('nursery', 'Public domain. From "Our Old Nursery Rhymes" (1911), set by Alfred Moffat, transcribed by Linda Cantoni. https://archive.org/details/ouroldnurseryrhy00moff');
const longago = book('longago', 'Public domain. From "Little Songs of Long Ago" (1912), set by Alfred Moffat, digitized by Jason Isbell, June Troyer and others. https://archive.org/details/littlesongsoflon00moff');

// Classical pieces from the Mutopia Project, where volunteers typeset editions that are in the public domain.
// `number` is the piece's number there, `by` the typesetter, with the licence unless it is in the public domain.
const mutopia = (prefix: string, composer: string) => (name: string | number, number: number, grade: number, icon: string, title: string, by: string, more: Partial<Piece> = {}): Piece => {
  const [, who, cc, version] = /^(.*?)(?:, CC (BY(?:-SA)?) ([\d.]+))?$/.exec(by)!;
  const terms = cc ? `CC ${cc} ${version} (https://creativecommons.org/licenses/${cc.toLowerCase()}/${version}/)` : 'public domain';
  return {
    id: `${prefix}-${name}`,
    file: `classical/${prefix}-${name}.ly`,
    title,
    composer,
    icon,
    grade,
    license: `Typeset by ${who} for the Mutopia Project, ${terms}. https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${number}`,
    ...more,
  };
};
const bach = mutopia('bach', 'Johann Sebastian Bach');
const notebook = mutopia('bach', 'From the notebook of Anna Magdalena Bach');
const petzold = mutopia('bach', 'Christian Petzold (once thought to be by Bach)');
const beethoven = mutopia('beethoven', 'Ludwig van Beethoven');
const brahms = mutopia('brahms', 'Johannes Brahms');
const burgmuller = mutopia('burgmuller-100', 'Friedrich Burgmüller');
const chopin = mutopia('chopin', 'Frédéric Chopin');
const clementi = mutopia('clementi', 'Muzio Clementi');
const debussy = mutopia('debussy', 'Claude Debussy');
const grieg = mutopia('grieg', 'Edvard Grieg');
const handel = mutopia('handel', 'George Frideric Handel');
const joplin = mutopia('joplin', 'Scott Joplin');
const liszt = mutopia('liszt', 'Franz Liszt');
const mozart = mutopia('mozart', 'Wolfgang Amadeus Mozart');
const rachmaninoff = mutopia('rachmaninoff', 'Sergei Rachmaninoff');
const satie = mutopia('satie', 'Erik Satie');
const scarlatti = mutopia('scarlatti', 'Domenico Scarlatti');
const schubert = mutopia('schubert', 'Franz Schubert');
const schumann = mutopia('schumann', 'Robert Schumann');
const tchaikovsky = mutopia('tchaikovsky', 'Pyotr Ilyich Tchaikovsky');

export const pieces: Piece[] = [
  nursery('baabaa', '🐑', 'Baa, Baa, Black Sheep (two hands)'),
  nursery('bopeep', '🐑', 'Little Bo-Peep'),
  nursery('dickory', '🐭', 'Dickory, Dickory, Dock (two hands)'),
  nursery('dingdong', '🔔', 'Ding, Dong, Bell', { "Pus- sy's in": "Kit- ty's in" }),
  nursery('georgyporgy', '🥧', 'Georgy Porgy'),
  nursery('girlsandboys', '🌕', 'Girls and Boys Come Out to Play'),
  nursery('humpty', '🥚', 'Humpty Dumpty'),
  nursery('hushaby', '👶', 'Hush-a-by Baby'),
  nursery('jackandjill', '🪣', 'Jack and Jill'),
  nursery('jackhorner', '🥧', 'Little Jack Horner'),
  nursery('kittens', '🐱', 'The Three Little Kittens', { 'mam- my dear!': 'moth- er dear!' }),
  nursery('littleboyblue', '📯', 'Little Boy Blue'),
  nursery('littleboys', '🐸', 'What Are Little Boys Made Of?'),
  nursery('littleman', '💍', 'There Was a Little Man'),
  nursery('littlepussy', '🐈', 'I Love Little Kitty', { 'puss- y,': 'kit- ty,' }),
  nursery('lucylocket', '👛', 'Lucy Locket'),
  nursery('marymary', '🌷', 'Mary, Mary, Quite Contrary'),
  nursery('missmuffet', '🕷️', 'Little Miss Muffet'),
  nursery('mulberry', '🌳', 'Here We Go Round the Mulberry Bush'),
  nursery('ohwhere', '🐶', 'Oh Where, Oh Where Is My Little Dog Gone?'),
  nursery('oranges', '🍊', 'Oranges and Lemons'),
  nursery('patacake', '🎂', 'Pat-a-Cake'),
  nursery('polly', '🫖', 'Polly Put the Kettle On'),
  nursery('pussycat', '🐈', 'Pussy Cat, Pussy Cat, Where Have You Been?'),
  nursery('rideacockhorse', '🐴', 'Ride a Cock-Horse to Banbury Cross'),
  nursery('sixpence', '🥧', 'Sing a Song of Sixpence'),
  nursery('threeblindmice', '🐁', 'Three Blind Mice'),
  nursery('yankeedoodle', '🪶', 'Yankee Doodle'),

  longago('dame-get-up', '🥧', 'Dame, Get Up and Bake Your Pies'),
  longago('young-lambs', '🐏', 'Young Lambs to Sell'),
  longago('over-the-hills', '⛰️', 'Over the Hills and Far Away'),
  longago('north-wind', '❄️', 'The North Wind Does Blow'),
  longago('old-king-cole', '🤴', 'Old King Cole'),
  longago('dance-to-your-daddy', '🐟', 'Dance to Your Daddy'),
  longago('three-ships', '⛵', 'I Saw Three Ships Come Sailing By'),
  longago('curly-locks', '🍓', 'Curly Locks'),
  longago('jumping-joan', '🤸', 'Little Jumping Joan'),
  longago('oh-dear', '🎀', 'Oh Dear, What Can the Matter Be?'),
  longago('my-window', '🐦', 'There Came to My Window'),
  longago('simple-simon', '🥧', 'Simple Simon'),
  longago('pretty-maid', '🥛', 'Where Are You Going To, My Pretty Maid?'),
  longago('lazy-sheep', '😴', 'Lazy Sheep, Pray Tell Me Why'),
  longago('three-mice', '🧵', 'Three Mice Went into a Hole to Spin', { 'Pus- sy,': 'Kit- ty,' }),
  longago('tailors', '🐌', 'Four-and-Twenty Tailors'),
  longago('see-saw', '⚖️', 'See-Saw, Marjorie Daw'),
  longago('crooked-man', '🏚️', 'There Was a Crooked Man'),
  longago('lavenders-blue', '💜', 'Lavender’s Blue'),
  longago('tom-tucker', '🍞', 'Little Tom Tucker'),
  longago('frog', '🐸', 'A Frog He Would A-Wooing Go'),
  longago('spider-and-fly', '🕸️', 'The Spider and the Fly'),
  longago('nut-tree', '🌰', 'I Had a Little Nut Tree'),
  longago('goosey-gander', '🦢', 'Goosey, Goosey, Gander'),
  longago('sleep-baby-sleep', '💤', 'Sleep, Baby, Sleep'),

  petzold('anh-114', 75, 1, '💃', 'Minuet in G', 'Allen Garvin', { bpm: 120 }),
  petzold('anh-115', 76, 1, '🎭', 'Minuet in G minor', 'Allen Garvin', { bpm: 120 }),
  notebook('anh-113', 74, 2, '🎩', 'Minuet in F', 'Allen Garvin'),
  notebook('anh-116', 77, 2, '👗', 'Second Minuet in G', 'Allen Garvin'),
  notebook('anh-126', 79, 1, '🪗', 'Musette in D', 'Allen Garvin'),
  bach('924', 978, 2, '🌤️', 'Little Prelude in C, BWV 924', 'JD Erickson, CC BY-SA 3.0', { bpm: 72 }),
  bach('926', 69, 3, '🌦️', 'Little Prelude in D minor, BWV 926', 'Allen Garvin', { bpm: 100 }),
  bach('939', 1593, 2, '🌻', 'Little Prelude in C, BWV 939', 'Hajo Dezelski, CC BY-SA 3.0', { bpm: 96 }),
  bach('846-prelude', 5, 2, '🌅', 'Prelude in C, from The Well-Tempered Clavier', 'Tobias Erbsland'),
  bach('847-prelude', 550, 5, '🌊', 'Prelude in C minor, from The Well-Tempered Clavier', 'Davide Castellone'),
  bach('invention-1', 40, 3, '🪞', 'Invention No. 1 in C', 'Jeff Covey, CC BY-SA 3.0', { bpm: 72 }),
  bach('invention-4', 67, 3, '🎢', 'Invention No. 4 in D minor', 'Allen Garvin', { bpm: 96 }),
  bach('invention-8', 61, 4, '🐇', 'Invention No. 8 in F', 'Allen Garvin', { bpm: 112 }),
  bach('invention-13', 59, 4, '🧩', 'Invention No. 13 in A minor', 'Allen Garvin', { bpm: 76 }),
  bach('invention-14', 72, 4, '🐿️', 'Invention No. 14 in B flat', 'Allen Garvin', { bpm: 60 }),
  handel('585', 98, 3, '🎺', 'Sonatina in B flat', 'David Maddock'),
  scarlatti('k-11', 141, 4, '🕯️', 'Sonata in C minor, K. 11', 'Bas Wassink', { bpm: 80 }),

  mozart('k-2', 1770, 1, '👦', 'Minuet in F (he was six when he wrote it)', 'Nicolas Morant', { bpm: 112 }),
  mozart('k-331-theme', 614, 4, '🌸', 'Theme from the Sonata in A, K. 331', 'Stelios Samelis'),
  mozart('k-545-1', 998, 4, '⛲', 'Sonata in C, K. 545: 1. Allegro', 'Alejandro Sierra, CC BY-SA 3.0'),
  mozart('k-545-2', 1007, 4, '🌿', 'Sonata in C, K. 545: 2. Andante', 'Alejandro Sierra, CC BY-SA 3.0', { bpm: 63 }),
  mozart('k-545-3', 1027, 4, '🐦', 'Sonata in C, K. 545: 3. Rondo', 'Alejandro Sierra, CC BY-SA 3.0', { bpm: 104 }),
  clementi('36-1-1', 804, 3, '🏃', 'Sonatina in C, Op. 36 No. 1: 1. Allegro', 'Brian D. Rude', { file: 'classical/clementi-36-1.ly' }),
  clementi('36-1-2', 804, 3, '🚶', 'Sonatina in C, Op. 36 No. 1: 2. Andante', 'Brian D. Rude', { file: 'classical/clementi-36-1.ly', pick: 1 }),
  clementi('36-1-3', 804, 3, '🤸', 'Sonatina in C, Op. 36 No. 1: 3. Vivace', 'Brian D. Rude', { file: 'classical/clementi-36-1.ly', pick: 2, bpm: 112 }),

  beethoven('fur-elise', 931, 3, '💌', 'Für Elise', 'Stelios Samelis'),
  beethoven('49-1-1', 912, 3, '🍂', 'Sonata in G minor, Op. 49 No. 1: 1. Andante', 'Stelios Samelis', { bpm: 63 }),
  beethoven('49-1-2', 913, 3, '🎠', 'Sonata in G minor, Op. 49 No. 1: 2. Rondo', 'Stelios Samelis'),
  beethoven('49-2-1', 776, 3, '🌞', 'Sonata in G, Op. 49 No. 2: 1. Allegro', 'Stelios Samelis'),
  beethoven('49-2-2', 777, 3, '🪩', 'Sonata in G, Op. 49 No. 2: 2. Menuetto', 'Stelios Samelis'),
  beethoven('woo-82', 904, 4, '🕺', 'Minuet in E flat', 'Stelios Samelis', { again: 102 }),
  beethoven('moonlight-1', 276, 5, '🌕', 'Moonlight Sonata: 1. Adagio sostenuto', 'Stewart Holmes, CC BY-SA 2.5', { bpm: 52 }),
  beethoven('moonlight-2', 276, 4, '🌼', 'Moonlight Sonata: 2. Allegretto', 'Stewart Holmes, CC BY-SA 2.5', { bpm: 168, again: 108 }),
  beethoven('moonlight-3', 276, 7, '⛈️', 'Moonlight Sonata: 3. Presto agitato', 'Stewart Holmes, CC BY-SA 2.5', { bpm: 160 }),
  beethoven('pathetique-2', 295, 5, '🌹', 'Pathétique Sonata: 2. Adagio cantabile', 'Chris Sawer'),
  beethoven('pathetique-3', 296, 7, '🎡', 'Pathétique Sonata: 3. Rondo', 'Chris Sawer'),
  beethoven('2-1-4', 1277, 6, '⚡', 'Sonata in F minor, Op. 2 No. 1: 4. Prestissimo', 'Stelios Samelis'),
  beethoven('111-1', 1022, 9, '🌋', 'Sonata in C minor, Op. 111: 1. Maestoso, Allegro con brio', 'Stelios Samelis', { file: 'classical/beethoven-111-1/lvb_sonate_111_1.ly', bpm: 112 }),

  burgmuller(1, 202, 2, '🕊️', 'Candor', 'Bas Wassink'),
  burgmuller(2, 203, 2, '🌀', 'Arabesque', 'Bas Wassink'),
  burgmuller(3, 218, 2, '🐑', 'Pastorale', 'Bas Wassink'),
  burgmuller(4, 219, 2, '🎉', 'The Little Party', 'Bas Wassink'),
  burgmuller(5, 214, 2, '👼', 'Innocence', 'Bas Wassink'),
  burgmuller(6, 215, 2, '🪜', 'Progress', 'Bas Wassink', { again: 32 }),
  burgmuller(7, 216, 2, '🏞️', 'The Clear Stream', 'Bas Wassink', { again: 32 }),
  burgmuller(8, 217, 2, '🦋', 'Gracefulness', 'Bas Wassink', { again: 24 }),
  burgmuller(9, 220, 3, '🦊', 'The Chase', 'Bas Wassink'),
  burgmuller(10, 221, 2, '🌷', 'Tender Flower', 'Bas Wassink'),
  burgmuller(11, 222, 3, '🐤', 'The Wagtail', 'Bas Wassink'),
  burgmuller(12, 223, 3, '👋', 'Farewell', 'Bas Wassink'),
  burgmuller(13, 224, 3, '🤗', 'Consolation', 'Bas Wassink'),
  burgmuller(15, 227, 3, '👻', 'Ballade', 'Bas Wassink'),
  burgmuller(16, 228, 3, '😢', 'Sweet Sorrow', 'Bas Wassink'),
  burgmuller(17, 229, 3, '🦜', 'The Chatterbox', 'Bas Wassink'),
  burgmuller(18, 230, 3, '🌪️', 'Restlessness', 'Bas Wassink'),

  schumann('68-1', 647, 2, '🎵', 'Melody', 'Philippe Hézaine, CC BY-SA 2.5', { bpm: 84 }),
  schumann('68-2', 650, 2, '🥁', 'Soldiers’ March', 'Philippe Hézaine, CC BY-SA 2.5', { bpm: 116 }),
  schumann('68-3', 651, 2, '😙', 'Humming Song', 'Philippe Hézaine, CC BY-SA 3.0', { bpm: 96 }),
  schumann('68-4', 782, 2, '⛪', 'Chorale', 'Philippe Hézaine, CC BY-SA 2.5', { bpm: 92 }),
  schumann('68-5', 653, 2, '🧸', 'Little Piece', 'Philippe Hézaine, CC BY-SA 2.5', { bpm: 96 }),
  schumann('68-7', 691, 3, '📯', 'Hunting Song', 'Philippe Hézaine, CC BY-SA 3.0', { bpm: 144 }),
  schumann('68-8', 655, 3, '🏇', 'The Wild Horseman', 'Philippe Hézaine, CC BY-SA 2.5', { bpm: 156 }),
  schumann('68-10', 659, 3, '🌾', 'The Happy Farmer', 'Philippe Hézaine, CC BY-SA 2.5', { bpm: 112 }),
  schumann('15-1', 354, 4, '🗺️', 'Of Foreign Lands and Peoples', 'Ying-Chun Liu'),
  schumann('15-4', 366, 4, '🥺', 'Pleading Child', 'Ying-Chun Liu, CC BY 3.0'),
  schumann('15-5', 372, 4, '😊', 'Happy Enough', 'Ying-Chun Liu'),
  schumann('15-7', 504, 5, '💭', 'Träumerei (Dreaming)', 'Ying-Chun Liu', { bpm: 72 }),

  chopin('28-4', 468, 4, '🌧️', 'Prelude in E minor, Op. 28 No. 4', 'Magnus Lewis-Smith'),
  chopin('28-6', 469, 4, '🎻', 'Prelude in B minor, Op. 28 No. 6', 'Magnus Lewis-Smith', { file: 'classical/chopin-28-6/chopin_prelude_op28_no6.ly' }),
  chopin('28-7', 470, 4, '🩰', 'Prelude in A, Op. 28 No. 7', 'Magnus Lewis-Smith', { file: 'classical/chopin-28-7/chopin_prelude_op28_no7.ly', bpm: 88 }),
  chopin('28-15', 471, 5, '☔', 'Raindrop Prelude, Op. 28 No. 15', 'Magnus Lewis-Smith', { file: 'classical/chopin-28-15/chopin_prelude_op28_no15.ly' }),
  chopin('28-20', 472, 4, '🗿', 'Prelude in C minor, Op. 28 No. 20', 'Magnus Lewis-Smith'),
  chopin('69-2', 511, 4, '🍁', 'Waltz in B minor, Op. 69 No. 2', 'Roland Goretzki'),
  chopin('64-1', 483, 6, '⏱️', 'Minute Waltz, Op. 64 No. 1', 'Magnus Lewis-Smith', { file: 'classical/chopin-64-1/chopin_valse_op64_no1.ly' }),
  chopin('72-1', 509, 5, '🌌', 'Nocturne in E minor, Op. 72 No. 1', 'Benjamin D. Esham, CC BY-SA 4.0'),
  chopin('9-1', 582, 6, '🌉', 'Nocturne in B flat minor, Op. 9 No. 1', 'Benjamin D. Esham, CC BY-SA 2.5'),
  chopin('9-2', 1590, 6, '🌃', 'Nocturne in E flat, Op. 9 No. 2', 'Renato Biolcati Rinaldi, CC BY-SA 3.0'),
  chopin('27-2', 486, 6, '🌠', 'Nocturne in D flat, Op. 27 No. 2', 'Scott Horne and Keith OHara, CC BY-SA 3.0', { bpm: 52 }),
  chopin('66', 1693, 7, '💫', 'Fantaisie-Impromptu, Op. 66', 'Guy D. Lederfein'),
  chopin('25-1', 489, 6, '🎐', 'Étude in A flat, Op. 25 No. 1 (Aeolian Harp)', 'Roland Goretzki', { bpm: 100 }),
  chopin('25-2', 757, 7, '🐝', 'Étude in F minor, Op. 25 No. 2 (The Bees)', 'Roland Goretzki'),
  chopin('10-9', 484, 6, '🌬️', 'Étude in F minor, Op. 10 No. 9', 'Roland Goretzki'),
  chopin('10-5', 926, 7, '🖤', 'Étude in G flat, Op. 10 No. 5 (Black Keys)', 'Roland Goretzki'),
  chopin('10-2', 508, 8, '🌈', 'Étude in A minor, Op. 10 No. 2', 'Roland Goretzki', { bpm: 144 }),
  chopin('10-12', 743, 8, '🔥', 'Étude in C minor, Op. 10 No. 12 (Revolutionary)', 'Roland Goretzki'),
  chopin('10-1', 914, 9, '💦', 'Étude in C, Op. 10 No. 1 (Waterfall)', 'Roland Goretzki', { bpm: 176 }),
  chopin('52', 422, 9, '📖', 'Ballade No. 4 in F minor, Op. 52', 'Bruce J Keeler', { file: 'classical/chopin-52/ballade-4.ly', bpm: 72 }),

  schubert('94-3', 1023, 5, '🪆', 'Moment musical No. 3 in F minor', 'Claude Chaudron'),
  schubert('90-2', 1551, 6, '🎿', 'Impromptu in E flat, Op. 90 No. 2', 'Ph. Raynaud', { bpm: 176 }),
  schubert('90-3', 1193, 6, '🏝️', 'Impromptu in G flat, Op. 90 No. 3', 'Ph. Raynaud'),
  schubert('90-4', 1552, 6, '❄️', 'Impromptu in A flat, Op. 90 No. 4', 'Ph. Raynaud'),
  brahms('39-15', 794, 5, '🎻', 'Waltz in A flat, Op. 39 No. 15', 'Brian D. Rude'),
  brahms('118-2', 535, 6, '🧡', 'Intermezzo in A, Op. 118 No. 2', 'Aron Fay', { bpm: 66 }),
  liszt('consolation-3', 1647, 6, '🤍', 'Consolation No. 3', 'Ryan Prince, CC BY 3.0', { bpm: 60 }),
  grieg('46-4', 1888, 6, '⛰️', 'In the Hall of the Mountain King', 'Coyau'),
  grieg('54-3', 2014, 6, '⛏️', 'March of the Dwarfs', 'a volunteer'),
  tchaikovsky('39-1', 2032, 2, '🙏', 'Morning Prayer', 'Rem Zolotykh'),
  tchaikovsky('39-5', 1806, 2, '💂', 'March of the Wooden Soldiers', 'a volunteer', { bpm: 120 }),
  tchaikovsky('39-16', 2080, 2, '🏰', 'Old French Song', 'David McNamara'),
  satie('gymnopedie-1', 37, 2, '☁️', 'Gymnopédie No. 1', 'Evin Robertson', { bpm: 72 }),
  satie('gymnopedie-2', 38, 2, '🌫️', 'Gymnopédie No. 2', 'Evin Robertson', { bpm: 72 }),
  satie('gymnopedie-3', 39, 2, '🎈', 'Gymnopédie No. 3', 'Evin Robertson', { bpm: 72 }),
  satie('gnossienne-1', 2035, 2, '🏜️', 'Gnossienne No. 1', 'Knute Snortum, CC BY-SA 4.0'),
  satie('gnossienne-3', 2131, 2, '🐫', 'Gnossienne No. 3', 'Frédéric Duperray, CC BY-SA 4.0', { bpm: 76 }),
  debussy('clair-de-lune', 1778, 5, '🌙', 'Clair de lune', 'Keith OHara', { bpm: 66 }),
  joplin('entertainer', 263, 4, '🎬', 'The Entertainer', 'Chris Sawer'),
  joplin('maple-leaf-rag', 23, 5, '🍀', 'Maple Leaf Rag', 'Chris Sawer', { bpm: 88 }),
  rachmaninoff('3-2', 2033, 6, '🔔', 'Prelude in C sharp minor, Op. 3 No. 2', 'Petro Kostandy, CC BY-SA 4.0', { bpm: 66 }),
];
