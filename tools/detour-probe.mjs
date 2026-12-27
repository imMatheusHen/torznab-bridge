import { parseArgs } from 'node:util';
import { DETOUR_PROVIDERS, buildProviderRecentUrl, buildProviderSearchUrl } from '../addon/torznab/detour/constants.js';
import { buildDetourProviderQuery } from '../addon/torznab/detour/query.js';
import { scrapeProvider } from '../addon/torznab/detour/scraper.js';

const { values } = parseArgs({
  options: {
    provider: { type: 'string' },
    query: { type: 'string' },
    recent: { type: 'boolean', default: false },
    type: { type: 'string' },
    season: { type: 'string' },
    details: { type: 'string', default: '2' },
  },
});

const season = values.season === undefined ? undefined : Number(values.season);
const details = Number(values.details);
if (!DETOUR_PROVIDERS.includes(values.provider)
  || (!values.recent && !values.query?.trim())
  || (values.type && !['movie', 'series'].includes(values.type))
  || (season !== undefined && (!Number.isInteger(season) || season < 1))
  || !Number.isInteger(details) || details < 1 || details > 5) {
  console.error('Uso: node tools/detour-probe.mjs --provider hdrtorrent|comando-torrents (--query TÍTULO|--recent) [--type movie|series] [--season N] [--details 1-5]');
  process.exit(1);
}

const type = values.type || (values.recent ? undefined : 'movie');
const query = buildDetourProviderQuery(values.provider, {
  query: values.query, searchTitle: values.query, type, season,
});
const listingUrl = values.recent
  ? buildProviderRecentUrl(values.provider)
  : buildProviderSearchUrl(values.provider, query);
const result = await scrapeProvider({
  providerId: values.provider,
  mode: values.recent ? 'recent' : 'search',
  query,
  searchTitle: values.query,
  type,
  season,
  maxDetailPages: details,
});

function displayUrl(value) {
  if (!value) return undefined;
  const url = new URL(value);
  for (const key of url.searchParams.keys()) url.searchParams.set(key, '[oculto]');
  url.hash = '';
  return url.toString();
}

console.log(JSON.stringify({
  provider: values.provider,
  listingUrl: displayUrl(listingUrl),
  query: values.recent ? undefined : values.query,
  outcome: result.outcome,
  counts: result.counts,
  errors: result.errors.map(error => ({ ...error, ...(error.url ? { url: displayUrl(error.url) } : {}) })),
  requests: result.metrics.requests,
  samples: result.rows.slice(0, 3).map(row => ({
    title: row.torrentTitle,
    page: displayUrl(row.providerUrl),
    magnet: 'magnet:?xt=urn:btih:' + row.infoHash.slice(0, 8) + '…',
    imdb: row.imdbId,
    season: row.imdbSeason,
    episode: row.imdbEpisode,
    quality: row.quality,
    languages: row.languages,
    size: row.fileSize,
  })),
}, null, 2));
if (result.outcome !== 'success' && result.outcome !== 'no_results') process.exitCode = 2;
