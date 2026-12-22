import axios from 'axios';
import magnet from 'magnet-uri';
import titleParser from 'parse-torrent-title';
import { normalizeImdbId } from './release.js';
import { SOURCE_BETOR } from './source.js';
import { TtlCache } from './iptv/embedtv/cache.js';

const SEARCH_URL = process.env.TORZNAB_BETOR_SEARCH_URL || 'https://search.betor.top/v1/search/';
const PAGE_CACHE = new TtlCache({ ttlMs: 120000, staleMs: 120000, maxEntries: 250 });
const MAX_PAGES = 3;
const MAX_REQUESTS = 4;
const PAGE_SIZE = 100;

export async function checkBetorSearchHealth(dependencies = {}) {
  const result = await fetchSearchPage({ page: 1, size: 1 }, { ...dependencies, force: true });
  if (!result.items.length || Number(result.total) < 1) {
    throw new Error('BeTor Search catalog is empty');
  }
}

export async function searchBetorIndex(options = {}, dependencies = {}) {
  const imdbId = normalizeImdbId(options.imdbId);
  const tmdbId = /^\d+$/.test(String(options.tmdbId || '')) ? String(options.tmdbId) : undefined;
  const type = getSearchType(options);
  const title = cleanSearchTitle(options.searchTitle || options.query);
  const strategies = [];
  if (imdbId) strategies.push({ imdb_id: imdbId });
  if (tmdbId) strategies.push({ tmdb_id: tmdbId });
  if (title) {
    strategies.push({ q: title });
    const dotted = title.replace(/\s+/g, '.');
    if (dotted !== title) strategies.push({ q: dotted });
  }

  const budget = { remaining: MAX_REQUESTS };
  for (const strategy of strategies) {
    if (!budget.remaining) break;
    const rows = await searchStrategy(strategy, { ...options, imdbId, tmdbId, type, title }, dependencies, budget);
    if (rows.length) return rows;
  }
  return [];
}

async function searchStrategy(strategy, options, dependencies, budget) {
  const rows = [];
  const limit = Math.max(1, Math.min(100, Number(options.limit) || 100));
  for (let page = 1; page <= MAX_PAGES && budget.remaining; page += 1) {
    budget.remaining -= 1;
    const params = { ...strategy, page, size: PAGE_SIZE };
    // An exact ID can identify entries whose type is absent in the upstream index.
    if (options.type && !strategy.imdb_id && !strategy.tmdb_id) {
      params.item_type = options.type === 'series' ? 'tv' : 'movie';
    }
    const result = await fetchSearchPage(params, dependencies);
    for (const item of result.items) {
      const row = mapBetorItem(item, options);
      if (row) rows.push(row);
      if (rows.length >= limit) return rows;
    }
    if (page * PAGE_SIZE >= result.total || !result.items.length) break;
  }
  return rows;
}

async function fetchSearchPage(params, { client = axios, signal, force = false } = {}) {
  const key = SEARCH_URL + '?' + new URLSearchParams(params).toString();
  const load = async requestSignal => {
    const response = await client.get(SEARCH_URL, {
      params,
      signal: requestSignal,
      timeout: 8000,
      maxContentLength: 4 * 1024 * 1024,
      maxRedirects: 0,
      headers: { Accept: 'application/json' },
    });
    const data = response.data;
    if (!Array.isArray(data?.items) || !Number.isFinite(Number(data.total))) {
      const error = new Error('Invalid BeTor Search response');
      error.code = 'INVALID_BETOR_RESPONSE';
      throw error;
    }
    return data;
  };
  if (signal?.aborted) throw signal.reason;
  if (client !== axios || force) return load(signal);
  // Shared requests have their own eight-second timeout. A caller may stop
  // waiting without cancelling another caller's request.
  const pending = PAGE_CACHE.getOrLoad(key, () => load(), { allowStale: false })
    .then(result => result.value);
  return waitForSignal(pending, signal);
}

function waitForSignal(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      value => { signal.removeEventListener('abort', abort); resolve(value); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

export function mapBetorItem(item, options = {}) {
  if (!item || typeof item.magnet_uri !== 'string' || !item.magnet_uri.startsWith('magnet:?')) return undefined;
  let decoded;
  try {
    decoded = magnet.decode(item.magnet_uri);
  } catch {
    return undefined;
  }
  const infoHash = String(decoded.infoHash || '').toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(infoHash)) return undefined;

  const itemImdb = normalizeImdbId(item.imdb_id);
  const itemTmdb = String(item.tmdb_id || '');
  const requestedImdb = normalizeImdbId(options.imdbId);
  const requestedTmdb = String(options.tmdbId || '');
  if (requestedImdb && itemImdb && requestedImdb !== itemImdb) return undefined;
  if (requestedTmdb && itemTmdb && requestedTmdb !== itemTmdb) return undefined;
  if (requestedImdb && !itemImdb && !(requestedTmdb && itemTmdb === requestedTmdb)) return undefined;

  const provider = String(item.provider_slug || 'BeTor');
  if (options.providerSlug && provider.toLowerCase() !== options.providerSlug.toLowerCase()) return undefined;

  const torrentTitle = String(item.torrent_name || item.magnet_dn || decoded.name || '').trim();
  if (!torrentTitle || torrentTitle.length > 1024) return undefined;
  if (!requestedImdb && !requestedTmdb && options.title
    && !matchesSearchTitle(torrentTitle, item.magnet_dn, options.title)) return undefined;
  let parsed;
  try {
    parsed = titleParser.parse(torrentTitle);
  } catch {
    return undefined;
  }
  const type = item.item_type === 'tv' ? 'series' : item.item_type === 'movie' ? 'movie'
    : (parsed.season || item.seasons?.length || item.episodes?.length ? 'series' : options.type || 'movie');
  if (options.type && type !== options.type) return undefined;

  const episodes = Array.isArray(item.episodes) ? item.episodes.filter(e => Number.isInteger(e?.episode)) : [];
  const seasons = [...new Set([
    ...(Array.isArray(item.seasons) ? item.seasons : []),
    ...episodes.map(e => e.season),
    parsed.season,
  ].filter(n => Number.isInteger(n) && n > 0))];
  const season = seasons.length === 1 ? seasons[0] : undefined;
  const episodeNumbers = [...new Set([
    ...episodes.map(e => e.episode),
    ...(Array.isArray(parsed.episodes) ? parsed.episodes : []),
    parsed.episode,
  ].filter(n => Number.isInteger(n) && n > 0))];
  if (Number.isInteger(options.season) && seasons.length && !seasons.includes(options.season)) return undefined;
  if (Number.isInteger(options.episode) && episodeNumbers.length && !episodeNumbers.includes(options.episode)) return undefined;

  const isSeasonPack = type === 'series' && (episodeNumbers.length > 1 || (season && !episodeNumbers.length));
  const languages = (Array.isArray(item.languages) ? item.languages : [])
    .filter(value => typeof value === 'string')
    .map(value => ({ 'pt-br': 'brazilian', pt: 'portuguese', en: 'english' })[value.toLowerCase()] || value.toLowerCase());
  const size = Math.max(0, Number(item.torrent_size) || 0);
  return {
    _source: SOURCE_BETOR,
    infoHash,
    provider: providerLabel(provider),
    providerUrl: item.provider_url,
    torrentId: infoHash,
    torrentTitle,
    fileTitle: torrentTitle,
    torrentSize: size,
    fileSize: size,
    type,
    uploadDate: item.inserted_at,
    seeders: Math.max(0, Number(item.torrent_num_seeds) || 0),
    leechers: Math.max(0, Number(item.torrent_num_peers) || 0),
    trackers: (decoded.announce || []).join(','),
    languages: JSON.stringify(languages),
    resolution: parsed.resolution,
    fileId: infoHash,
    fileIndex: 0,
    imdbId: itemImdb || (requestedTmdb && itemTmdb === requestedTmdb ? requestedImdb : undefined),
    imdbSeason: type === 'series' ? season : undefined,
    imdbEpisode: type === 'series' && !isSeasonPack ? episodeNumbers[0] : undefined,
    isSeasonPack: Boolean(isSeasonPack),
    magnetUrl: item.magnet_uri,
  };
}

function providerLabel(slug) {
  const names = {
    'comando-torrents': 'Comando Torrents',
    hdrtorrents: 'HDRTorrent',
    bludv: 'BluDV',
    micoleaodublado: 'Mi Coleão Dublado',
  };
  return names[slug.toLowerCase()] || slug;
}

function getSearchType(options) {
  if (options.type === 'movie') return 'movie';
  if (options.type === 'series' || options.types?.includes('series')
    || options.types?.includes('anime') || Number.isInteger(options.season)) return 'series';
  return undefined;
}

export function cleanSearchTitle(value) {
  return String(value || '').trim()
    .replace(/(?:^|[\s._-])S\d{1,2}(?:E\d{1,3})?\b.*$/i, '')
    .replace(/(?:^|[\s._-])\d{1,2}\s*(?:ª|º|a)?\s*(?:temporada|season)\b.*$/i, '')
    .trim().slice(0, 200);
}

function matchesSearchTitle(torrentTitle, magnetName, title) {
  const normalize = value => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const query = normalize(title);
  return Boolean(query && [torrentTitle, magnetName].some(value =>
    (' ' + normalize(value) + ' ').includes(' ' + query + ' ')));
}
