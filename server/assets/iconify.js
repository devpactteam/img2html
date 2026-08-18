import { logger } from "../logger.js";

const SEARCH_URL = "https://api.iconify.design/search";
const ICON_BASE_URL = "https://api.iconify.design";

/**
 * Scores an Iconify icon id against a query by keyword overlap. Higher is
 * better. Prefers icons whose name contains all query keywords, then more
 * keyword matches, then shorter names (more likely to be a direct match).
 * @param {string} iconId - e.g. "mdi:shopping-cart"
 * @param {string[]} keywords - lowercased query keywords
 * @returns {number}
 */
function scoreIcon(iconId, keywords, rank) {
  const name = iconId.split(":").pop().replace(/-/g, " ").toLowerCase();
  let score = 0;
  for (const keyword of keywords) {
    if (name.includes(keyword)) score += 1;
  }
  if (keywords.every((keyword) => name.includes(keyword))) score += keywords.length;
  score -= name.length / 100;
  // Iconify search already ranks by relevance; use rank as a tiny
  // tie-breaker so earlier results win when keyword scores are equal.
  score -= rank / 10000;
  return score;
}

/**
 * Picks the best-matching icon id from a list of Iconify search results for
 * a free-text description (e.g. "shopping cart icon").
 * @param {string[]} icons - icon ids returned by the Iconify search API
 * @param {string} query
 * @returns {string|undefined}
 */
export function pickBestIcon(icons, query) {
  if (!icons || icons.length === 0) return undefined;
  const keywords = query
    .toLowerCase()
    .replace(/\bicon\b/g, "")
    .split(/\s+/)
    .filter(Boolean);
  let best = icons[0];
  let bestScore = -Infinity;
  icons.forEach((iconId, rank) => {
    const score = scoreIcon(iconId, keywords, rank);
    if (score > bestScore) {
      bestScore = score;
      best = iconId;
    }
  });
  return best;
}

const NOISE_WORDS = new Set(["icon", "icons", "graphic", "image", "picture"]);

/**
 * Strips generic noise words (e.g. "icon") from a free-text description to
 * build a cleaner Iconify search query -- the public API returns zero
 * results for some literal phrases like "shopping cart icon" but matches
 * well on "shopping cart".
 * @param {string} description
 * @returns {string}
 */
function buildSearchQuery(description) {
  const words = description
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word && !NOISE_WORDS.has(word));
  return words.length > 0 ? words.join(" ") : description.trim();
}

/**
 * Resolves a free-text asset description (e.g. "shopping cart icon") to an
 * Iconify icon: searches the public Iconify API, picks the best keyword
 * match, then fetches the SVG markup.
 * @param {object} params
 * @param {string} params.description - asset manifest description/name
 * @param {number} [params.limit] - max search results to consider
 * @param {typeof fetch} [params.fetchImpl] - injectable for tests
 * @returns {Promise<{iconifyId: string, svg: string, candidates: string[]}>}
 */
export async function resolveIconifyAsset({ description, limit = 10, fetchImpl = fetch }) {
  if (!description || !description.trim()) {
    throw new Error("resolveIconifyAsset: description is required");
  }

  const query = buildSearchQuery(description);
  const searchUrl = `${SEARCH_URL}?query=${encodeURIComponent(query)}&limit=${limit}`;
  const searchRes = await fetchImpl(searchUrl);
  if (!searchRes.ok) {
    throw new Error(
      `Iconify search failed: ${searchRes.status} ${searchRes.statusText}`
    );
  }
  const searchBody = await searchRes.json();
  const candidates = searchBody.icons || [];
  if (candidates.length === 0) {
    throw new Error(`Iconify search: no icons found for "${description}"`);
  }

  const iconifyId = pickBestIcon(candidates, description);
  const [prefix, name] = iconifyId.split(":");
  const svgUrl = `${ICON_BASE_URL}/${prefix}/${name}.svg`;
  const svgRes = await fetchImpl(svgUrl);
  if (!svgRes.ok) {
    throw new Error(`Iconify SVG fetch failed for "${iconifyId}": ${svgRes.status}`);
  }
  const svg = await svgRes.text();

  logger.info({ description, iconifyId, candidateCount: candidates.length }, "iconify asset resolved");

  return { iconifyId, svg, candidates };
}
