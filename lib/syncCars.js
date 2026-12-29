import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { CRITERIA_VERSION, DEFAULT_CRITERIA, sanitizeRoomCode } from './criteria.js';
import { getAdminDb } from './firebaseAdmin.js';
import {
  extractListingImage,
  fetchWikimediaCarPhoto,
  isGenericSearchUrl,
  isSafePublicHttpUrl,
  validateIndividualListingUrl,
  verifyDirectImageUrl,
} from './photoExtractor.js';

const COLOR_HEX_BY_NAME = [
  [/bleu|blau|blue|portimao|tansanit|estoril|navarra|lapiz|denim/i, '#1D4ED8'],
  [/noir|schwarz|black|carbon|saphir/i, '#18181B'],
  [/blanc|weiss|weiß|white|alpin/i, '#CBD5E1'],
  [/rouge|rot|red|bordeaux/i, '#B91C1C'],
  [/vert|gr[uü]n|green|emerald/i, '#15803D'],
  [/orange|sunset|cuivre/i, '#C2410C'],
  [/argent|silber|silver/i, '#94A3B8'],
  [/gris|grau|grey|gray|mineral|dravit|daytona|osmium|oxide|sophisto/i, '#475569'],
];

function guessColorHex(colorName, providedHex) {
  if (providedHex && /^#[0-9a-f]{6}$/i.test(providedHex)) return providedHex;
  const text = String(colorName || '');
  for (const [re, hex] of COLOR_HEX_BY_NAME) {
    if (re.test(text)) return hex;
  }
  return '#334155';
}

export function detectSourcePortal(url, fallback) {
  if (fallback && typeof fallback === 'string' && fallback.trim()) return fallback.trim();
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host.includes('autoscout24')) return 'AutoScout24.ch';
    if (host.includes('comparis')) return 'Comparis.ch';
    if (host.includes('autolina')) return 'Autolina.ch';
    if (host.includes('carforyou')) return 'CarForYou.ch';
    if (host.includes('tutti')) return 'Tutti.ch';
    if (host.includes('ricardo')) return 'Ricardo.ch';
    if (host.includes('anibis')) return 'Anibis.ch';
    if (host.includes('amag')) return 'AMAG.ch';
    if (host.includes('emilfrey')) return 'Emil Frey';
    return host;
  } catch {
    return 'Suisse';
  }
}

function canonicalListingKey(url, car) {
  if (url) {
    try {
      const u = new URL(url.trim());
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      const path = u.pathname.toLowerCase().replace(/\/+$/, '');

      if (host.includes('autoscout24.ch')) {
        const m = path.match(/-(\d{5,})$/);
        if (m) return `autoscout24:${m[1]}`;
      }
      if (host.includes('comparis.ch')) {
        const m = path.match(/\/details\/show\/(\d+)/);
        if (m) return `comparis:${m[1]}`;
      }
      if (host.includes('autolina.ch')) {
        const m = path.match(/\/(\d{5,})$/);
        if (m) return `autolina:${m[1]}`;
      }
      if (host.includes('tutti.ch')) {
        const m = path.match(/\/vi\/(?:.+\/)?(\d{5,})$/);
        if (m) return `tutti:${m[1]}`;
      }
      if (host.includes('ricardo.ch')) {
        const m = path.match(/\/a\/[^/]*?(\d{6,})$/);
        if (m) return `ricardo:${m[1]}`;
      }
      if (host.includes('anibis.ch')) {
        const m = path.match(/--(\d{6,})$/);
        if (m) return `anibis:${m[1]}`;
      }
      return `${host}${path}`;
    } catch {
      // Fall through
    }
  }
  return `${car.brand}-${car.model}-${car.year}-${car.price}-${car.location}`.toLowerCase();
}

export function makeListingId(url, car) {
  const key = canonicalListingKey(url, car);
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
  const brandSlug = String(car.brand || 'car')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14) || 'car';
  return `sync-${brandSlug}-${hash}`;
}

export function extractJsonArray(text) {
  if (!text) return [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.trim();

  const tryParse = (s) => {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.listings)) return parsed.listings;
      if (parsed && Array.isArray(parsed.cars)) return parsed.cars;
      if (parsed && Array.isArray(parsed.results)) return parsed.results;
      return null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(candidate);
  if (direct) return direct;

  const firstBracket = candidate.indexOf('[');
  const lastBracket = candidate.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    const sliced = tryParse(candidate.slice(firstBracket, lastBracket + 1));
    if (sliced) return sliced;
  }

  return [];
}

async function discoverAvailableGeminiModels(apiKey) {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    const models = (data?.models || [])
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          typeof m.name === 'string' &&
          /gemini/i.test(m.name) &&
          !/embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|image/i.test(m.name)
      )
      .map((m) => m.name.replace(/^models\//, ''));

    // Prefer full flash models (non-lite) first, then pro, then lite as last resort
    const score = (name) => {
      const isFlash = /flash/i.test(name);
      const isLite = /lite/i.test(name);
      const isPro = /pro/i.test(name);
      if (isFlash && !isLite) return 3;
      if (isPro) return 2;
      if (isFlash && isLite) return 1;
      return 0;
    };

    models.sort((a, b) => {
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return b.localeCompare(a);
    });
    return models.slice(0, 8);
  } catch {
    return [];
  }
}

export async function callGemini({
  prompt,
  useSearch = true,
  preferLite = false,
  thinkingLevel = 'low',
} = {}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set in Vercel Environment Variables.');
  }

  // Use gemini-3.5-flash directly for search (full model), or gemini-3.5-flash-lite for fast JSON formatting
  const initialModels = preferLite
    ? ['gemini-3.5-flash-lite', 'gemini-3.5-flash']
    : [
        process.env.GEMINI_MODEL?.trim(),
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
      ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let lastError = null;
  const startedAt = performance.now();

  const tryModels = async (modelList) => {
    for (const model of modelList) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      try {
        const generationConfig = { temperature: 0.2 };
        // Gemini 3.x models accept thinkingLevel ('minimal' | 'low' | 'medium' | 'high')
        if (/gemini-3/i.test(model) && thinkingLevel) {
          generationConfig.thinkingConfig = { thinkingLevel };
        }

        const payload = {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig,
        };
        if (useSearch) {
          payload.tools = [{ google_search: {} }];
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(45000),
          body: JSON.stringify(payload),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const msg = data?.error?.message || `HTTP ${res.status}`;
          console.warn(`[car-sync] Model ${model} rejected (${res.status}): ${msg}`);
          lastError = new Error(`Gemini (${model}) failed: ${msg}`);
          if (
            res.status === 404 ||
            res.status === 400 ||
            res.status === 429 ||
            /no longer available|not found|deprecated|not supported|quota/i.test(msg)
          ) {
            continue;
          }
          metric('car_sync.gemini_duration_ms', performance.now() - startedAt, {
            outcome: 'error',
          });
          throw lastError;
        }

        const candidate = data?.candidates?.[0];
        const text = (candidate?.content?.parts || [])
          .map((p) => p?.text || '')
          .join('\n');
        const groundingMetadata = candidate?.groundingMetadata || {};
        const groundingChunks = groundingMetadata.groundingChunks || [];
        const webSearchQueries = groundingMetadata.webSearchQueries || [];

        metric('car_sync.gemini_duration_ms', performance.now() - startedAt, {
          outcome: 'success',
        });
        return { text, groundingChunks, webSearchQueries, model };
      } catch (err) {
        if (err === lastError) throw err;
        lastError = err;
      }
    }
    return null;
  };

  const firstAttempt = await tryModels(initialModels);
  if (firstAttempt) return firstAttempt;

  const discovered = (await discoverAvailableGeminiModels(apiKey)).filter(
    (m) => !initialModels.includes(m)
  );
  if (discovered.length > 0) {
    console.log('[car-sync] Trying discovered Gemini models:', discovered.join(', '));
    const secondAttempt = await tryModels(discovered);
    if (secondAttempt) return secondAttempt;
  }

  metric('car_sync.gemini_duration_ms', performance.now() - startedAt, {
    outcome: 'error',
  });
  throw lastError || new Error('Gemini API call failed.');
}

async function callGeminiGrounded(prompt) {
  return callGemini({ prompt, useSearch: true, preferLite: false, thinkingLevel: 'low' });
}

async function resolveGroundingRedirect(rawUrl) {
  if (!isSafePublicHttpUrl(rawUrl)) return null;
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.includes('vertexaisearch.cloud.google.com')) {
      return rawUrl;
    }
    const res = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    const loc = res.headers.get('location');
    if (loc && isSafePublicHttpUrl(loc)) return loc;
    return null;
  } catch {
    return null;
  }
}

async function extractGroundedListingsFromChunks(groundingChunks) {
  const rawUris = [];
  const seen = new Set();
  for (const chunk of groundingChunks || []) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || '';
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    rawUris.push({ uri, title });
  }

  const resolved = await runWithConcurrency(rawUris.slice(0, 25), 6, async ({ uri, title }) => {
    const target = await resolveGroundingRedirect(uri);
    if (!target) return null;
    const check = validateIndividualListingUrl(target);
    if (!check.valid) return null;
    return { url: target, title };
  });

  return resolved.filter(Boolean);
}

function buildNaturalSearchPrompt(criteria, batch) {
  const today = new Date().toISOString().slice(0, 10);
  return `Aujourd'hui nous sommes le ${today}. Fais une recherche Google en temps réel sur les sites d'annonces suisses (${batch.domains.join(', ')}) en français et en allemand ("Occasion Schweiz", "Kombi Benzin", "Touring", "Avant", "Combi") pour trouver 6 à 10 VRAIES annonces individuelles actuellement en vente en Suisse :

Cible : ${batch.focus}

Critères obligatoires :
- Coffre >= ${criteria.minTrunkLiters} L
- Carburant : Essence ou Mild-Hybrid Essence (PAS diesel, PAS 100% électrique)
- Transmission : 4x4 ou Traction (PAS propulsion pure)
- Prix <= CHF ${criteria.maxPrice}
- Kilométrage <= ${criteria.maxKm} km
- Année >= ${criteria.minYear}
- Moteur fiable long terme (${criteria.qualityNotes})

Pour chaque vraie annonce trouvée dans Google Search aujourd'hui, liste clairement : marque, modèle exact, année, prix CHF, km, puissance ch, moteur, transmission, volume coffre (L), lieu/canton, garage, URL exacte de l'annonce, ET l'URL directe de la photo de la voiture sur le site de l'annonce (ex: images.autoscout24.ch, listing-images.autoscout24.ch, pictures.autoscout24.net, autolina.ch, comparis.ch, tutti.ch, emilfrey.ch, etc.) si visible. Ignore toute annonce marquée "nicht mehr verfügbar", "vendu" ou "plus disponible".`;
}

function buildStructurePrompt(criteria, searchReports, groundedEntries) {
  return `Tu es un extracteur JSON strict. Voici des résultats réels de recherche Google d'annonces automobiles suisses et la liste EXACTE des URLs vérifiées retournées par Google Search.

RAPPORTS DE RECHERCHE :
${searchReports.join('\n\n---\n\n').slice(0, 22000)}

URLS RÉELLES ISSUES DE GOOGLE SEARCH (groundingChunks) :
${JSON.stringify(groundedEntries.slice(0, 45), null, 2)}

CONSIGNES STRICTES :
1. Extrais toutes les voitures individuelles qui respectent TOUS ces critères :
   - Coffre >= ${criteria.minTrunkLiters} L
   - Essence ou Mild-Hybrid Essence (PAS diesel, PAS électrique)
   - 4x4 ou Traction (PAS propulsion)
   - Prix <= CHF ${criteria.maxPrice}, Km <= ${criteria.maxKm}, Année >= ${criteria.minYear}
2. Pour "url", utilise EN PRIORITÉ une URL exacte de "URLS RÉELLES ISSUES DE GOOGLE SEARCH" qui correspond à cette voiture (ou l'URL d'annonce individuelle exacte présente dans le rapport — JAMAIS de page de recherche /s ou de page d'accueil).
3. Pour "image", inclus l'URL directe de la vraie photo de la voiture provenant du site de l'annonce (présente dans les rapports de recherche, ex: https://listing-images.autoscout24.ch/... ou https://images.autoscout24.ch/... ou CDN du portail). Mets null uniquement si aucune URL d'image n'est disponible.
4. Calcule le temps de trajet estimé depuis ${criteria.originCity} ("driveTimeFromLausanne", ex. "~55 min de Lausanne", et "driveMinutesFromLausanne" entier).
5. Évalue la fiabilité moteur (reliability 0-100) et écris une courte reliabilityNote en français.

Réponds UNIQUEMENT avec un bloc JSON valide (tableau d'objets) :
\`\`\`json
[
  {
    "brand": "BMW",
    "model": "330i xDrive Touring M Sport (G21)",
    "year": 2021,
    "price": 31900,
    "km": 74000,
    "power": 258,
    "trunkLiters": 500,
    "engine": "B48 2.0T (4 cyl.)",
    "fuel": "Essence",
    "transmission": "Automatique",
    "drivetrain": "4x4 (xDrive)",
    "colorName": "Bleu",
    "colorHex": "#1D4ED8",
    "location": "1242 Satigny (GE)",
    "driveTimeFromLausanne": "~45 min de Lausanne",
    "driveMinutesFromLausanne": 45,
    "garage": "Nom du garage",
    "sourcePortal": "AutoScout24.ch",
    "reliability": 92,
    "reliabilityNote": "Bloc B48 très fiable + boîte ZF8.",
    "highlights": ["Coffre 500 L", "4x4 xDrive", "Moteur B48"],
    "url": "https://www.autoscout24.ch/fr/d/...",
    "image": "https://listing-images.autoscout24.ch/..."
  }
]
\`\`\``;
}

function buildPhotoBackfillPrompt(carsMissingPhotos) {
  const compact = carsMissingPhotos.map((c) => ({
    id: c.id,
    brand: c.brand,
    model: c.model,
    year: c.year,
    colorName: c.colorName,
    url: c.url,
  }));

  return `Pour chacune de ces annonces automobiles suisses, utilise Google Search pour trouver l'URL directe de la vraie photo de la voiture sur le site de l'annonce (ex: listing-images.autoscout24.ch, images.autoscout24.ch, pictures.autoscout24.net, autolina.ch, comparis.ch, tutti.ch, vehicle.imgix.net).
Si la photo exacte de l'annonce n'est pas trouvable dans Google Search, tu peux fournir une URL d'image directe Wikimedia Commons / presse officielle en haute qualité correspondant exactement au même modèle, génération et carrosserie (jamais de logo ni d'icône).

Voitures :
${JSON.stringify(compact, null, 2)}

Réponds UNIQUEMENT avec un tableau JSON :
\`\`\`json
[
  { "id": "sync-...", "image": "https://..." }
]
\`\`\``;
}

function buildDiscoveryPrompt(criteria, batch, existingUrls) {
  const today = new Date().toISOString().slice(0, 10);
  const existingNote =
    existingUrls.length > 0
      ? `\nÉvite de répéter ces URLs déjà enregistrées :\n${existingUrls.slice(0, 25).join('\n')}\n`
      : '';

  return `Tu es un chasseur automobile expert en Suisse (Romandie ET Suisse alémanique). Aujourd'hui nous sommes le ${today}.
Utilise Google Search en français ET en allemand ("Occasion Schweiz", "Kombi Benzin", "Touring", "Avant", "Combi") pour trouver entre 6 et 12 VRAIES annonces automobiles individuelles actuellement en ligne en Suisse.

CIBLE DE CE LOT (${batch.label}) :
- Marques / modèles prioritaires : ${batch.focus}
- Portails à fouiller : ${batch.domains.join(', ')}

CRITÈRES STRICTS (tous obligatoires) :
- Volume de coffre : AU MOINS ${criteria.minTrunkLiters} litres (break / Touring / Avant / Combi / Shooting Brake / grand SUV / liftback spacieux avec >= ${criteria.minTrunkLiters} L de coffre).
- Transmission : ${(criteria.drivetrains || ['4x4', 'Traction']).join(' ou ')} (4x4 / AWD / xDrive / quattro / 4MOTION / 4MATIC ou Traction avant — PAS de propulsion pure).
- Carburant : ${criteria.fuel} (essence / Benzin ou mild-hybrid essence — PAS diesel, PAS 100% électrique).
- Prix : MAXIMUM CHF ${criteria.maxPrice}.
- Kilométrage : MAXIMUM ${criteria.maxKm} km.
- Année : ${criteria.minYear} ou plus récente.
- Localisation : ${criteria.locationScope} — calcule le temps de trajet estimé en voiture depuis ${criteria.originCity} (ex: "~45 min de Lausanne", "~2h15 de Lausanne") + driveMinutesFromLausanne (entier en minutes).
- Qualité & fiabilité moteur long terme : ${criteria.qualityNotes}

RÈGLES STRICTES SUR LES URLs :
1. Chaque entrée DOIT être une VRAIE annonce individuelle ENCORE ACTIVE aujourd'hui (${today}) trouvée dans Google Search avec son URL directe (ex: autoscout24.ch/fr/d/... ou autoscout24.ch/de/d/..., carforyou.ch/..., comparis.ch/.../details/..., tutti.ch/..., amag.ch/..., emilfrey.ch/..., ou fiche véhicule d'un garage suisse). Privilégie les annonces très récentes et IGNORE absolument toute page mentionnant "nicht mehr verfügbar", "plus disponible", "verkauft" ou "vendu".
2. Ne renvoie JAMAIS une page de liste/recherche générique (ex: /fr/s/... ou /de/s/...).
3. Ne fabrique jamais d'annonce inventée. Si une URL d'image directe de la voiture est connue, mets-la dans "image" (sinon null).
4. Donne une note de fiabilité moteur (reliability: 0-100) et une courte note technique en français (reliabilityNote).
${existingNote}
Réponds UNIQUEMENT avec un bloc JSON valide (tableau d'objets) :
\`\`\`json
[
  {
    "brand": "BMW",
    "model": "330i xDrive Touring M Sport (G21)",
    "year": 2021,
    "price": 31900,
    "km": 74000,
    "power": 258,
    "trunkLiters": 500,
    "engine": "B48 2.0T (4 cyl.)",
    "transmission": "Automatique ZF8",
    "drivetrain": "4x4 (xDrive)",
    "colorName": "Bleu Portimao",
    "colorHex": "#1D4ED8",
    "location": "1242 Satigny (GE)",
    "driveTimeFromLausanne": "~45 min de Lausanne",
    "driveMinutesFromLausanne": 45,
    "garage": "Nom du garage ou Particulier",
    "sourcePortal": "AutoScout24.ch",
    "reliability": 92,
    "reliabilityNote": "Bloc B48 très fiable avec boîte ZF8. Vérifier l'historique d'entretien.",
    "highlights": ["Coffre 500 L", "4x4 xDrive", "Pack M Sport", "Moteur B48"],
    "url": "https://www.autoscout24.ch/de/d/...",
    "image": null
  }
]
\`\`\``;
}

function buildStatusCheckPrompt(listingsToCheck) {
  const today = new Date().toISOString().slice(0, 10);
  const compact = listingsToCheck.map((c) => ({
    id: c.id,
    brand: c.brand,
    model: c.model,
    price: c.price,
    location: c.location,
    url: c.url,
  }));

  return `Aujourd'hui nous sommes le ${today}. Vérifie via Google Search lesquelles de ces annonces automobiles suisses sont manifestement VENDUES, EXPIRÉES ou SUPPRIMÉES (page introuvable / annonce plus en ligne).
En cas de doute, marque "status": "unknown" (ne marque "outdated" que si tu trouves une preuve claire qu'elle n'est plus disponible).

Annonces à vérifier :
${JSON.stringify(compact, null, 2)}

Réponds UNIQUEMENT avec un tableau JSON :
\`\`\`json
[
  { "id": "sync-...", "status": "active" | "outdated" | "unknown", "reason": "courte raison en français" }
]
\`\`\``;
}

const DIESEL_OR_EV_PATTERNS = [
  /\b(diesel|tdi|cdi|dci|hdi|bluehdi|jtd|crdi|multijet|bluetec|d4d)\b/i,
  /\b(318d|320d|330d|520d|530d|540d|xdrive\d{2}d|220d|c\s?200\s?d|c\s?220\s?d|e\s?220\s?d)\b/i,
  /\b(100%\s*[eé]lectrique|elektro|bev|full\s*electric|pure\s*electric)\b/i,
];

const RWD_ONLY_PATTERNS = [
  /\b(propulsion|rwd|heckantrieb|hinterradantrieb|rear[- ]wheel)\b/i,
];

const AWD_OR_FWD_PATTERNS = [
  /\b(4x4|awd|xdrive|quattro|4matic|4motion|allrad|traction|fwd|frontantrieb|vorderrad|all[- ]wheel|front[- ]wheel)\b/i,
];

const BMW_3_OR_5_PATTERN =
  /\b(318i|320i|330i|330e|340i|m340i|3er|s[eé]rie\s*3|series\s*3|g20|g21|f31|520i|530i|530e|540i|m550i|5er|s[eé]rie\s*5|series\s*5|g30|g31)\b/i;

export function normalizeListing(raw, criteria, now) {
  if (!raw || typeof raw !== 'object') return { item: null, reason: 'invalid_object' };

  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!isSafePublicHttpUrl(url)) return { item: null, reason: `invalid_url:${url.slice(0, 60)}` };
  if (isGenericSearchUrl(url)) return { item: null, reason: `generic_search_url:${url.slice(0, 80)}` };

  const brand = String(raw.brand || '').trim();
  const model = String(raw.model || '').trim();
  if (!brand || !model) return { item: null, reason: 'missing_brand_or_model' };

  // Enforce BMW Series 3 & 5 focus when configured
  const focusBrands = Array.isArray(criteria.focusBrands) ? criteria.focusBrands : [];
  if (focusBrands.length > 0) {
    const brandOk = focusBrands.some((b) => brand.toLowerCase().includes(b.toLowerCase()));
    if (!brandOk) return { item: null, reason: `brand_not_in_focus:${brand}` };
    if (
      focusBrands.length === 1 &&
      focusBrands[0].toLowerCase() === 'bmw' &&
      Array.isArray(criteria.focusSeries) &&
      criteria.focusSeries.length > 0 &&
      !BMW_3_OR_5_PATTERN.test(`${model} ${url}`)
    ) {
      return { item: null, reason: `not_bmw_3_or_5:${model}` };
    }
  }

  const year = Number(raw.year);
  const price = Number(String(raw.price || '').replace(/[^\d.]/g, ''));
  const km = Number(String(raw.km || '').replace(/[^\d.]/g, ''));
  const trunkLiters = Number(String(raw.trunkLiters || '').replace(/[^\d.]/g, '')) || 470;
  const power = Number(String(raw.power || '').replace(/[^\d.]/g, '')) || 0;
  const reliability = Math.max(0, Math.min(100, Number(raw.reliability) || 88));

  if (!Number.isFinite(year) || year < criteria.minYear || year > new Date().getFullYear() + 1) {
    return { item: null, reason: `year_out_of_range:${year}` };
  }
  if (!Number.isFinite(price) || price < 5000 || price > criteria.maxPrice) {
    return { item: null, reason: `price_out_of_range:${price}` };
  }
  if (!Number.isFinite(km) || km < 0 || km > criteria.maxKm) {
    return { item: null, reason: `km_out_of_range:${km}` };
  }
  if (trunkLiters < criteria.minTrunkLiters) {
    return { item: null, reason: `trunk_too_small:${trunkLiters}` };
  }

  // Strict fuel check: reject diesel or pure EV
  const fuelCheckText = `${model} ${raw.engine || ''} ${raw.fuel || ''} ${raw.fuelType || ''}`;
  if (DIESEL_OR_EV_PATTERNS.some((re) => re.test(fuelCheckText))) {
    return { item: null, reason: `non_petrol_fuel:${raw.engine || raw.fuel || model}` };
  }

  // Strict drivetrain check: reject RWD-only cars
  const drivetrainText = `${raw.drivetrain || ''} ${raw.drivetrainType || ''}`;
  if (
    RWD_ONLY_PATTERNS.some((re) => re.test(drivetrainText)) &&
    !AWD_OR_FWD_PATTERNS.some((re) => re.test(drivetrainText))
  ) {
    return { item: null, reason: `rwd_excluded:${drivetrainText}` };
  }

  const driveMinutes = Number(raw.driveMinutesFromLausanne);
  const driveTimeFromLausanne =
    String(raw.driveTimeFromLausanne || '').trim() ||
    (Number.isFinite(driveMinutes) && driveMinutes > 0
      ? driveMinutes >= 60
        ? `~${Math.floor(driveMinutes / 60)}h${String(driveMinutes % 60).padStart(2, '0')} de Lausanne`
        : `~${driveMinutes} min de Lausanne`
      : 'Suisse');

  const colorName = String(raw.colorName || 'Non spécifiée').trim();
  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights.map((h) => String(h || '').trim()).filter(Boolean).slice(0, 5)
    : [`Coffre ${trunkLiters} L`, String(raw.drivetrain || '4x4 / Traction')];

  const candidateImage = isSafePublicHttpUrl(raw.image) ? raw.image.trim() : null;

  return {
    reason: null,
    item: {
      brand,
      model,
      year,
      price: Math.round(price),
      km: Math.round(km),
      power: Math.round(power),
      trunkLiters: Math.round(trunkLiters),
      engine: String(raw.engine || 'Essence').trim(),
      transmission: String(raw.transmission || 'Automatique').trim(),
      drivetrain: String(raw.drivetrain || '4x4 / Traction').trim(),
      colorName,
      colorHex: guessColorHex(colorName, raw.colorHex),
      location: String(raw.location || 'Suisse').trim(),
      driveTimeFromLausanne,
      driveMinutesFromLausanne: Number.isFinite(driveMinutes) ? Math.round(driveMinutes) : null,
      garage: String(raw.garage || 'Vendeur Suisse').trim(),
      sourcePortal: detectSourcePortal(url, raw.sourcePortal),
      reliability: Math.round(reliability),
      reliabilityNote: String(
        raw.reliabilityNote || 'Motorisation essence sélectionnée pour sa fiabilité long terme.'
      ).trim(),
      highlights,
      url,
      image: candidateImage,
      status: 'active',
      lastSeenAt: now,
    },
  };
}

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, worker);
  await Promise.all(workers);
  return results;
}

export async function runCarSync({
  roomCode: rawRoomCode,
  trigger = 'manual',
  executionId = null,
  requestedBy = null,
} = {}) {
  const startedAt = performance.now();
  const now = Date.now();
  const roomCode = sanitizeRoomCode(rawRoomCode || process.env.SYNC_ROOM_CODE);
  const db = getAdminDb();

  const metaRef = db.collection('rooms').doc(roomCode).collection('meta');
  const listingsCol = db.collection('rooms').doc(roomCode).collection('listings');

  // Idempotency guard for scheduled deliveries
  if (executionId) {
    const syncSnap = await metaRef.doc('syncStatus').get();
    if (syncSnap.exists && syncSnap.data()?.lastExecutionId === executionId) {
      return {
        skipped: true,
        reason: 'duplicate_execution_id',
        roomCode,
        executionId,
      };
    }
  }

  try {
    // 1. Load criteria (auto-migrate older unedited defaults to CRITERIA_VERSION)
    const criteriaSnap = await metaRef.doc('criteria').get();
    const rawCriteria = criteriaSnap.exists ? criteriaSnap.data() : {};
    const shouldMigrate =
      criteriaSnap.exists &&
      !rawCriteria.userEdited &&
      Number(rawCriteria.criteriaVersion || 0) < CRITERIA_VERSION;
    const criteria = shouldMigrate
      ? { ...DEFAULT_CRITERIA }
      : { ...DEFAULT_CRITERIA, ...rawCriteria };

    if (!criteriaSnap.exists || shouldMigrate) {
      await metaRef.doc('criteria').set({
        ...criteria,
        updatedAt: now,
      });
    }

    // 2. Load existing listings
    const existingSnap = await listingsCol.get();
    const existingById = new Map();
    const existingUrls = [];
    existingSnap.forEach((docSnap) => {
      const data = { id: docSnap.id, ...docSnap.data() };
      existingById.set(docSnap.id, data);
      if (data.status !== 'outdated' && data.url) {
        existingUrls.push(data.url);
      }
    });

    // 3. Fast 2-step pipeline:
    //    Step A: 3 parallel natural-language grounded searches on gemini-3.5-flash (thinkingLevel: low)
    //    Step B: 1 fast flash-lite JSON structuring pass anchored to real groundingChunks URLs
    const portals = Array.isArray(criteria.portals) && criteria.portals.length > 0
      ? criteria.portals
      : DEFAULT_CRITERIA.portals;

    const promptBatches = [
      {
        label: 'BMW Série 3 Touring xDrive (G21 — 320i / 330i / M340i)',
        focus: 'BMW Série 3 Touring (G21) ou Berline (G20 >= 480 L) : 320i xDrive, 330i xDrive, M340i xDrive Essence (moteurs B48 / B58, coffre >= 470 L)',
        domains: ['autoscout24.ch', 'autolina.ch', 'comparis.ch', 'emilfrey.ch', 'bmw.ch'],
      },
      {
        label: 'BMW Série 5 Touring xDrive (G31 — 520i / 530i / 540i)',
        focus: 'BMW Série 5 Touring (G31) ou Berline (G30 >= 530 L) : 520i xDrive, 530i xDrive, 540i xDrive Essence / Mild-Hybrid 48V (moteurs B48 / B58, coffre >= 470 L)',
        domains: ['autoscout24.ch', 'autolina.ch', 'comparis.ch', 'emilfrey.ch', 'bmw.ch'],
      },
      {
        label: 'BMW Série 3 & 5 (Tutti, Anibis, Ricardo & concessions BMW CH)',
        focus: 'BMW 320i / 330i / 340i / 520i / 530i / 540i xDrive Touring ou Berline Essence (2019+, <= 35000 CHF, <= 110000 km) sur Tutti, Anibis, Ricardo, Autolina et concessions suisses',
        domains: ['tutti.ch', 'anibis.ch', 'ricardo.ch', 'autolina.ch', 'emilfrey.ch'],
      },
    ];

    const searchReports = [];
    const groundedUrlMap = new Map();
    const allGroundedEntries = [];
    const batchErrors = [];
    let modelUsed = null;
    let totalSearchQueries = 0;

    await runWithConcurrency(promptBatches, 3, async (batch) => {
      try {
        const { text, groundingChunks, webSearchQueries, model } = await callGeminiGrounded(
          buildNaturalSearchPrompt(criteria, batch)
        );
        modelUsed = model;
        totalSearchQueries += webSearchQueries.length;
        const groundedListings = await extractGroundedListingsFromChunks(groundingChunks);
        for (const g of groundedListings) {
          groundedUrlMap.set(canonicalListingKey(g.url, {}), g.url);
          allGroundedEntries.push(g);
        }
        if (text && text.trim()) {
          searchReports.push(`### ${batch.label}\n${text.trim()}`);
        }
        console.log(
          `[car-sync] Search "${batch.label}" (${model}): queries=${webSearchQueries.length}, chunks=${groundingChunks.length}, groundedValidUrls=${groundedListings.length}`
        );
      } catch (err) {
        console.error(`Gemini discovery batch (${batch.label}) failed:`, err);
        batchErrors.push(err);
      }
    });

    if (batchErrors.length === promptBatches.length && batchErrors.length > 0) {
      throw batchErrors[0];
    }

    let discoveredRaw = [];
    if (searchReports.length > 0) {
      const { text: structuredText, model: fmtModel } = await callGemini({
        prompt: buildStructurePrompt(criteria, searchReports, allGroundedEntries),
        useSearch: false,
        preferLite: true,
        thinkingLevel: 'minimal',
      });
      discoveredRaw = extractJsonArray(structuredText);
      console.log(
        `[car-sync] Structured (${fmtModel}): parsed=${discoveredRaw.length}, totalSearchQueries=${totalSearchQueries}, groundedPool=${groundedUrlMap.size}`
      );
    }

    // 4. Validate, deduplicate, anchor to real groundingChunks URLs, and extract cover photos
    const normalizedCandidates = [];
    const seenIds = new Set();
    const usedGroundedUrls = new Set();
    const dropReasons = {};

    const matchGroundedUrlByTokens = (item) => {
      const brandToken = String(item.brand || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const modelTokens = String(item.model || '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 2);
      for (const g of allGroundedEntries) {
        if (usedGroundedUrls.has(g.url)) continue;
        const hay = `${g.url} ${g.title}`.toLowerCase();
        if (brandToken && !hay.includes(brandToken.slice(0, 4))) continue;
        if (modelTokens.some((t) => hay.includes(t))) {
          return g.url;
        }
      }
      return null;
    };

    for (const raw of discoveredRaw) {
      const { item, reason } = normalizeListing(raw, criteria, now);
      if (!item) {
        const key = String(reason || 'unknown').split(':')[0];
        dropReasons[key] = (dropReasons[key] || 0) + 1;
        continue;
      }
      const canonKey = canonicalListingKey(item.url, item);
      const groundedUrl =
        groundedUrlMap.get(canonKey) || matchGroundedUrlByTokens(item) || null;
      if (groundedUrl) usedGroundedUrls.add(groundedUrl);
      const effectiveUrl = groundedUrl || item.url;
      const id = makeListingId(effectiveUrl, item);
      if (seenIds.has(id)) {
        dropReasons.duplicate = (dropReasons.duplicate || 0) + 1;
        continue;
      }
      seenIds.add(id);
      normalizedCandidates.push({
        id,
        ...item,
        url: effectiveUrl,
        groundedVerified: Boolean(groundedUrl),
      });
    }

    console.log(
      `[car-sync] Raw=${discoveredRaw.length}, Valid=${normalizedCandidates.length}, GroundedPool=${groundedUrlMap.size}, Dropped=${JSON.stringify(dropReasons)}`
    );

    let photosFound = 0;
    let soldSkipped = 0;
    let mismatchSkipped = 0;
    let unverifiedBlockedSkipped = 0;
    const enriched = await runWithConcurrency(normalizedCandidates, 5, async (item) => {
      const preview = await extractListingImage(item.url, { expectedBrand: item.brand });
      if (preview.likelySold || preview.invalidFinalUrl) {
        soldSkipped += 1;
        return null; // Don't add a listing that 404s, redirects to search, or says sold
      }
      // Accept if: (a) server verified HTTP 200 live, OR (b) URL came verbatim from a real Google Search groundingChunk
      if (!preview.ok || preview.blocked) {
        if (!item.groundedVerified) {
          unverifiedBlockedSkipped += 1;
          console.log(
            `[car-sync] Skipped ungrounded 403/hallucinated (HTTP ${preview.status}): ${item.url}`
          );
          return null;
        }
        console.log(
          `[car-sync] Kept REAL Google-grounded URL (portal HTTP ${preview.status}): ${item.url}`
        );
      }
      if (preview.ok && preview.brandMatches === false) {
        mismatchSkipped += 1;
        console.log(
          `[car-sync] Skipped brand mismatch: expected=${item.brand}, title="${preview.title}", url=${preview.finalUrl}`
        );
        return null;
      }
      const canonicalUrl =
        preview.finalUrl && isSafePublicHttpUrl(preview.finalUrl) && !isGenericSearchUrl(preview.finalUrl)
          ? preview.finalUrl
          : item.url;
      const finalCheck = validateIndividualListingUrl(canonicalUrl);
      if (!finalCheck.valid) {
        soldSkipped += 1;
        return null;
      }
      const finalId = makeListingId(canonicalUrl, item);
      const prev = existingById.get(finalId) || existingById.get(item.id);
      let finalImage = preview.image || prev?.image || null;
      if (!finalImage && item.image && (await verifyDirectImageUrl(item.image))) {
        finalImage = item.image;
      }
      if (!finalImage) {
        finalImage = await fetchWikimediaCarPhoto(item);
      }
      if (finalImage) photosFound += 1;
      return {
        ...item,
        id: finalId,
        url: canonicalUrl,
        sourcePortal: detectSourcePortal(canonicalUrl, item.sourcePortal),
        sourceType: prev?.sourceType || 'gemini-search',
        verifiedLive: Boolean(preview.ok || item.groundedVerified),
        groundedVerified: Boolean(item.groundedVerified || prev?.groundedVerified),
        image: finalImage,
        createdAt: prev?.createdAt || now,
      };
    });

    console.log(
      `[car-sync] Enriched=${enriched.filter(Boolean).length}, PhotosFound=${photosFound}, SoldSkipped=${soldSkipped}, MismatchSkipped=${mismatchSkipped}, UnverifiedBlockedSkipped=${unverifiedBlockedSkipped}`
    );

    let addedCount = 0;
    let updatedCount = 0;
    const touchedIds = new Set();

    for (const item of enriched) {
      if (!item) continue;
      const existed = existingById.has(item.id);
      touchedIds.add(item.id);
      await listingsCol.doc(item.id).set(item, { merge: true });
      if (existed) {
        updatedCount += 1;
      } else {
        addedCount += 1;
      }
    }

    // 5. Verify existing active listings for invalid URLs, brand mismatch, outdated/sold status & backfill missing photos
    const votesSnap = await db.collection('rooms').doc(roomCode).collection('votes').get();
    const likedCarIds = new Set();
    votesSnap.forEach((d) => {
      const v = d.data();
      if (v?.value === 'like' && v?.carId) likedCarIds.add(v.carId);
    });

    const activeExisting = [...existingById.values()].filter(
      (c) => c.status !== 'outdated' && !touchedIds.has(c.id)
    );

    let outdatedCount = 0;
    let deletedInvalidCount = 0;
    const staleForGeminiCheck = [];

    await runWithConcurrency(activeExisting.slice(0, 80), 6, async (car) => {
      const urlCheck = validateIndividualListingUrl(car.url);
      const criteriaCheck = normalizeListing(car, criteria, now);

      if (!urlCheck.valid || !criteriaCheck.item) {
        const reason = !urlCheck.valid
          ? `Lien non pertinent (${urlCheck.reason})`
          : `Hors critères (${criteriaCheck.reason})`;
        if (likedCarIds.has(car.id)) {
          outdatedCount += 1;
          await listingsCol.doc(car.id).set(
            { status: 'outdated', outdatedAt: now, outdatedReason: reason },
            { merge: true }
          );
        } else {
          deletedInvalidCount += 1;
          await listingsCol.doc(car.id).delete();
        }
        console.log(`[car-sync] Purged invalid: ${car.id} reason=${reason} url=${car.url}`);
        return;
      }

      const check = await extractListingImage(car.url, { expectedBrand: car.brand });
      const isUnverifiedAiBlocked =
        check.blocked && car.sourceType !== 'email-alert' && car.verifiedLive !== true;
      if (
        isUnverifiedAiBlocked ||
        check.likelySold ||
        check.invalidFinalUrl ||
        (check.ok && check.brandMatches === false)
      ) {
        const reason = isUnverifiedAiBlocked
          ? 'Annonce IA non vérifiable (portail bloqué — utilisez les alertes email)'
          : check.ok && check.brandMatches === false
            ? 'Lien ne correspond pas à ce véhicule'
            : check.status === 404 || check.status === 410
              ? `Annonce supprimée (HTTP ${check.status})`
              : 'Annonce indiquée vendue ou indisponible sur le site';
        if (likedCarIds.has(car.id)) {
          outdatedCount += 1;
          await listingsCol.doc(car.id).set(
            { status: 'outdated', outdatedAt: now, outdatedReason: reason },
            { merge: true }
          );
        } else {
          deletedInvalidCount += 1;
          await listingsCol.doc(car.id).delete();
        }
        console.log(`[car-sync] Removed sold/unverified: ${car.id} reason=${reason} url=${car.url}`);
        return;
      }

      if (check.ok && check.image && !car.image) {
        await listingsCol.doc(car.id).set(
          { image: check.image, lastCheckedAt: now },
          { merge: true }
        );
        return;
      }

      // If portal blocked direct HTTP check and listing hasn't been seen in 5+ days, verify via Gemini Search
      const ageMs = now - (car.lastSeenAt || car.createdAt || 0);
      if (check.blocked && ageMs > 5 * 24 * 60 * 60 * 1000) {
        staleForGeminiCheck.push(car);
      }
    });

    if (staleForGeminiCheck.length > 0) {
      try {
        const { text } = await callGeminiGrounded(
          buildStatusCheckPrompt(staleForGeminiCheck.slice(0, 12))
        );
        const statuses = extractJsonArray(text);
        for (const s of statuses) {
          if (s?.id && s.status === 'outdated' && existingById.has(s.id)) {
            outdatedCount += 1;
            await listingsCol.doc(s.id).set(
              {
                status: 'outdated',
                outdatedAt: now,
                outdatedReason: String(s.reason || 'Annonce vendue ou retirée').trim(),
              },
              { merge: true }
            );
          }
        }
      } catch (err) {
        console.error('Stale listing Gemini verification failed:', err);
      }
    }

    // 5b. Backfill verified photos for any active listing currently missing an image
    const missingPhotoCars = [];
    const postCheckSnap = await listingsCol.get();
    postCheckSnap.forEach((d) => {
      const data = { id: d.id, ...d.data() };
      if (data.status !== 'outdated' && !data.image) {
        missingPhotoCars.push(data);
      }
    });

    if (missingPhotoCars.length > 0) {
      let backfilled = 0;
      await runWithConcurrency(missingPhotoCars.slice(0, 25), 5, async (car) => {
        const photoUrl = await fetchWikimediaCarPhoto(car);
        if (photoUrl) {
          await listingsCol.doc(car.id).set(
            { image: photoUrl, photoUpdatedAt: now },
            { merge: true }
          );
          backfilled += 1;
        }
      });
      console.log(
        `[car-sync] Photo backfill: missing=${missingPhotoCars.length}, backfilled=${backfilled}`
      );
    }

    // Recompute active count
    const finalSnap = await listingsCol.get();
    let totalActive = 0;
    let totalOutdated = 0;
    finalSnap.forEach((d) => {
      if (d.data()?.status === 'outdated') totalOutdated += 1;
      else totalActive += 1;
    });

    const summary = {
      lastSyncAt: now,
      lastExecutionId: executionId || null,
      trigger,
      requestedBy: requestedBy || null,
      modelUsed,
      addedCount,
      updatedCount,
      outdatedCount,
      deletedInvalidCount,
      totalActive,
      totalOutdated,
      portalsSearched: portals,
      error: null,
    };

    await metaRef.doc('syncStatus').set(summary, { merge: true });

    const durationMs = performance.now() - startedAt;
    metric('car_sync.runs', 1, { outcome: 'success', trigger });
    metric('car_sync.duration_ms', durationMs, { trigger });
    metric('car_sync.listings_added', addedCount, { trigger });
    metric('car_sync.listings_outdated', outdatedCount, { trigger });

    return { ok: true, roomCode, ...summary };
  } catch (err) {
    console.error('runCarSync failed:', err);
    const durationMs = performance.now() - startedAt;
    metric('car_sync.runs', 1, { outcome: 'error', trigger });
    metric('car_sync.duration_ms', durationMs, { trigger });

    try {
      await metaRef.doc('syncStatus').set(
        {
          lastAttemptAt: now,
          trigger,
          error: err.message || 'Sync error',
        },
        { merge: true }
      );
    } catch {
      // Ignore secondary Firestore write failure
    }
    throw err;
  }
}

export async function auditAndCleanListings({ roomCode: rawRoomCode } = {}) {
  const startedAt = performance.now();
  const now = Date.now();
  const roomCode = sanitizeRoomCode(rawRoomCode || process.env.SYNC_ROOM_CODE);
  const db = getAdminDb();

  const roomRef = db.collection('rooms').doc(roomCode);
  const metaRef = roomRef.collection('meta');
  const listingsCol = roomRef.collection('listings');

  const [criteriaSnap, listingsSnap, votesSnap] = await Promise.all([
    metaRef.doc('criteria').get(),
    listingsCol.get(),
    roomRef.collection('votes').get(),
  ]);

  const rawAuditCriteria = criteriaSnap.exists ? criteriaSnap.data() : {};
  const shouldAuditMigrate =
    criteriaSnap.exists &&
    !rawAuditCriteria.userEdited &&
    Number(rawAuditCriteria.criteriaVersion || 0) < CRITERIA_VERSION;
  const criteria = shouldAuditMigrate
    ? { ...DEFAULT_CRITERIA }
    : { ...DEFAULT_CRITERIA, ...rawAuditCriteria };
  if (shouldAuditMigrate) {
    await metaRef.doc('criteria').set({ ...criteria, updatedAt: now });
  }

  const likedCarIds = new Set();
  votesSnap.forEach((d) => {
    const v = d.data();
    if (v?.value === 'like' && v?.carId) likedCarIds.add(v.carId);
  });

  const allListings = [];
  listingsSnap.forEach((d) => allListings.push({ id: d.id, ...d.data() }));

  let kept = 0;
  let deletedInvalid = 0;
  let markedOutdated = 0;
  let blockedUnverified = 0;
  const reasonCounts = {};
  const seenCanonicalKeys = new Set();

  await runWithConcurrency(allListings, 6, async (car) => {
    const urlCheck = validateIndividualListingUrl(car.url);
    const criteriaCheck = normalizeListing(car, criteria, now);

    const recordRemoval = async (reasonKey, reasonLabel) => {
      reasonCounts[reasonKey] = (reasonCounts[reasonKey] || 0) + 1;
      console.log(
        `[audit] REMOVED id=${car.id} brand=${car.brand} reason=${reasonKey} url=${car.url}`
      );
      if (likedCarIds.has(car.id)) {
        markedOutdated += 1;
        await listingsCol.doc(car.id).set(
          { status: 'outdated', outdatedAt: now, outdatedReason: reasonLabel },
          { merge: true }
        );
      } else {
        deletedInvalid += 1;
        await listingsCol.doc(car.id).delete();
      }
    };

    if (!urlCheck.valid) {
      await recordRemoval(urlCheck.reason.split(':')[0], `Lien non pertinent (${urlCheck.reason})`);
      return;
    }

    if (!criteriaCheck.item) {
      await recordRemoval(criteriaCheck.reason.split(':')[0], `Hors critères (${criteriaCheck.reason})`);
      return;
    }

    // Deduplicate same listing saved under /fr/d/ and /de/d/ or Skoda vs Škoda
    const canonKey = canonicalListingKey(car.url, car);
    if (seenCanonicalKeys.has(canonKey)) {
      await recordRemoval('duplicate_listing', 'Doublon supprimé');
      return;
    }
    seenCanonicalKeys.add(canonKey);

    const check = await extractListingImage(car.url, { expectedBrand: car.brand });

    if (check.likelySold || check.invalidFinalUrl) {
      await recordRemoval(
        check.invalidFinalUrl ? 'redirected_non_listing' : `sold_http_${check.status || 200}`,
        check.status === 404 || check.status === 410
          ? `Annonce supprimée (HTTP ${check.status})`
          : 'Annonce vendue ou expirée'
      );
      return;
    }

    if (check.ok && check.brandMatches === false) {
      await recordRemoval('brand_mismatch', `Page ne correspond pas (${check.title || 'autre véhicule'})`);
      return;
    }

    // Purge unverified Gemini Search listings blocked by portal 403 (keeps real email-alert listings!)
    if (check.blocked) {
      if (car.sourceType !== 'email-alert' && car.verifiedLive !== true) {
        await recordRemoval(
          'unverified_ai_403',
          'Lien IA non vérifiable (remplacé par vos alertes email officielles)'
        );
        return;
      }
      blockedUnverified += 1;
      console.log(
        `[audit] KEPT email-alert (portal HTTP ${check.status}) id=${car.id} url=${car.url}`
      );
    } else {
      console.log(
        `[audit] KEPT live (HTTP ${check.status}, photo=${Boolean(check.image || car.image)}) id=${car.id} url=${check.finalUrl}`
      );
    }

    const updates = { lastCheckedAt: now };
    if (check.ok) updates.verifiedLive = true;
    let resolvedPhoto = check.ok && check.image ? check.image : car.image || null;
    if (resolvedPhoto && !check.ok) {
      // Verify existing stored photo still loads; replace if broken
      const okImg = await verifyDirectImageUrl(resolvedPhoto);
      if (!okImg) resolvedPhoto = null;
    }
    if (!resolvedPhoto) {
      resolvedPhoto = await fetchWikimediaCarPhoto(car);
    }
    if (resolvedPhoto && resolvedPhoto !== car.image) {
      updates.image = resolvedPhoto;
    }
    if (
      check.finalUrl &&
      check.finalUrl !== car.url &&
      validateIndividualListingUrl(check.finalUrl).valid
    ) {
      updates.url = check.finalUrl;
      updates.sourcePortal = detectSourcePortal(check.finalUrl, car.sourcePortal);
    }
    if (Object.keys(updates).length > 0) {
      await listingsCol.doc(car.id).set(updates, { merge: true });
    }
    kept += 1;
  });

  const summary = {
    ok: true,
    roomCode,
    checked: allListings.length,
    kept,
    deletedInvalid,
    markedOutdated,
    blockedUnverified,
    reasonCounts,
  };

  await metaRef.doc('syncStatus').set(
    {
      lastAuditAt: now,
      totalActive: kept,
    },
    { merge: true }
  );

  metric('listings_audit.runs', 1, { outcome: 'success' });
  metric('listings_audit.removed', deletedInvalid + markedOutdated);
  metric('listings_audit.duration_ms', performance.now() - startedAt);

  console.log('[audit] Summary:', JSON.stringify(summary));
  return summary;
}
