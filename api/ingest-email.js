import crypto from 'node:crypto';
import { verifyAuthenticatedUser } from '../lib/authGuard.js';
import { ingestAlertEmail } from '../lib/emailIngest.js';
import { isAdminConfigured } from '../lib/firebaseAdmin.js';

function verifyIngestSecret(request) {
  const expected = process.env.INGEST_SECRET?.trim();
  const provided = request.headers.get('x-ingest-secret')?.trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request) {
  if (!isAdminConfigured()) {
    return Response.json(
      { error: 'FIREBASE_SERVICE_ACCOUNT_JSON manquant sur Vercel.' },
      { status: 503 }
    );
  }

  let source = 'webhook';
  const hasValidSecret = verifyIngestSecret(request);

  if (!hasValidSecret) {
    const authResult = await verifyAuthenticatedUser(request);
    if (!authResult.ok) {
      return Response.json({ error: authResult.error }, { status: authResult.status });
    }
    source = 'manual-paste';
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corps JSON invalide.' }, { status: 400 });
  }

  const subject = body.subject || body.Subject || '';
  const from = body.from || body.From || body.FromFull?.Email || '';
  const html = body.html || body.HtmlBody || body['body-html'] || '';
  const text = body.text || body.TextBody || body['body-plain'] || '';
  const roomCode = body.roomCode || body.room || undefined;

  if (!html && !text) {
    return Response.json(
      { error: 'Aucun contenu d’email reçu (fournissez html ou text).' },
      { status: 400 }
    );
  }

  try {
    const result = await ingestAlertEmail({
      subject,
      from,
      html,
      text,
      roomCode,
      source,
    });
    return Response.json(result, { status: 200 });
  } catch (err) {
    console.error('POST /api/ingest-email failed:', err);
    return Response.json(
      { error: err.message || 'Erreur lors de l’import de l’email.' },
      { status: 500 }
    );
  }
}
