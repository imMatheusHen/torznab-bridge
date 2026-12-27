import * as cheerio from 'cheerio';

const FIELD_LABELS = new Map([
  ['titulo-original', 'originalTitle'], ['nome-original', 'originalTitle'],
  ['titulo', 'originalTitle'], ['titulo-traduzido', 'translatedTitle'],
  ['nome-traduzido', 'translatedTitle'], ['titilo-original', 'originalTitle'],
  ['lancamento', 'year'], ['ano-de-lancamento', 'year'], ['estreia-em', 'year'], ['ano', 'year'],
  ['qualidade', 'quality'], ['qualidade-de-video', 'quality'],
  ['qualidade-do-audio', 'audioQuality'], ['resolucao-qualidade', 'quality'],
  ['idioma', 'languages'], ['idiomas', 'languages'], ['audio', 'languages'], ['idioma-audio', 'languages'],
  ['tamanho', 'size'], ['tamanho-do-arquivo', 'size'],
  ['genero', 'genre'], ['generos', 'genre'], ['imdb', 'imdb'],
  ['formato', 'format'], ['formato-do-arquivo', 'format'],
]);

export function extractDetailMetadata($, provider) {
  const fields = { languages: [] };
  $(provider.infoSelectors.join(', ')).each((_, node) => {
    const element = $(node);
    if (element.is('dl')) {
      element.find('dt').each((_, label) => {
        const key = fieldKey($(label).text());
        if (key) addFieldValue(fields, key, $(label).next('dd').text());
      });
      return;
    }
    const html = String(element.html() || '').replace(/<br\s*\/?>/gi, '\n');
    const lines = cheerio.load(html, null, false).root().text()
      .split(/\n+/).map(cleanText).filter(Boolean);
    readLabeledLines(fields, lines);
  });

  const jsonLd = extractJsonLd($);
  const imdbId = extractImdbId($, fields, jsonLd, provider.imdbSelectors);
  return { fields, jsonLd, imdbId };
}

function readLabeledLines(fields, lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = fieldKey(line.slice(0, colon));
      if (key) addFieldValue(fields, key, line.slice(colon + 1));
      continue;
    }
    const key = fieldKey(line);
    if (key && index + 1 < lines.length && !fieldKey(lines[index + 1])) {
      addFieldValue(fields, key, lines[index + 1]);
      index += 1;
    }
  }
}

function addFieldValue(fields, key, value) {
  const clean = cleanText(value).replace(/^[:-]+/, '').trim();
  if (!clean) return;
  if (key === 'languages' || key === 'genre') {
    const values = clean.split(/[,|/]/).map(cleanText).filter(Boolean);
    fields[key] = [...new Set([...(fields[key] || []), ...values])];
  } else if (key === 'year') {
    const year = parseYear(clean);
    if (year) fields.year = year;
  } else {
    fields[key] = clean;
  }
}

function fieldKey(value) {
  const key = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return FIELD_LABELS.get(key);
}

function extractImdbId($, fields, jsonLd, selectors = []) {
  const structured = Array.isArray(jsonLd?.sameAs) ? jsonLd.sameAs : [jsonLd?.sameAs];
  for (const value of [fields.imdb, ...structured]) {
    const id = normalizeImdbReference(value);
    if (id) return id;
  }
  for (const selector of selectors) {
    let found;
    $(selector).each((_, node) => {
      found ||= normalizeImdbReference($(node).attr('href'));
    });
    if (found) return found;
  }
  return undefined;
}

function normalizeImdbReference(value) {
  const text = String(value || '').trim();
  if (!text) return undefined;
  const looksLikeUri = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[:/?#]|$))/i.test(text);
  if (looksLikeUri) {
    try {
      const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) || text.startsWith('/')
        ? text : 'https://' + text;
      const url = new URL(candidate, 'https://invalid-reference.local');
      const host = url.hostname.toLowerCase();
      if (!['http:', 'https:'].includes(url.protocol)
        || (host !== 'imdb.com' && !host.endsWith('.imdb.com'))) return undefined;
    } catch {
      return undefined;
    }
  }
  return text.match(/\btt\d{7,}\b/i)?.[0].toLowerCase();
}

function extractJsonLd($) {
  for (const node of $('script[type="application/ld+json"]').toArray()) {
    const raw = String($(node).text() || '').trim();
    if (!raw || raw.length > 128 * 1024) continue;
    try {
      const found = findMovieOrSeries(JSON.parse(raw));
      if (found) return found;
    } catch {
      // Ignore malformed structured data.
    }
  }
  return undefined;
}

function findMovieOrSeries(value) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findMovieOrSeries(item);
      if (found) return found;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
  if (types.some(type => ['Movie', 'TVSeries'].includes(type))) return value;
  return findMovieOrSeries(value['@graph']);
}

export function parseYear(value) {
  const match = String(value || '').match(/\b(19\d{2}|20\d{2})\b/);
  if (!match) return undefined;
  const year = Number(match[1]);
  return year >= 1888 && year <= new Date().getUTCFullYear() + 1 ? year : undefined;
}

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 512);
}
