// Favoritos do Daily Vibe (lugares e verbetes salvos com o coração).
// Persistência local privada neste navegador (localStorage), junto das
// demais configurações locais. Nada sai do aparelho; sem sincronização.
// Cada salvo guarda o identificador (id do lugar / termo do verbete),
// a data em que foi salvo e a data do dia exibido quando foi curtido.
const LS_KEY = 'dailyVibe.favorites.v1';

const empty = () => ({ places: [], entries: [] });

export function loadFavorites() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return empty();
    return {
      places: Array.isArray(raw.places) ? raw.places.filter((p) => p && p.id) : [],
      entries: Array.isArray(raw.entries) ? raw.entries.filter((e) => e && e.term) : [],
    };
  } catch { return empty(); }
}

function store(favs) {
  localStorage.setItem(LS_KEY, JSON.stringify(favs));
  return favs;
}

export const isPlaceSaved = (favs, id) => favs.places.some((p) => p.id === id);
export const isEntrySaved = (favs, term) =>
  favs.entries.some((e) => e.term.toLowerCase() === String(term).toLowerCase());

/** Alterna salvar/remover um lugar. Devolve { favs, saved }. */
export function togglePlace(favs, place, { savedAt, shownDate }) {
  if (isPlaceSaved(favs, place.id)) {
    return { favs: store({ ...favs, places: favs.places.filter((p) => p.id !== place.id) }), saved: false };
  }
  const item = { id: place.id, savedAt, shownDate };
  return { favs: store({ ...favs, places: [...favs.places, item] }), saved: true };
}

/** Alterna salvar/remover um verbete (identificado pelo termo). */
export function toggleEntry(favs, entry, { savedAt, shownDate }) {
  if (isEntrySaved(favs, entry.term)) {
    return {
      favs: store({ ...favs, entries: favs.entries.filter((e) => e.term.toLowerCase() !== entry.term.toLowerCase()) }),
      saved: false,
    };
  }
  const item = { term: entry.term, savedAt, shownDate };
  return { favs: store({ ...favs, entries: [...favs.entries, item] }), saved: true };
}

export function removePlace(favs, id) {
  return store({ ...favs, places: favs.places.filter((p) => p.id !== id) });
}
export function removeEntry(favs, term) {
  return store({ ...favs, entries: favs.entries.filter((e) => e.term.toLowerCase() !== String(term).toLowerCase()) });
}

export function clearFavorites() {
  localStorage.removeItem(LS_KEY);
  return empty();
}

/** Exportação JSON dos favoritos (ids/termos e datas; sem texto do livro). */
export function favoritesExport(favs) {
  return JSON.stringify({ app: 'daily-vibe', kind: 'favorites', version: 1, ...favs }, null, 2);
}

// ---------- Resumo mensal e anual ----------
const monthKey = (dateKey) => String(dateKey || '').slice(0, 7); // AAAA-MM
const yearKey = (dateKey) => String(dateKey || '').slice(0, 4); // AAAA

function countBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const k = keyFn(item);
    if (!k) continue;
    map.set(k, (map.get(k) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/**
 * Resumo dos salvos num período.
 * period: 'month' (periodKey 'AAAA-MM') ou 'year' (periodKey 'AAAA').
 * A data considerada é a em que o item foi salvo (savedAt).
 * placesById: Map id -> lugar; entriesByTerm: Map termo(minúsculas) -> verbete.
 */
export function summarize(favs, { period, periodKey, placesById, entriesByTerm }) {
  const inPeriod = (item) =>
    period === 'month' ? monthKey(item.savedAt) === periodKey : yearKey(item.savedAt) === periodKey;
  const places = favs.places.filter(inPeriod)
    .map((p) => ({ ...p, place: placesById.get(p.id) || null }))
    .sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  const entries = favs.entries.filter(inPeriod)
    .map((e) => ({ ...e, entry: entriesByTerm.get(e.term.toLowerCase()) || null }))
    .sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  return {
    period, periodKey, places, entries,
    placeCount: places.length,
    entryCount: entries.length,
    topCountries: countBy(places.filter((p) => p.place), (p) => p.place.country),
    entryClasses: countBy(entries.filter((e) => e.entry?.partOfSpeech), (e) => e.entry.partOfSpeech),
  };
}

/** Meses/anos que têm salvos, mais recentes primeiro. */
export function availablePeriods(favs, period) {
  const keyFn = period === 'month' ? monthKey : yearKey;
  const keys = new Set([...favs.places, ...favs.entries].map((i) => keyFn(i.savedAt)).filter(Boolean));
  return [...keys].sort().reverse();
}
