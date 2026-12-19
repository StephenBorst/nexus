/**
 * feedBoardParam.mjs — Query param parsing & sync for /feed boards (?board=x).
 *
 * Direct link support for /feed?board=x opens the Ranks view with the Verified X tab selected.
 * Any other/missing board value keeps the default behavior.
 */

/**
 * Parse ?board= query param from window.location.search or raw search string.
 * @param {string} [search]
 * @returns {{ view: 'ranks', ranksBoard: 'x' } | null}
 */
export function parseBoardParam(search) {
  if (typeof search !== 'string') {
    if (typeof window !== 'undefined' && window.location) {
      search = window.location.search;
    } else {
      return null;
    }
  }
  const params = new URLSearchParams(search);
  const board = params.get('board');
  if (board === 'x') {
    return { view: 'ranks', ranksBoard: 'x' };
  }
  return null;
}

/**
 * Compute the next search query string or URL when switching feed view / ranks board.
 * If view === 'ranks' && ranksBoard === 'x', ensure ?board=x is set.
 * Otherwise, clear board=x from search params without clobbering other query params.
 */
export function syncBoardParam(currentSearch, view, ranksBoard) {
  const params = new URLSearchParams(typeof currentSearch === 'string' ? currentSearch : '');
  if (view === 'ranks' && ranksBoard === 'x') {
    params.set('board', 'x');
  } else {
    params.delete('board');
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}
