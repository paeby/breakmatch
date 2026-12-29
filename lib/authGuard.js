import { getAdminAuth, isAdminConfigured } from './firebaseAdmin.js';

export async function verifyAuthenticatedUser(request) {
  if (!isAdminConfigured()) {
    return {
      ok: false,
      status: 503,
      error:
        'Backend non configuré : ajoutez FIREBASE_SERVICE_ACCOUNT_JSON dans Vercel > Settings > Environment Variables.',
    };
  }

  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, status: 401, error: 'Authentification Google requise.' };
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(match[1]);
    const email = (decoded.email || '').toLowerCase();

    const allowedRaw = process.env.ALLOWED_EMAILS?.trim();
    if (allowedRaw) {
      const allowed = allowedRaw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      if (allowed.length > 0 && !allowed.includes(email)) {
        return {
          ok: false,
          status: 403,
          error: `Compte ${email} non autorisé par ALLOWED_EMAILS.`,
        };
      }
    }

    return { ok: true, user: decoded, email };
  } catch (err) {
    console.error('Firebase token verification failed:', err);
    return { ok: false, status: 401, error: 'Session expirée ou jeton invalide.' };
  }
}
