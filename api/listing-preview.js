import { metric } from '@vercel/functions';
import { verifyAuthenticatedUser } from '../lib/authGuard.js';
import { extractListingImage, isSafePublicHttpUrl } from '../lib/photoExtractor.js';

export async function POST(request) {
  const startedAt = performance.now();
  const authResult = await verifyAuthenticatedUser(request);
  if (!authResult.ok) {
    return Response.json({ error: authResult.error }, { status: authResult.status });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corps JSON invalide.' }, { status: 400 });
  }

  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (!isSafePublicHttpUrl(url)) {
    return Response.json({ error: 'URL invalide (http/https public requis).' }, { status: 400 });
  }

  try {
    const preview = await extractListingImage(url);
    metric('listing_preview.requests', 1, {
      outcome: preview.image ? 'found' : preview.blocked ? 'blocked' : 'none',
    });
    metric('listing_preview.duration_ms', performance.now() - startedAt);
    return Response.json(preview, { status: 200 });
  } catch (err) {
    console.error('Listing preview failed:', err);
    metric('listing_preview.requests', 1, { outcome: 'error' });
    metric('listing_preview.duration_ms', performance.now() - startedAt);
    return Response.json({ error: 'Impossible de lire cette page.' }, { status: 500 });
  }
}
