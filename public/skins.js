// Every character a player can wear. Shared by the menu, the game and the server.
// side: 0 terrorists, 1 special forces. The model is public/models/soldiers/<id>.glb (+ -low for
// phones), the menu portrait public/ui/char-<id>.jpg. A new skin is one line here plus those files.
// hands: sleeve colour and gloves of the first-person arms (the old four take them from people.js).
export const SKINS = [
  { id: 'gang', side: 0, name: 'Бандит' },
  { id: 'gang-f', side: 0, name: 'Бандитка', f: true },
  { id: 'merc-f', side: 0, name: 'Наёмница', f: true, hands: { sleeve: 0x16171a, glove: 0x0e0f12 } },
  { id: 'mask', side: 0, name: 'Балаклава', hands: { sleeve: 0x4a5236, glove: 0x15161a } },
  { id: 'heist', side: 0, name: 'Грабитель', hands: { sleeve: 0x141518, glove: 0x0e0f12 } },
  { id: 'insurgent', side: 0, name: 'Боевик', hands: { sleeve: 0xa08f72 } },
  { id: 'jungle', side: 0, name: 'Партизан', hands: { sleeve: 0x5a6340, bare: true } },
  { id: 'police', side: 1, name: 'Полицейский' },
  { id: 'police-f', side: 1, name: 'Полицейская', f: true },
  { id: 'spec-f', side: 1, name: 'Оперативница', f: true, hands: { sleeve: 0x5d6446, glove: 0x9a8662 } },
  { id: 'kz', side: 1, name: 'Казахстан', hands: { sleeve: 0x6f7350, glove: 0x15161a } },
  { id: 'us', side: 1, name: 'США', hands: { sleeve: 0x8a7d5e, glove: 0xa08a62 } },
  { id: 'fr', side: 1, name: 'Франция', hands: { sleeve: 0x1b2238, glove: 0x0e0f12 } },
  { id: 'uk', side: 1, name: 'Британия', hands: { sleeve: 0x18191c, glove: 0x0e0f12 } },
];
export const SKIN = Object.fromEntries(SKINS.map((s) => [s.id, s]));
export const skinsOf = (side) => SKINS.filter((s) => s.side === side);
// the character to show when none (or one of the wrong side) was chosen
export const skinFor = (id, side) => (SKIN[id] && (side === undefined || SKIN[id].side === side) ? SKIN[id] : skinsOf(side ?? 0)[0]);
