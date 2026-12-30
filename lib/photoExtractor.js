const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe80:/i,
];

const SOLD_PATTERNS = [
  /dieses\s+fahrzeug\s+ist\s+(?:leider\s+)?nicht\s+mehr\s+verf[uü]gbar/i,
  /fahrzeug\s+(?:ist\s+)?(?:leider\s+)?nicht\s+mehr\s+verf[uü]gbar/i,
  /ce\s+v[eé]hicule\s+n['’]est\s+(?:malheureusement\s+)?plus\s+disponible/i,
  /questo\s+veicolo\s+non\s+[eè]\s+pi[uù]\s+disponibile/i,
  /annonce\s+(?:n['’]est\s+plus\s+disponible|expir[eé]e|introuvable|supprim[eé]e|d[eé]sactiv[eé]e)/i,
  /cette\s+annonce\s+n['’]est\s+plus\s+disponible/i,
  /cette\s+annonce\s+a\s+[eé]t[eé]\s+(?:supprim[eé]e|retir[eé]e|d[eé]sactiv[eé]e)/i,
  /v[eé]hicule\s+(?:d[eé]j[aà]\s+)?vendu/i,
  /(?:auto|fahrzeug)\s+(?:ist\s+)?(?:bereits\s+)?verkauft/i,
  /inserat\s+(?:ist\s+)?(?:leider\s+)?(?:nicht\s+mehr\s+verf[uü]gbar|nicht\s+gefunden|existiert\s+nicht\s+mehr|wurde\s+gel[oö]scht|abgelaufen)/i,
  /diese\s+anzeige\s+(?:wurde\s+gel[oö]scht|ist\s+nicht\s+mehr\s+verf[uü]gbar)/i,
  /vehicle\s+(?:is\s+)?no\s+longer\s+available/i,
  /listing\s+(?:not\s+found|has\s+expired|no\s+longer\s+available)/i,
  /"(?:status|listingStatus|adStatus|offerStatus)"\s*:\s*"(?:removed|deleted|sold|inactive|expired|archived|deactivated)"/i,
  /"(?:isSold|isDeleted|isRemoved|isExpired|isDeactivated)"\s*:\s*true/i,
  /page\s+not\s+found|seite\s+nicht\s+gefunden|page\s+introuvable/i,
];

const IGNORED_IMAGE_PATTERNS = [
  /favicon/i,
  /sprite/i,
  /placeholder/i,
  /default[-_]?og/i,
  /apple-touch-icon/i,
  /\.svg(\?|$)/i,
  /1x1/,
  /\/logo[-_.]|logo\.(png|jpg|webp)/i,
];

const NON_LISTING_DOMAINS = [
  /(^|\.)wikipedia\.org$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)reddit\.com$/i,
  /(^|\.)tcs\.ch$/i,
  /(^|\.)adac\.de$/i,
  /(^|\.)auto-illustrierte\.ch$/i,
  /(^|\.)blick\.ch$/i,
  /(^|\.)20min\.ch$/i,
  /(^|\.)caradisiac\.com$/i,
  /(^|\.)largus\.fr$/i,
  /(^|\.)autobild\.de$/i,
  /(^|\.)google\./i,
];

const GENERIC_PATH_SEGMENTS =
  /\/(blog|news|magazin|magazine|ratgeber|guide|test|tests|neuheiten|nouveautes|impressum|contact|kontakt|about|faq|hilfe|aide|search|suche|recherche|katalog|catalogue)(\/|$)/i;

export function isSafePublicHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Strictly validates that a URL looks like an individual car-for-sale listing
 * rather than a search page, brand landing page, homepage, or review article.
 */
export function validateIndividualListingUrl(rawUrl) {
  if (!isSafePublicHttpUrl(rawUrl)) {
    return { valid: false, reason: 'invalid_http_url' };
  }

  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'malformed_url' };
  }

  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.toLowerCase().replace(/\/+$/, '') || '/';

  if (NON_LISTING_DOMAINS.some((re) => re.test(host))) {
    return { valid: false, reason: `non_listing_domain:${host}` };
  }

  if (path === '/' || /^\/(fr|de|it|en)$/.test(path)) {
    return { valid: false, reason: 'homepage_url' };
  }

  if (/\.pdf$/i.test(path) || GENERIC_PATH_SEGMENTS.test(path)) {
    return { valid: false, reason: 'non_listing_path' };
  }

  // Portal-specific strict individual listing rules
  if (host.includes('autoscout24.ch')) {
    // Individual listings MUST be /fr/d/...-<id> or /de/d/...-<id> or /it/d/...-<id>
    if (/^\/(fr|de|it)\/d\/[^/]+-\d{5,}$/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `autoscout_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('comparis.ch')) {
    if (/\/carfinder\/marktplatz\/details\/show\/\d+/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `comparis_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('autolina.ch')) {
    // Individual listings on Autolina contain a numeric ad ID
    if (/\/auto\/.+\/\d{5,}$/.test(path) || /\/\d{6,}$/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `autolina_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('tutti.ch')) {
    if (/\/vi\/.+\/\d{5,}$/.test(path) || /\/vi\/\d{5,}$/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `tutti_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('anibis.ch')) {
    if (/\/d\//.test(path) || /--\d{6,}$/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `anibis_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('ricardo.ch')) {
    if (/\/a\/[^/]*\d{6,}/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `ricardo_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('carforyou.ch')) {
    if (/\/auto\/[^/]+\/\d{5,}/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `carforyou_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('autouncle.ch')) {
    if (/\/d\/\d{5,}/.test(path)) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `autouncle_not_individual_ad:${path.slice(0, 60)}` };
  }

  if (host.includes('amag.ch') || host.includes('emilfrey.ch')) {
    // Individual dealer vehicle pages include a numeric stock ID or VIN-like identifier
    if (/\d{5,}|[a-z0-9]{10,}/.test(path.split('/').pop() || '')) {
      return { valid: true, reason: null };
    }
    return { valid: false, reason: `dealer_category_page:${path.slice(0, 60)}` };
  }

  // Vertex AI grounding redirect URLs must be resolved before storing
  if (host.includes('vertexaisearch.cloud.google.com')) {
    return { valid: true, reason: null };
  }

  // Other Swiss dealer sites: require at least 2 path segments and a numeric/specific slug
  const segments = path.split('/').filter(Boolean);
  if (segments.length < 2) {
    return { valid: false, reason: 'too_generic_path' };
  }

  return { valid: true, reason: null };
}

export function isGenericSearchUrl(rawUrl) {
  return !validateIndividualListingUrl(rawUrl).valid;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function normalizeCandidateImage(candidate, baseUrl) {
  if (!candidate || typeof candidate !== 'string') return null;
  const cleaned = decodeHtmlEntities(candidate.trim());
  if (!cleaned || cleaned.startsWith('data:')) return null;
  try {
    const abs = new URL(cleaned, baseUrl).href;
    if (!isSafePublicHttpUrl(abs)) return null;
    if (IGNORED_IMAGE_PATTERNS.some((re) => re.test(abs))) return null;
    return abs;
  } catch {
    return null;
  }
}

function extractJsonLdImage(html, baseUrl) {
  const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const img = item.image || item.photo || item.thumbnailUrl;
        if (!img) continue;
        const candidates = Array.isArray(img) ? img : [img];
        for (const c of candidates) {
          const raw = typeof c === 'string' ? c : c?.url || c?.contentUrl;
          const normalized = normalizeCandidateImage(raw, baseUrl);
          if (normalized) return normalized;
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return null;
}

function extractMetaImage(html, baseUrl) {
  const metaRegex = /<meta\s+[^>]*>/gi;
  const found = { og: null, twitter: null };
  let match;
  while ((match = metaRegex.exec(html)) !== null) {
    const tag = match[0];
    const propMatch = tag.match(/(?:property|name)=["']([^"']+)["']/i);
    const contentMatch = tag.match(/content=["']([^"']+)["']/i);
    if (!propMatch || !contentMatch) continue;
    const key = propMatch[1].toLowerCase();
    if (key === 'og:image' || key === 'og:image:secure_url') {
      const img = normalizeCandidateImage(contentMatch[1], baseUrl);
      if (img && !found.og) found.og = img;
    } else if (key === 'twitter:image' || key === 'twitter:image:src') {
      const img = normalizeCandidateImage(contentMatch[1], baseUrl);
      if (img && !found.twitter) found.twitter = img;
    }
  }
  return found.og || found.twitter || null;
}

function brandAliases(brand) {
  const b = String(brand || '').trim().toLowerCase();
  if (!b) return [];
  if (b === 'volkswagen' || b === 'vw') return ['volkswagen', 'vw'];
  if (b === 'mercedes-benz' || b === 'mercedes') return ['mercedes-benz', 'mercedes'];
  if (b === 'skoda' || b === 'škoda') return ['skoda', 'škoda'];
  return [b];
}

export async function extractListingImage(
  rawUrl,
  { expectedBrand = null, includeMetadata = false } = {}
) {
  if (!isSafePublicHttpUrl(rawUrl)) {
    return {
      ok: false,
      status: 0,
      finalUrl: rawUrl,
      image: null,
      title: '',
      likelySold: false,
      blocked: false,
      brandMatches: null,
      invalidFinalUrl: true,
    };
  }

  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(6500),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fr-CH,fr;q=0.9,de-CH;q=0.8,en;q=0.7',
      },
    });

    const finalUrl = isSafePublicHttpUrl(res.url) ? res.url : rawUrl;
    const finalUrlCheck = validateIndividualListingUrl(finalUrl);

    // Redirected to a non-listing / search / homepage
    if (!finalUrlCheck.valid) {
      return {
        ok: false,
        status: res.status,
        finalUrl,
        image: null,
        title: '',
        likelySold: true,
        blocked: false,
        brandMatches: false,
        invalidFinalUrl: true,
      };
    }

    if (res.status === 404 || res.status === 410) {
      return {
        ok: false,
        status: res.status,
        finalUrl,
        image: null,
        title: '',
        likelySold: true,
        blocked: false,
        brandMatches: false,
        invalidFinalUrl: false,
      };
    }

    if (res.status === 403 || res.status === 429 || res.status === 503) {
      return {
        ok: false,
        status: res.status,
        finalUrl,
        image: null,
        title: '',
        likelySold: false,
        blocked: true,
        brandMatches: null,
        invalidFinalUrl: false,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        finalUrl,
        image: null,
        title: '',
        likelySold: false,
        blocked: false,
        brandMatches: null,
        invalidFinalUrl: false,
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) {
      return {
        ok: true,
        status: res.status,
        finalUrl,
        image: finalUrl,
        title: '',
        likelySold: false,
        blocked: false,
        brandMatches: null,
        invalidFinalUrl: false,
      };
    }
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return {
        ok: true,
        status: res.status,
        finalUrl,
        image: null,
        title: '',
        likelySold: false,
        blocked: false,
        brandMatches: null,
        invalidFinalUrl: false,
      };
    }

    const reader = res.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder('utf-8');
      let total = 0;
      const limit = 450 * 1024;
      while (total < limit) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
      reader.cancel().catch(() => {});
    } else {
      html = (await res.text()).slice(0, 450 * 1024);
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

    const likelySold = SOLD_PATTERNS.some((re) => re.test(html));

    let brandMatches = null;
    if (expectedBrand) {
      const aliases = brandAliases(expectedBrand);
      const haystack = `${title}\n${finalUrl}\n${html.slice(0, 35000)}`.toLowerCase();
      brandMatches = aliases.some((a) => haystack.includes(a));
    }

    const image = likelySold
      ? null
      : extractJsonLdImage(html, finalUrl) || extractMetaImage(html, finalUrl);

    let description = '';
    let jsonLdSnippet = '';
    let textSnippet = '';
    if (includeMetadata) {
      const descMatch = html.match(
        /<meta\s+[^>]*?(?:name|property)=["'](?:description|og:description)["'][^>]*?content=["']([^"']+)["']/i
      );
      if (descMatch) description = decodeHtmlEntities(descMatch[1]).trim();

      const ldBlocks = [];
      const ldRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
      let m;
      while ((m = ldRe.exec(html)) !== null && ldBlocks.length < 3) {
        ldBlocks.push(m[1].trim().slice(0, 2500));
      }
      jsonLdSnippet = ldBlocks.join('\n').slice(0, 5000);

      textSnippet = decodeHtmlEntities(
        html
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 5000);
    }

    return {
      ok: true,
      status: res.status,
      finalUrl,
      image,
      title,
      description,
      jsonLdSnippet,
      textSnippet,
      likelySold,
      blocked: false,
      brandMatches,
      invalidFinalUrl: false,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      finalUrl: rawUrl,
      image: null,
      title: '',
      likelySold: false,
      blocked: true,
      brandMatches: null,
      invalidFinalUrl: false,
    };
  }
}

export async function verifyDirectImageUrl(rawUrl) {
  if (!isSafePublicHttpUrl(rawUrl)) return false;
  if (IGNORED_IMAGE_PATTERNS.some((re) => re.test(rawUrl))) return false;
  try {
    let res = await fetch(rawUrl, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent': 'BreakMatchPWA/2.0 (https://breakmatch.vercel.app)',
      },
    });
    if (res.status === 405) {
      res = await fetch(rawUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(4500),
        headers: {
          Range: 'bytes=0-1024',
          'User-Agent': 'BreakMatchPWA/2.0 (https://breakmatch.vercel.app)',
        },
      });
    }
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return ct.startsWith('image/') && !ct.includes('svg');
  } catch {
    return false;
  }
}

function buildCleanCarPhotoQuery(car) {
  const brand = String(car.brand || '').trim();
  const rawModel = String(car.model || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b(benzin|essence|petrol|mild[- ]?hybrid|mhev|hybrid|hybride|plug[- ]?in|xdrive|quattro|4motion|4matic|4x4|awd|fwd|traction|dsg|s[- ]?tronic|steptronic|geartronic|dct|tiptronic|automatic|automatique|m[- ]?sport|s[- ]?line|r[- ]?line|sportline|sport\s*line|style|ambition|selection|elegance|highline|comfortline|business|momentum|inscription|plus|dark|ultra|light|executive|impression|attraction|advanced|luxury|shadow|competition|homura|revolution|lounge|occasion|sag|act|tfsi|tsi|t4|t5|t6|b3|b4|b5|2\.0|1\.5|2\.5|3\.0|\d{2,3}\s*(ch|ps|kw)|20\d{2})\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const words = rawModel.split(' ').filter(Boolean).slice(0, 3).join(' ');
  return `${brand} ${words}`.trim();
}

export async function fetchWikimediaCarPhoto(car) {
  const baseQuery = buildCleanCarPhotoQuery(car);
  if (!baseQuery) return null;

  const queries = [baseQuery, `${car.brand || ''} ${(String(car.model || '').split(' ')[0] || '')}`.trim()].filter(
    (q, i, arr) => q && arr.indexOf(q) === i
  );

  for (const query of queries) {
    try {
      const apiUrl =
        'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*' +
        '&generator=search&gsrnamespace=6&gsrlimit=8' +
        `&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}` +
        '&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=900';

      const res = await fetch(apiUrl, {
        signal: AbortSignal.timeout(5500),
        headers: {
          'User-Agent': 'BreakMatchPWA/2.0 (https://breakmatch.vercel.app)',
          Accept: 'application/json',
        },
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => ({}));
      const pages = Object.values(data?.query?.pages || {});

      // Prefer landscape exterior JPEG/WebP photos (skip interior/logo/badge/icon)
      const candidates = pages
        .map((p) => {
          const title = String(p?.title || '');
          const info = p?.imageinfo?.[0];
          const url = info?.thumburl || info?.url;
          const mime = String(info?.mime || '').toLowerCase();
          const w = Number(info?.width || 0);
          const h = Number(info?.height || 0);
          return { title, url, mime, w, h };
        })
        .filter(
          (c) =>
            c.url &&
            (c.mime === 'image/jpeg' || c.mime === 'image/webp' || c.mime === 'image/png') &&
            c.w >= 600 &&
            c.w > c.h &&
            !/interior|innenraum|cockpit|dashboard|logo|emblem|badge|wheel|felge|engine|motor|key|diagram|map/i.test(
              c.title
            )
        );

      if (candidates.length > 0) {
        // Prefer photos that match newer generations (2019+) if year appears in filename
        candidates.sort((a, b) => {
          const aNew = /20(19|2[0-6])|G21|G31|B9|Mk8|IV|III/i.test(a.title) ? 1 : 0;
          const bNew = /20(19|2[0-6])|G21|G31|B9|Mk8|IV|III/i.test(b.title) ? 1 : 0;
          return bNew - aNew;
        });
        return candidates[0].url;
      }
    } catch {
      // Try next query
    }
  }
  return null;
}
