import { DEFAULT_ROOM_CODE, sanitizeRoomCode } from '../lib/criteria.js';
import { verifyAuthenticatedUser } from '../lib/authGuard.js';
import { runCarSync } from '../lib/syncCars.js';

export async function POST(request) {
  const authResult = await verifyAuthenticatedUser(request);
  if (!authResult.ok) {
    return Response.json({ error: authResult.error }, { status: authResult.status });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const roomCode = sanitizeRoomCode(body.roomCode || process.env.SYNC_ROOM_CODE || DEFAULT_ROOM_CODE);

  try {
    const result = await runCarSync({
      roomCode,
      trigger: 'manual',
      requestedBy: authResult.email,
    });
    return Response.json(result, { status: 200 });
  } catch (err) {
    console.error('Manual car sync failed:', err);
    return Response.json(
      { error: err.message || 'Erreur lors de la synchronisation IA.' },
      { status: 500 }
    );
  }
}
