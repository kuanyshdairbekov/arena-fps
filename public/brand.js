// The game's name, studio and author live here and nowhere else: the intro, the menu,
// the credits and the page title are all filled in from this file (see menu.js).
// To rename the game, change `name` (and `mark` to pick another emblem from MARKS below).
// The home-screen name in manifest.webmanifest and the icon files are the only other places.
export const BRAND = {
  name: 'QARSY',                      // «қарсы» is Kazakh for "against"; chosen by Talgat
  tagline: 'Арена. Все против всех.',
  mark: 'versus',                     // which emblem from MARKS goes with the name
  studio: 'MD GAMES',
  author: 'Куаныш Даирбеков',
  authorLatin: 'Kuanysh Dairbekov',
  // The team shown in the credits, as Talgat wrote the names: a role and the people under it.
  team: [
    { role: 'Идейный вдохновитель и разработчик', people: ['Талгат Аманбаев'] },
    { role: 'Тестировщики и группа поддержки', people: ['Алмаз Амангельдин', 'Асхат Смаилов', 'Олжас Молдыбаев', 'Темирлан Жаноразов', 'Ален Туякбаев'] },
  ],
  // The closing line of the credits
  note: 'Проект разрабатывался и тестировался в свободное от других занятий время, в основном на выходных.',
  year: 2026,
  version: '1.0',
  // Music: names from TRACKS and STINGS in audio.js (or a file address for the theme). Empty means silence.
  // The menu theme loops while the menu is open before a match; the intro sting plays once with the
  // studio logo (browsers allow it only after a first tap or key).
  music: { intro: 'intro', menu: 'menu' },
  // Buttons already click and tick by themselves. These are for the rest: 'click', 'hover' or null.
  sounds: { hover: null, click: null, back: null },
};

// Emblems, drawn on a 64x64 field. `currentColor` is the light ink, --ember the accent.
export const MARKS = {
  // two sides meeting head-on, a spark where they touch
  versus: `<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="currentColor" d="M4 10h12l12 22-12 22H4l12-22z"/><path fill="var(--ember)" d="M60 10H48L36 32l12 22h12L48 32z"/><path fill="var(--amber)" d="M32 25l4 7-4 7-4-7z"/></svg>`,
  // two blades crossed for a duel
  duel: `<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="currentColor" d="M8 6l8 2 36 36-6 6L10 14z"/><path fill="var(--ember)" d="M56 6l-8 2-36 36 6 6 36-36z"/><path fill="var(--amber)" d="M32 26l6 6-6 6-6-6z"/><path fill="currentColor" d="M46 50l6-6 6 8-4 4z"/><path fill="var(--ember)" d="M18 50l-6-6-6 8 4 4z"/></svg>`,
  // a spent casing tumbling down
  casing: `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(32 32 32)"><path fill="var(--ember)" d="M24 12h16v34H24z"/><path fill="var(--amber)" d="M24 12h5v34h-5z"/><path fill="currentColor" d="M21 48h22v6H21z"/></g><path fill="currentColor" d="M8 8h10v3H8zM4 16h10v3H4zM10 24h6v3h-6z" opacity=".7"/></svg>`,
  // a low sun with a breach cut through it
  sun: `<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="var(--ember)" d="M8 42a24 24 0 0 1 48 0H38L32 20l-6 22z"/><path fill="var(--amber)" d="M32 28l3 14h-6z"/><path fill="currentColor" d="M2 46h60v4H2zM12 54h40v3H12z"/></svg>`,
};

// The studio's own sign: a plate with the two letters
export const STUDIO_MARK = `<svg viewBox="0 0 96 64" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" d="M2 2h80l12 12v48H14L2 50z"/><path fill="currentColor" d="M14 46V18h7l8 14 8-14h7v28h-7V31l-8 13-8-13v15z"/><path fill="var(--ember)" d="M50 18h14c9 0 15 5 15 14s-6 14-15 14H50zm7 6v16h6c5 0 8-3 8-8s-3-8-8-8z"/></svg>`;
