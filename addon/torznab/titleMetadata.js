import axios from 'axios';
import * as cheerio from 'cheerio';
import { TtlCache } from './iptv/embedtv/cache.js';

const metadataCache = new TtlCache({
  ttlMs: 15 * 60 * 1000,
  staleMs: 15 * 60 * 1000,
  maxEntries: 300,
});

export async function resolveTitleMetadata(imdbId, type, { client = axios } = {}) {
  if (!/^tt\d{5,12}$/i.test(String(imdbId || ''))) return undefined;
  const types = type === 'movie' || type === 'series' ? [type] : ['movie', 'series'];
  for (const metaType of types) {
    const key = metaType + ':' + imdbId.toLowerCase();
    const load = () => loadTitleMetadata(imdbId, metaType, client);
    const result = client === axios
      ? (await metadataCache.getOrLoad(key, load, { allowStale: false })).value
      : await load();
    if (result) return result;
  }
  return undefined;
}

async function loadTitleMetadata(imdbId, type, client) {
  try {
    const response = await client.get(
      'https://v3-cinemeta.strem.io/meta/' + type + '/' + encodeURIComponent(imdbId) + '.json',
      { timeout: 3500, maxContentLength: 2 * 1024 * 1024, maxRedirects: 0 },
    );
    const meta = response.data?.meta;
    if (String(meta?.id || '').toLowerCase() !== imdbId.toLowerCase() || meta?.type !== type) {
      return undefined;
    }
    const name = String(meta.name || '').trim();
    const tmdbId = String(meta.moviedb_id || '');
    if (!name || name.length > 200) return undefined;
    return {
      name,
      type,
      imdbId: imdbId.toLowerCase(),
      tmdbId: /^\d+$/.test(tmdbId) ? tmdbId : undefined,
      year: String(meta.year || '').match(/^\d{4}/)?.[0],
    };
  } catch {
    return undefined;
  }
}

export async function resolveLocalizedTitle(metadata, { client = axios } = {}) {
  const type = metadata?.type === 'series' ? 'tv' : metadata?.type === 'movie' ? 'movie' : undefined;
  const id = String(metadata?.tmdbId || '');
  if (!type || !/^\d{1,12}$/.test(id)) return undefined;
  const load = () => loadLocalizedTitle(type, id, client);
  if (client !== axios) return load();
  return (await metadataCache.getOrLoad('localized:' + type + ':' + id, load, { allowStale: false })).value;
}

async function loadLocalizedTitle(type, id, client) {
  const base = 'https://www.themoviedb.org';
  const initial = base + '/' + type + '/' + id + '?language=pt-BR';
  const config = {
    timeout: 3500,
    maxContentLength: 2 * 1024 * 1024,
    maxRedirects: 0,
    validateStatus: status => status >= 200 && status < 400,
  };
  try {
    let response = await client.get(initial, config);
    if (response.status >= 300 && response.status < 400) {
      const destination = new URL(response.headers?.location, initial);
      if (!isTmdbPage(destination, type, id)) return undefined;
      destination.search = '?language=pt-BR';
      destination.hash = '';
      response = await client.get(destination.href, config);
    }
    if (response.status !== 200) return undefined;
    const $ = cheerio.load(String(response.data || ''));
    const canonical = new URL($('link[rel="canonical"]').attr('href') || '');
    if (!isTmdbPage(canonical, type, id)) return undefined;
    if (!/^pt(?:-|$)/i.test($('html').attr('lang') || '')) return undefined;
    const title = String($('meta[property="og:title"]').attr('content') || '').trim();
    return title && title.length <= 200 ? title : undefined;
  } catch {
    return undefined;
  }
}

function isTmdbPage(url, type, id) {
  if (url.protocol !== 'https:' || url.hostname !== 'www.themoviedb.org'
    || url.port || url.username || url.password) return false;
  return new RegExp('^/' + type + '/' + id + '(?:-|/|$)').test(url.pathname);
}
