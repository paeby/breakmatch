import { metric } from '@vercel/functions';
import { verifyAuthenticatedUser } from '../lib/authGuard.js';
import {
  extractListingImage,
  fetchWikimediaCarPhoto,
  isSafePublicHttpUrl,
  verifyDirectImageUrl,
} from '../lib/photoExtractor.js';
import { callGemini, detectSourcePortal } from '../lib/syncCars.js';

function parseJsonObject(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.trim();
  const tryParse = (s) => {
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed) && parsed[0] && typeof parsed[0] === 'object') return parsed[0];
      return null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(candidate);
  if (direct) return direct;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return tryParse(candidate.slice(start, end + 1));
  }
  return null;
}

function buildAutofillPrompt(url, preview) {
  const pageContext = preview.ok
    ? `DONNÉES EXTRAITES DIRECTEMENT DE LA PAGE :
Titre : ${preview.title || '(aucun)'}
Description : ${preview.description || '(aucune)'}
JSON-LD : ${preview.jsonLdSnippet || '(aucun)'}
Extrait texte : ${preview.textSnippet || '(aucun)'}`
    : `Le portail a bloqué la lecture HTTP directe (HTTP ${preview.status || 403}). Utilise Google Search sur cette URL exacte et son slug/ID pour retrouver les vraies caractéristiques de cette annonce suisse (prix CHF, km, année, lieu, garage, photo éventuelle).`;

  return `Tu es un assistant automobile suisse. Analyse cette URL d'annonce et remplis tous les champs de la fiche véhicule en français :

URL : ${url}
${pageContext}

CONSIGNES :
1. Extrais les informations exactes de l'annonce : brand, model, year, price (CHF entier, ou null si introuvable), km (entier, ou null si introuvable), power (ch entier), engine (code moteur si connu ex. "B48 2.0T (4 cyl.)" ou "B58 3.0T"), drivetrain ("4x4 (xDrive)", "4x4", "Traction", etc.), colorName, colorHex (#RRGGBB), location (NPA + ville + canton si connu, sinon "Suisse"), garage.
2. Estime le volume réel du coffre en litres ("trunkLiters" — ex: BMW Série 3 Touring G21 = 500, Série 3 Berline G20 = 480, Série 5 Touring G31 = 570, Série 5 Berline G30 = 530).
3. Calcule le temps de trajet estimé en voiture depuis Lausanne ("driveTimeFromLausanne", ex: "~45 min de Lausanne" ou "~1h20 de Lausanne", et "driveMinutesFromLausanne" entier).
4. Donne une note de fiabilité moteur long terme (reliability: 0-100), une courte reliabilityNote en français, et 3-4 highlights courts.
5. Si une URL directe de photo de l'annonce existe dans les données ou résultats, mets-la dans "image", sinon null.

Réponds UNIQUEMENT avec un objet JSON valide :
\`\`\`json
{
  "brand": "BMW",
  "model": "330i xDrive Touring M Sport (G21)",
  "year": 2021,
  "price": 31900,
  "km": 74000,
  "power": 258,
  "trunkLiters": 500,
  "engine": "B48 2.0T (4 cyl.)",
  "drivetrain": "4x4 (xDrive)",
  "colorName": "Noir Saphir",
  "colorHex": "#18181B",
  "location": "1242 Satigny (GE)",
  "driveTimeFromLausanne": "~45 min de Lausanne",
  "driveMinutesFromLausanne": 45,
  "garage": "Nom du garage",
  "reliability": 92,
  "reliabilityNote": "Bloc B48 très fiable avec boîte ZF8 robuste.",
  "highlights": ["Coffre 500 L", "4x4 xDrive", "Moteur B48"],
  "image": null
}
\`\`\``;
}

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
  const autofill = Boolean(body.autofill);

  if (!isSafePublicHttpUrl(url)) {
    return Response.json({ error: 'URL invalide (http/https public requis).' }, { status: 400 });
  }

  try {
    const preview = await extractListingImage(url, { includeMetadata: autofill });

    if (!autofill) {
      metric('listing_preview.requests', 1, {
        outcome: preview.image ? 'found' : preview.blocked ? 'blocked' : 'none',
      });
      metric('listing_preview.duration_ms', performance.now() - startedAt);
      return Response.json(preview, { status: 200 });
    }

    const canonicalUrl =
      preview.finalUrl && isSafePublicHttpUrl(preview.finalUrl) ? preview.finalUrl : url;

    const { text } = await callGemini({
      prompt: buildAutofillPrompt(canonicalUrl, preview),
      useSearch: !preview.ok, // Use Google Search grounding when portal blocks direct HTTP (e.g. AutoScout24 403)
      preferLite: preview.ok,
      thinkingLevel: 'low',
    });

    const parsed = parseJsonObject(text) || {};

    let image = preview.image || null;
    if (!image && parsed.image && (await verifyDirectImageUrl(parsed.image))) {
      image = parsed.image.trim();
    }
    if (!image && parsed.brand && parsed.model) {
      image = await fetchWikimediaCarPhoto({ brand: parsed.brand, model: parsed.model });
    }

    const cleanNum = (v) => {
      const n = Number(String(v ?? '').replace(/[^\d.]/g, ''));
      return Number.isFinite(n) && n > 0 ? Math.round(n) : '';
    };

    const car = {
      brand: String(parsed.brand || 'BMW').trim(),
      model: String(parsed.model || '').trim(),
      year: cleanNum(parsed.year) || 2021,
      price: cleanNum(parsed.price),
      km: cleanNum(parsed.km),
      power: cleanNum(parsed.power) || '',
      trunkLiters: cleanNum(parsed.trunkLiters) || 500,
      engine: String(parsed.engine || 'Essence').trim(),
      drivetrain: String(parsed.drivetrain || '4x4 (xDrive)').trim(),
      colorName: String(parsed.colorName || 'Non spécifiée').trim(),
      colorHex:
        typeof parsed.colorHex === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.colorHex)
          ? parsed.colorHex
          : '#1E293B',
      location: String(parsed.location || 'Suisse').trim(),
      driveTimeFromLausanne: String(parsed.driveTimeFromLausanne || '').trim(),
      driveMinutesFromLausanne: cleanNum(parsed.driveMinutesFromLausanne) || null,
      garage: String(parsed.garage || 'Annonce ajoutée').trim(),
      sourcePortal: detectSourcePortal(canonicalUrl),
      reliability: Math.max(0, Math.min(100, Number(parsed.reliability) || 90)),
      reliabilityNote: String(
        parsed.reliabilityNote || 'Annonce ajoutée manuellement depuis votre veille.'
      ).trim(),
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.map((h) => String(h || '').trim()).filter(Boolean).slice(0, 4)
        : [],
      url: canonicalUrl,
      image: image || '',
    };

    metric('listing_preview.requests', 1, { outcome: 'autofill' });
    metric('listing_preview.duration_ms', performance.now() - startedAt);

    return Response.json(
      {
        ok: true,
        likelySold: preview.likelySold,
        blocked: preview.blocked,
        car,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('Listing preview failed:', err);
    metric('listing_preview.requests', 1, { outcome: 'error' });
    metric('listing_preview.duration_ms', performance.now() - startedAt);
    return Response.json(
      { error: err.message || 'Impossible d’analyser cette annonce.' },
      { status: 500 }
    );
  }
}
