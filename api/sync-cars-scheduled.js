import { handleSchedule } from '@vercel/schedules';
import { DEFAULT_ROOM_CODE, sanitizeRoomCode } from '../lib/criteria.js';
import { runCarSync } from '../lib/syncCars.js';

export const POST = handleSchedule(async (metadata) => {
  const roomCode = sanitizeRoomCode(process.env.SYNC_ROOM_CODE || DEFAULT_ROOM_CODE);
  console.log(
    `[daily-car-sync] Starting execution ${metadata.executionId} for room ${roomCode} (scheduledAt=${metadata.scheduledAt.toISOString()})`
  );

  const result = await runCarSync({
    roomCode,
    trigger: 'schedule',
    executionId: metadata.executionId,
  });

  console.log('[daily-car-sync] Completed:', JSON.stringify(result));
});
