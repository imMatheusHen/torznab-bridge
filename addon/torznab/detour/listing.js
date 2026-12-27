import * as cheerio from 'cheerio';
import {
  DEFAULT_PROVIDER_ID,
  PROVIDER_COMANDO,
  PROVIDER_HDRTORRENT,
  getProviderConfig,
  validateProviderUrl,
} from './constants.js';

export function extractProviderListing(html, providerId = DEFAULT_PROVIDER_ID, baseUrl) {
  const provider = getProviderConfig(providerId);
  const $ = cheerio.load(html || '');
  let nodes = [];
  for (const selector of provider.listingSelectors) {
    nodes = $(selector).toArray();
    if (nodes.length) break;
  }

  const entries = [];
  const seenUrls = new Set();
  for (const node of nodes) {
    const anchor = $(node);
    const title = cleanText(
      anchor.find('.media-card-title').first().text()
      || anchor.attr('title')
      || anchor.text()
      || anchor.attr('aria-label')
      || anchor.find('img[alt]').first().attr('alt'),
    );
    const href = String(anchor.attr('href') || '').trim();
    if (!title || !href) continue;

    let url;
    try {
      url = validateProviderUrl(new URL(href, baseUrl || provider.baseUrl).toString(), providerId).toString();
    } catch {
      continue;
    }
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    const type = getListingType($, anchor, providerId);
    entries.push({ title, url, ...(type ? { type } : {}) });
  }

  const bodyText = $('body').text().slice(0, 12000).toLowerCase();
  const empty = Boolean(
    $('div.empty-state').length
    || /nenhum conte[uú]do encontrado|nenhum resultado|n[aã]o encontramos|no results|sem resultados/i.test(bodyText),
  );
  return { entries, recognizable: entries.length > 0 || empty, empty: entries.length === 0 && empty };
}

function getListingType($, anchor, providerId) {
  if (providerId === PROVIDER_HDRTORRENT) {
    const category = anchor.find('[itemprop="genre"]').attr('content')
      || anchor.find('.badge-tipo').text();
    return categoryType(category);
  }
  if (providerId === PROVIDER_COMANDO) {
    const articleClass = anchor.closest('article').attr('class') || '';
    if (/(?:^|\s)category-series(?:\s|$)/i.test(articleClass)) return 'series';
    if (/(?:^|\s)category-filmes(?:\s|$)/i.test(articleClass)) return 'movie';
  }
  return undefined;
}

function categoryType(value) {
  const category = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (category === 'series') return 'series';
  if (category === 'filmes') return 'movie';
  return undefined;
}

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 512);
}
