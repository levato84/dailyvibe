// Rotação determinística do Daily Vibe.
// A data do dia é definida em America/Sao_Paulo, independente do fuso do aparelho.
export const TIME_ZONE = 'America/Sao_Paulo';

export function dateKeyInTimeZone(date = new Date(), timeZone = TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function formatDatePtBr(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(dt);
}

function dayNumber(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}
function dateKeyFromDayNumber(n) {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}

// Hash estável (FNV-1a + avalanche), sem depender de Math.random nem de storage.
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Escolhe o item do dia de forma determinística, evitando repetições recentes.
 * Simula os dias anteriores a partir de uma âncora fixa (2020-01-01) com a
 * mesma regra, então o resultado não depende de localStorage nem do aparelho:
 * qualquer navegador, no mesmo dia (America/Sao_Paulo) e com a mesma lista,
 * chega ao mesmo item. Se a lista mudar (ex.: novas importações), a sequência
 * pode mudar — isso é esperado e documentado no README.
 */
export function pickForDay(items, dateKey, salt = '', avoidWindow = 14) {
  if (!items || items.length === 0) return null;
  if (items.length === 1) return items[0];
  const windowSize = Math.min(avoidWindow, items.length - 1);
  const anchor = dayNumber('2020-01-01');
  const target = Math.max(dayNumber(dateKey), anchor);
  const recent = [];
  let chosen = 0;
  for (let day = anchor; day <= target; day++) {
    const key = dateKeyFromDayNumber(day);
    let idx = hashString(`${salt}|${key}`) % items.length;
    let guard = 0;
    while (recent.includes(idx) && guard < items.length) {
      idx = (idx + 1) % items.length;
      guard++;
    }
    chosen = idx;
    recent.push(idx);
    if (recent.length > windowSize) recent.shift();
  }
  return items[chosen];
}
