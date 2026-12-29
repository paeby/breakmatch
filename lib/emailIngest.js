import { metric } from '@vercel/functions';
import { DEFAULT_CRITERIA, DEFAULT_ROOM_CODE, sanitizeRoomCode } from './criteria.js';
import { getAdminDb } from './firebaseAdmin.js';
import {
  extractListingImage,
  fetchWikimediaCarPhoto,
  isGenericSearchUrl,
  isSafePublicHttpUrl,
} from './photoExtractor.js';
import {
  callGemini,
  detectSourcePortal,
  extractJsonArray,
  makeListingId,
  normalizeListing,
} from './syncCars.js';

const IGNORED_LINK_PATTERNS = [
  /unsubscribe|desabon|abmeld|opt[-_]?out|preferences|settings|privacy|datenschutz|confidentialite|impressum|legal|terms|agb|contact|help|support|faq|feedback/i,
  /facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|tiktok\.com|apps\.apple\.com|play\.google\.com/i,
  /^mailto:|^tel:/i,
];

const IGNORED_EMAIL_IMG_PATTERNS = [
  /logo|icon|badge|pixel|track|open\.gif|spacer|divider|social|facebook|instagram|twitter|linkedin|youtube|app-store|google-play|\.svg(\?|$)|\.gif(\?|$)/i,
];

function decodeHtml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function extractEmailArtifacts(html, text) {
  const safeHtml = String(html || '').slice(0, 300000);
  const links = [];
  const seenLinks = new Set();
  const images = [];
  const seenImages = new Set();

  if (safeHtml) {
    const aRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = aRegex.exec(safeHtml)) !== null) {
      const href = decodeHtml(match[1]).trim();
      if (!isSafePublicHttpUrl(href)) continue;
      if (IGNORED_LINK_PATTERNS.some((re) => re.test(href))) continue;
      if (seenLinks.has(href)) continue;
      seenLinks.add(href);
      const label = decodeHtml(match[2].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);
      links.push({ url: href, label });
      if (links.length >= 45) break;
    }

    const imgRegex = /<img\b[^>]*src=["']([^"']+)["'][^>]*>/gi;
    while ((match = imgRegex.exec(safeHtml)) !== null) {
      const src = decodeHtml(match[1]).trim();
      if (!isSafePublicHttpUrl(src)) continue;
      if (IGNORED_EMAIL_IMG_PATTERNS.some((re) => re.test(src))) continue;
      if (seenImages.has(src)) continue;
      seenImages.add(src);
      const altMatch = match[0].match(/alt=["']([^"']*)["']/i);
      const alt = altMatch ? decodeHtml(altMatch[1]).trim().slice(0, 120) : '';
      images.push({ src, alt });
      if (images.length >= 45) break;
    }
  }

  // Also grab raw URLs from plain text (useful when user pastes plain text in the UI)
  const plainText = String(text || '').trim();
  const urlRegex = /https?:\/\/[^\s<>"')]+/gi;
  let urlMatch;
  while ((urlMatch = urlRegex.exec(plainText)) !== null) {
    const href = urlMatch[0].replace(/[.,;!?]+$/, '');
    if (!isSafePublicHttpUrl(href)) continue;
    if (IGNORED_LINK_PATTERNS.some((re) => re.test(href))) continue;
    if (seenLinks.has(href)) continue;
    seenLinks.add(href);
    links.push({ url: href, label: '' });
    if (links.length >= 45) break;
  }

  // Build readable stripped text from HTML if plain text is empty/short
  let cleanedText = plainText;
  if (cleanedText.length < 150 && safeHtml) {
    cleanedText = decodeHtml(
      safeHtml
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return {
    cleanedText: cleanedText.slice(0, 18000),
    links,
    images,
  };
}

function buildEmailExtractionPrompt({ subject, from, cleanedText, links, images, criteria }) {
  return `Tu es un assistant expert en achat automobile en Suisse.
Voici un email d'alerte provenant d'un portail suisse (AutoScout24, Comparis, Autolina, Tutti, Anibis, Ricardo, AMAG, Emil Frey, etc.).

EXPÉDITEUR : ${from || 'Inconnu'}
OBJET : ${subject || '(sans objet)'}

TEXTE DE L'EMAIL :
${cleanedText || '(vide)'}

LIENS EXTRAITS DE L'EMAIL :
${links.length > 0 ? JSON.stringify(links, null, 2) : '[]'}

IMAGES EXTRAITES DE L'EMAIL :
${images.length > 0 ? JSON.stringify(images, null, 2) : '[]'}

CRITÈRES DE FILTRAGE STRICTS :
- Coffre minimum : ${criteria.minTrunkLiters} L (estime le volume réel du coffre du modèle exact ; exclut les citadines/berlines < ${criteria.minTrunkLiters} L).
- Carburant : ${criteria.fuel} (EXCLUT les diesels TDI/CDI/dCi/320d/etc. et les 100% électriques).
- Transmission : ${(criteria.drivetrains || ['4x4', 'Traction']).join(' ou ')} (EXCLUT les propulsions pures).
- Prix maximum : CHF ${criteria.maxPrice}.
- Kilométrage maximum : ${criteria.maxKm} km.
- Année minimum : ${criteria.minYear}.
- Qualité & fiabilité moteur long terme : ${criteria.qualityNotes}
- Temps de trajet : calcule le temps estimé en voiture depuis ${criteria.originCity} (ex: "~55 min de Lausanne") + driveMinutesFromLausanne.

CONSIGNES :
1. Extrais TOUTES les voitures individuelles présentes dans cet email qui respectent les critères ci-dessus.
2. Associe à chaque voiture son URL exacte tirée de "LIENS EXTRAITS" (ne jamais inventer d'URL) et sa vraie photo tirée de "IMAGES EXTRAITES" si disponible (sinon null).
3. Évalue la fiabilité moteur long terme (reliability: 0-100) et écris une courte reliabilityNote en français.
4. Si aucune voiture dans l'email ne respecte les critères, renvoie [].

Réponds UNIQUEMENT avec un bloc JSON valide (tableau d'objets) :
\`\`\`json
[
  {
    "brand": "BMW",
    "model": "330i xDrive Touring M Sport (G21)",
    "year": 2021,
    "price": 31500,
    "km": 72000,
    "power": 258,
    "trunkLiters": 500,
    "engine": "B48 2.0T (4 cyl.)",
    "fuel": "Essence",
    "transmission": "Automatique",
    "drivetrain": "4x4 (xDrive)",
    "colorName": "Noir",
    "colorHex": "#18181B",
    "location": "3018 Berne (BE)",
    "driveTimeFromLausanne": "~1h10 de Lausanne",
    "driveMinutesFromLausanne": 70,
    "garage": "Nom du garage",
    "sourcePortal": "AutoScout24.ch",
    "reliability": 92,
    "reliabilityNote": "Bloc B48 fiable + boîte ZF8 robuste.",
    "highlights": ["Alerte directe", "Coffre 500 L", "4x4 xDrive"],
    "url": "https://...",
    "image": "https://..."
  }
]
\`\`\``;
}

export async function ingestAlertEmail({
  subject = '',
  from = '',
  html = '',
  text = '',
  roomCode: rawRoomCode,
  source = 'webhook',
} = {}) {
  const startedAt = performance.now();
  const now = Date.now();
  const roomCode = sanitizeRoomCode(rawRoomCode || process.env.SYNC_ROOM_CODE || DEFAULT_ROOM_CODE);
  const db = getAdminDb();

  const metaRef = db.collection('rooms').doc(roomCode).collection('meta');
  const listingsCol = db.collection('rooms').doc(roomCode).collection('listings');

  try {
    const criteriaSnap = await metaRef.doc('criteria').get();
    const rawCriteria = criteriaSnap.exists ? criteriaSnap.data() : {};
    const migrated =
      criteriaSnap.exists && !rawCriteria.userEdited && Number(rawCriteria.minTrunkLiters) === 500
        ? { minTrunkLiters: DEFAULT_CRITERIA.minTrunkLiters }
        : {};
    const criteria = {
      ...DEFAULT_CRITERIA,
      ...rawCriteria,
      ...migrated,
    };

    const artifacts = extractEmailArtifacts(html, text);
    if (!artifacts.cleanedText && artifacts.links.length === 0) {
      return {
        ok: true,
        roomCode,
        extractedCount: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        message: 'Email vide ou sans contenu exploitable.',
      };
    }

    const { text: geminiText, model } = await callGemini({
      prompt: buildEmailExtractionPrompt({
        subject,
        from,
        ...artifacts,
        criteria,
      }),
      useSearch: false,
      preferLite: true,
      thinkingLevel: 'minimal',
    });

    const rawCandidates = extractJsonArray(geminiText);
    const existingSnap = await listingsCol.get();
    const existingById = new Map();
    existingSnap.forEach((d) => existingById.set(d.id, { id: d.id, ...d.data() }));

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const dropReasons = {};

    for (const raw of rawCandidates) {
      const { item, reason } = normalizeListing(raw, criteria, now);
      if (!item) {
        skippedCount += 1;
        const key = String(reason || 'unknown').split(':')[0];
        dropReasons[key] = (dropReasons[key] || 0) + 1;
        continue;
      }

      // Resolve tracking redirects & fetch cover photo if email didn't include one
      let canonicalUrl = item.url;
      let image = item.image;
      const preview = await extractListingImage(item.url);
      if (preview.likelySold) {
        skippedCount += 1;
        dropReasons.sold = (dropReasons.sold || 0) + 1;
        continue;
      }
      if (
        preview.finalUrl &&
        isSafePublicHttpUrl(preview.finalUrl) &&
        !isGenericSearchUrl(preview.finalUrl)
      ) {
        canonicalUrl = preview.finalUrl;
      }
      if (!image && preview.image) {
        image = preview.image;
      }
      if (!image) {
        image = await fetchWikimediaCarPhoto(item);
      }

      const finalId = makeListingId(canonicalUrl, item);
      const prev = existingById.get(finalId);
      const docData = {
        ...item,
        id: finalId,
        url: canonicalUrl,
        image: image || prev?.image || null,
        sourcePortal: detectSourcePortal(canonicalUrl, item.sourcePortal),
        sourceType: 'email-alert',
        createdAt: prev?.createdAt || now,
      };

      await listingsCol.doc(finalId).set(docData, { merge: true });
      if (prev) updatedCount += 1;
      else addedCount += 1;
    }

    console.log(
      `[email-ingest] source=${source} model=${model} raw=${rawCandidates.length} added=${addedCount} updated=${updatedCount} skipped=${skippedCount} drops=${JSON.stringify(dropReasons)}`
    );

    await metaRef.doc('syncStatus').set(
      {
        lastEmailIngestAt: now,
        lastEmailSubject: String(subject || '').slice(0, 120),
        lastEmailAddedCount: addedCount,
        lastEmailUpdatedCount: updatedCount,
        lastEmailError: null,
      },
      { merge: true }
    );

    metric('email_ingest.runs', 1, { outcome: 'success', source });
    metric('email_ingest.duration_ms', performance.now() - startedAt, { source });
    metric('email_ingest.listings_added', addedCount, { source });

    return {
      ok: true,
      roomCode,
      model,
      extractedCount: rawCandidates.length,
      addedCount,
      updatedCount,
      skippedCount,
      dropReasons,
    };
  } catch (err) {
    console.error('ingestAlertEmail failed:', err);
    metric('email_ingest.runs', 1, { outcome: 'error', source });
    metric('email_ingest.duration_ms', performance.now() - startedAt, { source });

    try {
      await metaRef.doc('syncStatus').set(
        {
          lastEmailIngestAt: now,
          lastEmailError: err.message || 'Erreur import email',
        },
        { merge: true }
      );
    } catch {
      // Ignore secondary Firestore write failure
    }
    throw err;
  }
}
