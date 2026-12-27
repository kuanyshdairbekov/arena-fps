// Radio: the orders a player gives to the bots of their own side, and what is said on the air.
// The server and the page both read this list; an order's number in the menu is its place here.
//   hold    every bot stays where it stands
//   follow  the bots keep close to the one who gave the order
//   defend  the bots take places around the spot where the order was given
//   push    the bots run to where the commander was looking, then fight on their own
//   free    the order is off
//   siteA, siteB  («Бомба» only) attackers carry the bomb to that point, defenders hold it
export const RADIO = [
  { id: 'hold', label: 'Стой тут', say: 'Стоять на месте!', now: 'стоят на месте' },
  { id: 'follow', label: 'За мной', say: 'За мной!', now: 'идут за вами' },
  { id: 'defend', label: 'Защищайте позицию', say: 'Защищайте эту позицию!', now: 'защищают позицию' },
  { id: 'push', label: 'Вперёд', say: 'Вперёд, в атаку!', now: 'бегут вперёд' },
  { id: 'free', label: 'Действуйте сами', say: 'Действуйте сами', now: '' },
  { id: 'siteA', label: 'На точку A', say: 'Все на точку A!', now: 'идут на точку A', bomb: true, site: 0 },
  { id: 'siteB', label: 'На точку B', say: 'Все на точку B!', now: 'идут на точку B', bomb: true, site: 1 },
];
export const RADIO_BY_ID = Object.fromEntries(RADIO.map((c) => [c.id, c]));
/** The orders on the menu in this mode, in the order of their numbers */
export const radioFor = (mode) => RADIO.filter((c) => !c.bomb || mode === 'bomb');
// What a bot answers
export const RADIO_ACK = ['Принял!', 'Есть!', 'Так точно!', 'Понял, выполняю'];
// How long the run of «Вперёд» lasts as an order, and how far ahead it reaches
export const PUSH = { ms: 20000, reach: 32 };
