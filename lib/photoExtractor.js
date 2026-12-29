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

export function isGenericSearchUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();

    if (host.includes('autoscout24.ch')) {
      // Individual listings live under /fr/d/..., /de/d/..., /it/d/...
      if (/^\/(fr|de|it)\/s(\/|$)/.test(path)) return true;
      if (path === '/' || path === '/fr' || path === '/de' || path === '/it') return true;
    }
    if (host.includes('comparis.ch')) {
      // Individual listings usually contain /details/show/<id>
      if (path.includes('/marktplatz/') && !path.includes('/details/')) return true;
    }
    if (host.includes('carforyou.ch')) {
      if (path === '/' || /^\/(fr|de|it)\/auto\/(search|suche)/.test(path)) return true;
    }
    if (host.includes('tutti.ch') && (path.endsWith('/vehicules') || path.includes('/q/'))) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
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

export async function extractListingImage(rawUrl) {
  if (!isSafePublicHttpUrl(rawUrl)) {
    return { ok: false, status: 0, finalUrl: rawUrl, image: null, likelySold: false, blocked: false };
  }

  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fr-CH,fr;q=0.9,de-CH;q=0.8,en;q=0.7',
      },
    });

    const finalUrl = isSafePublicHttpUrl(res.url) ? res.url : rawUrl;

    // Many Swiss portals 302-redirect deleted listings back to a generic search page
    if (finalUrl !== rawUrl && isGenericSearchUrl(finalUrl)) {
      return { ok: false, status: res.status, finalUrl, image: null, likelySold: true, blocked: false };
    }

    if (res.status === 404 || res.status === 410) {
      return { ok: false, status: res.status, finalUrl, image: null, likelySold: true, blocked: false };
    }

    if (res.status === 403 || res.status === 429 || res.status === 503) {
      return { ok: false, status: res.status, finalUrl, image: null, likelySold: false, blocked: true };
    }

    if (!res.ok) {
      return { ok: false, status: res.status, finalUrl, image: null, likelySold: false, blocked: false };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) {
      return { ok: true, status: res.status, finalUrl, image: finalUrl, likelySold: false, blocked: false };
    }
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return { ok: true, status: res.status, finalUrl, image: null, likelySold: false, blocked: false };
    }

    // Read up to ~450 KB so SSR JSON payloads (__NEXT_DATA__) and body sold banners are included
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

    const likelySold = SOLD_PATTERNS.some((re) => re.test(html));

    const image = likelySold
      ? null
      : extractJsonLdImage(html, finalUrl) || extractMetaImage(html, finalUrl);

    return {
      ok: true,
      status: res.status,
      finalUrl,
      image,
      likelySold,
      blocked: false,
    };
  } catch {
    return { ok: false, status: 0, finalUrl: rawUrl, image: null, likelySold: false, blocked: true };
  }
}
