import { searchBetorIndex } from '../betorSearch.js';
import { resolveTitleMetadata } from '../titleMetadata.js';
import { DETOUR_SOURCE, PROVIDER_COMANDO } from './constants.js';
import { scrapeProvider } from './scraper.js';

const DIRECT_BLOCK_COOLDOWN_MS = 30 * 60 * 1000;

export function createDetourScraper({
  scrape = scrapeProvider,
  searchIndex = searchBetorIndex,
  resolveMetadata = resolveTitleMetadata,
  clock = () => Date.now(),
} = {}) {
  let comandoBlockedUntil = 0;
  return async options => {
    if (options.providerId !== PROVIDER_COMANDO) return scrape(options);

    let direct;
    if (clock() >= comandoBlockedUntil) {
      direct = await scrape(options);
      if (direct.outcome !== 'blocked') return direct;
      comandoBlockedUntil = clock() + DIRECT_BLOCK_COOLDOWN_MS;
    }

    const indexOptions = {
      ...options,
      query: options.searchTitle || options.query,
      providerSlug: PROVIDER_COMANDO,
      episode: options.requestedEpisode,
      limit: 100,
    };
    let rows;
    try {
      rows = await searchIndex(indexOptions, { signal: options.signal });
      if (!rows.length && options.imdbId) {
        const meta = await resolveMetadata(options.imdbId, options.type);
        if (meta?.tmdbId) {
          rows = await searchIndex({ ...indexOptions, tmdbId: meta.tmdbId }, { signal: options.signal });
        }
      }
    } catch (error) {
      return indexedResult(options, direct, [], 'inconclusive', [
        { code: error.code || 'BETOR_INDEX_UNAVAILABLE' },
      ]);
    }

    return indexedResult(options, direct, rows, rows.length ? 'success' : 'no_results', []);
  };
}

function indexedResult(options, direct, rows, outcome, errors) {
  return {
    query: options.query,
    type: options.type,
    providerId: PROVIDER_COMANDO,
    providerName: 'Comando Torrents',
    accessMode: 'betor_index',
    directStatus: 'blocked',
    outcome,
    rows: rows.map(row => ({ ...row, _source: DETOUR_SOURCE, provider: 'Comando Torrents' })),
    counts: { validRows: rows.length },
    metrics: direct?.metrics || { requests: [] },
    errors,
  };
}
