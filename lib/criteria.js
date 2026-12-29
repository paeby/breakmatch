export const DEFAULT_ROOM_CODE = 'BREAK-CH-2026';

export const CRITERIA_VERSION = 2;

export const DEFAULT_CRITERIA = {
  criteriaVersion: CRITERIA_VERSION,
  focusBrands: ['BMW'],
  focusSeries: ['Série 3 (G21 / G20 — 320i, 330i, M340i)', 'Série 5 (G31 / G30 — 520i, 530i, 540i)'],
  minTrunkLiters: 470,
  drivetrains: ['4x4 (xDrive)'],
  fuel: 'Essence (ou Mild-Hybrid Essence 48V)',
  maxPrice: 35000,
  maxKm: 110000,
  minYear: 2019,
  locationScope: 'Toute la Suisse',
  originCity: 'Lausanne',
  qualityNotes:
    'Uniquement BMW Série 3 (Touring G21 / Berline G20 >= 470 L : 320i, 330i, M340i) et BMW Série 5 (Touring G31 / Berline G30 : 520i, 530i, 540i) en xDrive 4x4 Essence avec moteurs B48 (2.0T) ou B58 (3.0T 6 cyl.) réputés très fiables sur le long terme.',
  portals: [
    'autoscout24.ch',
    'comparis.ch',
    'autolina.ch',
    'tutti.ch',
    'ricardo.ch',
    'anibis.ch',
    'emilfrey.ch',
    'bmw.ch',
  ],
};

export function sanitizeRoomCode(raw) {
  const cleaned = String(raw || DEFAULT_ROOM_CODE)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  return cleaned || DEFAULT_ROOM_CODE;
}
