import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { DEFAULT_CRITERIA, sanitizeRoomCode } from './criteria.js';
import { getAdminDb } from './firebaseAdmin.js';
import {
  extractListingImage,
  isGenericSearchUrl,
  isSafePublicHttpUrl,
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

function detectSourcePortal(url, fallback) {
  if (fallback && typeof fallback === 'string' && fallback.trim()) return fallback.trim();
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host.includes('autoscout24')) return 'AutoScout24.ch';
    if (host.includes('comparis')) return 'Comparis.ch';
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

function makeListingId(url, car) {
  const key = (url || `${car.brand}-${car.model}-${car.year}-${car.price}-${car.location}`)
    .toLowerCase()
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
  const brandSlug = String(car.brand || 'car')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 14);
  return `sync-${brandSlug}-${hash}`;
}

function extractJsonArray(text) {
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
          !/embedding|imagen|veo|tts|audio|live|aqa/i.test(m.name)
      )
      .map((m) => m.name.replace(/^models\//, ''));

    // Prefer newest flash models first, then other gemini models
    models.sort((a, b) => {
      const aFlash = /flash/i.test(a) ? 1 : 0;
      const bFlash = /flash/i.test(b) ? 1 : 0;
      if (aFlash !== bFlash) return bFlash - aFlash;
      return b.localeCompare(a);
    });
    return models.slice(0, 6);
  } catch {
    return [];
  }
}

async function callGeminiGrounded(prompt) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set in Vercel Environment Variables.');
  }

  const initialModels = [
    process.env.GEMINI_MODEL?.trim(),
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash-preview',
    'gemini-3.5-flash-preview',
    'gemini-3-flash-preview',
  ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let lastError = null;
  const startedAt = performance.now();

  const tryModels = async (modelList) => {
    for (const model of modelList) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 0.2,
            },
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const msg = data?.error?.message || `HTTP ${res.status}`;
          console.warn(`[car-sync] Model ${model} rejected (${res.status}): ${msg}`);
          lastError = new Error(`Gemini (${model}) failed: ${msg}`);
          if (
            res.status === 404 ||
            res.status === 400 ||
            /no longer available|not found|deprecated|not supported/i.test(msg)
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
        const groundingChunks = candidate?.groundingMetadata?.groundingChunks || [];

        metric('car_sync.gemini_duration_ms', performance.now() - startedAt, {
          outcome: 'success',
        });
        return { text, groundingChunks, model };
      } catch (err) {
        if (err === lastError) throw err;
        lastError = err;
      }
    }
    return null;
  };

  const firstAttempt = await tryModels(initialModels);
  if (firstAttempt) return firstAttempt;

  // Dynamic model discovery fallback if none of the initial IDs matched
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

function buildDiscoveryPrompt(criteria, portalGroupLabel, portalDomains, existingUrls) {
  const today = new Date().toISOString().slice(0, 10);
  const existingNote =
    existingUrls.length > 0
      ? `\nÉvite de répéter ces URLs déjà enregistrées (cherche de nouvelles annonces fraîches si possible) :\n${existingUrls.slice(0, 20).join('\n')}\n`
      : '';

  return `Tu es un chasseur automobile expert en Suisse. Aujourd'hui nous sommes le ${today}.
Utilise Google Search pour trouver entre 6 et 10 VRAIES annonces automobiles actuellement en ligne en Suisse sur ces sites (${portalGroupLabel}) : ${portalDomains.join(', ')}.

CRITÈRES STRICTS (tous obligatoires) :
- Volume de coffre : AU MOINS ${criteria.minTrunkLiters} litres (break / touring / avant / combi / shooting brake / grand SUV / liftback spacieux avec >= ${criteria.minTrunkLiters} L de coffre réel).
- Transmission : ${(criteria.drivetrains || ['4x4', 'Traction']).join(' ou ')} (PAS de propulsion pure).
- Carburant : ${criteria.fuel} (essence ou mild-hybrid essence, PAS diesel, PAS 100% électrique).
- Prix : MAXIMUM CHF ${criteria.maxPrice}.
- Kilométrage : MAXIMUM ${criteria.maxKm} km.
- Année : ${criteria.minYear} ou plus récente.
- Localisation : ${criteria.locationScope} — indique le temps de trajet estimé en voiture depuis ${criteria.originCity} (ex: "~45 min de Lausanne", "~1h40 de Lausanne") ainsi que driveMinutesFromLausanne (entier en minutes).
- Qualité & fiabilité moteur long terme : ${criteria.qualityNotes}

RÈGLES STRICTES SUR LES URLs ET DONNÉES :
1. Chaque entrée DOIT provenir d'une vraie annonce individuelle trouvée dans les résultats Google Search (avec son URL directe d'annonce — JAMAIS une page de résultats de recherche générique comme /fr/s/... ou /marktplatz/bmw/330).
2. Ne fabrique JAMAIS d'annonce ni d'URL. Si tu ne trouves que 3 ou 4 vraies annonces valides sur ces portails, ne renvoie que celles-là.
3. Si une URL d'image directe de la voiture est visible dans les résultats, mets-la dans "image" (sinon null).
4. Donne une vraie note de fiabilité moteur (reliability: 0-100) et une note concise en français (reliabilityNote) basée sur le code moteur réel du modèle.
${existingNote}
Réponds UNIQUEMENT avec un bloc JSON valide (un tableau d'objets) sans texte hors du JSON :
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
    "highlights": ["Coffre 500L", "4x4 xDrive", "Pack M Sport", "Moteur B48"],
    "url": "https://www.autoscout24.ch/fr/d/...",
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

function normalizeListing(raw, criteria, now) {
  if (!raw || typeof raw !== 'object') return null;

  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!isSafePublicHttpUrl(url) || isGenericSearchUrl(url)) return null;

  const brand = String(raw.brand || '').trim();
  const model = String(raw.model || '').trim();
  if (!brand || !model) return null;

  const year = Number(raw.year);
  const price = Number(String(raw.price || '').replace(/[^\d.]/g, ''));
  const km = Number(String(raw.km || '').replace(/[^\d.]/g, ''));
  const trunkLiters = Number(String(raw.trunkLiters || '').replace(/[^\d.]/g, '')) || 500;
  const power = Number(String(raw.power || '').replace(/[^\d.]/g, '')) || 0;
  const reliability = Math.max(0, Math.min(100, Number(raw.reliability) || 88));

  if (!Number.isFinite(year) || year < criteria.minYear || year > new Date().getFullYear() + 1) {
    return null;
  }
  if (!Number.isFinite(price) || price < 5000 || price > criteria.maxPrice) {
    return null;
  }
  if (!Number.isFinite(km) || km < 0 || km > criteria.maxKm) {
    return null;
  }
  if (trunkLiters < criteria.minTrunkLiters) {
    return null;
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
    // 1. Load criteria (Firestore overrides DEFAULT_CRITERIA)
    const criteriaSnap = await metaRef.doc('criteria').get();
    const criteria = {
      ...DEFAULT_CRITERIA,
      ...(criteriaSnap.exists ? criteriaSnap.data() : {}),
    };

    // Ensure criteria doc exists so the UI can display & edit it
    if (!criteriaSnap.exists) {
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

    // 3. Discover fresh Swiss listings across 2 complementary portal batches
    const portals = Array.isArray(criteria.portals) && criteria.portals.length > 0
      ? criteria.portals
      : DEFAULT_CRITERIA.portals;
    const batch1Portals = portals.slice(0, Math.ceil(portals.length / 2));
    const batch2Portals = portals.slice(Math.ceil(portals.length / 2));

    const promptBatches = [
      {
        label: 'Grands portails suisses',
        domains: batch1Portals.length > 0 ? batch1Portals : ['autoscout24.ch', 'comparis.ch', 'carforyou.ch'],
      },
    ];
    if (batch2Portals.length > 0) {
      promptBatches.push({
        label: 'Petites annonces & grands groupes suisses',
        domains: batch2Portals,
      });
    }

    const discoveredRaw = [];
    const batchErrors = [];
    let modelUsed = null;
    for (const batch of promptBatches) {
      try {
        const { text, model } = await callGeminiGrounded(
          buildDiscoveryPrompt(criteria, batch.label, batch.domains, existingUrls)
        );
        modelUsed = model;
        const parsed = extractJsonArray(text);
        console.log(
          `[car-sync] Batch "${batch.label}" (${model}): parsed ${parsed.length} raw candidates`
        );
        discoveredRaw.push(...parsed);
      } catch (err) {
        console.error(`Gemini discovery batch (${batch.label}) failed:`, err);
        batchErrors.push(err);
      }
    }

    if (batchErrors.length === promptBatches.length && batchErrors.length > 0) {
      throw batchErrors[0];
    }

    // 4. Validate, deduplicate, and extract real cover photos from listing sites
    const normalizedCandidates = [];
    const seenIds = new Set();

    for (const raw of discoveredRaw) {
      const item = normalizeListing(raw, criteria, now);
      if (!item) continue;
      const id = makeListingId(item.url, item);
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      normalizedCandidates.push({ id, ...item });
    }

    const enriched = await runWithConcurrency(normalizedCandidates, 4, async (item) => {
      const preview = await extractListingImage(item.url);
      if (preview.likelySold) {
        return null; // Don't add a listing that already 404s or says sold
      }
      const canonicalUrl =
        preview.finalUrl && isSafePublicHttpUrl(preview.finalUrl) && !isGenericSearchUrl(preview.finalUrl)
          ? preview.finalUrl
          : item.url;
      const finalId = makeListingId(canonicalUrl, item);
      const prev = existingById.get(finalId) || existingById.get(item.id);
      return {
        ...item,
        id: finalId,
        url: canonicalUrl,
        sourcePortal: detectSourcePortal(canonicalUrl, item.sourcePortal),
        image: preview.image || item.image || prev?.image || null,
        createdAt: prev?.createdAt || now,
      };
    });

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

    // 5. Verify existing active listings for outdated/sold status & backfill missing photos
    const activeExisting = [...existingById.values()].filter(
      (c) => c.status !== 'outdated' && !touchedIds.has(c.id) && isSafePublicHttpUrl(c.url)
    );

    let outdatedCount = 0;
    const staleForGeminiCheck = [];

    await runWithConcurrency(activeExisting.slice(0, 30), 5, async (car) => {
      const check = await extractListingImage(car.url);
      if (check.likelySold) {
        outdatedCount += 1;
        await listingsCol.doc(car.id).set(
          {
            status: 'outdated',
            outdatedAt: now,
            outdatedReason:
              check.status === 404 || check.status === 410
                ? `Annonce supprimée (HTTP ${check.status})`
                : 'Annonce indiquée vendue ou expirée',
          },
          { merge: true }
        );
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
