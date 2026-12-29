export const DEFAULT_ROOM_CODE = 'BREAK-CH-2026';

export const DEFAULT_CRITERIA = {
  minTrunkLiters: 500,
  drivetrains: ['4x4', 'Traction'],
  fuel: 'Essence (ou Mild-Hybrid Essence)',
  maxPrice: 35000,
  maxKm: 110000,
  minYear: 2019,
  locationScope: 'Toute la Suisse',
  originCity: 'Lausanne',
  qualityNotes:
    'Voitures de bonne qualité (niveau BMW, Audi, Volvo, VW, Skoda, Mercedes, Lexus, Mazda) avec motorisation fiable sur le long terme (ex. BMW B48/B58, VAG EA888 Gen3B/Gen4, Skoda Superb, Mazda Skyactiv — éviter les moteurs fragiles connus comme Mercedes M260 ou Stellantis 1.2 PureTech à courroie humide).',
  portals: [
    'autoscout24.ch',
    'comparis.ch',
    'carforyou.ch',
    'tutti.ch',
    'ricardo.ch',
    'anibis.ch',
    'amag.ch',
    'emilfrey.ch',
  ],
};

export function sanitizeRoomCode(raw) {
  const cleaned = String(raw || DEFAULT_ROOM_CODE)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  return cleaned || DEFAULT_ROOM_CODE;
}
