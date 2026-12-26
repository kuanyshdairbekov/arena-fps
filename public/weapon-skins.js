// Finishes a player can put on their weapons. Shared by the menu, the game and the server.
// A rifle or sniper finish is a repaint of the game's own model: pictures
// public/models/skins/<weapon>-<id>.webp (colour) and -orm.webp (roughness and metal), plus -low
// copies for phones. A knife is a model of its own: public/models/skins/knife-<id>.glb (+ -low),
// made by tools/blender/build_knife.py. The menu picture is public/ui/wskin-<weapon>-<id>.jpg.
// A new finish is one line here plus those files. '' is the standard look.
export const WEAPON_SKINS = {
  rifle: [
    { id: 'barys', name: 'Ақ Барыс' },
    { id: 'orda', name: 'Ақ Орда' },
    { id: 'buran', name: 'Буран' },
  ],
  sniper: [
    { id: 'berkut', name: 'Беркут' },
    { id: 'altyn', name: 'Алтын Адам' },
    { id: 'tengri', name: 'Тенгри' },
  ],
  knife: [
    { id: 'pyshaq', name: 'Пышақ' },
    { id: 'tyrnaq', name: 'Тырнақ' },
    { id: 'qanjar', name: 'Қанжар' },
    { id: 'taktik', name: 'Тактик' },
  ],
};
export const SKINNED = Object.keys(WEAPON_SKINS); // the order of the packed form
export const weaponSkin = (w, id) => WEAPON_SKINS[w]?.find((s) => s.id === id);
// Whatever came from a browser's memory or over the network -> { rifle: id or '', ... }
export function readWeaponSkins(v) {
  const out = {};
  for (const w of SKINNED) out[w] = v && typeof v === 'object' && typeof v[w] === 'string' && weaponSkin(w, v[w]) ? v[w] : '';
  return out;
}
// In snapshots the choice travels as one short string: 'barys,,qanjar'
export const packWeaponSkins = (o) => SKINNED.map((w) => o?.[w] || '').join(',');
export function unpackWeaponSkins(s) {
  const a = typeof s === 'string' ? s.split(',') : [];
  return readWeaponSkins(Object.fromEntries(SKINNED.map((w, i) => [w, a[i]])));
}
