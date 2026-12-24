import { dateKeyInTimeZone, formatDatePtBr, pickForDay } from './daily.js';
import { initGlobe } from './globe.js';
import {
  listEntries, saveEntries, clearEntries, deleteEntriesDb,
  parseEntriesJson, parseCsv, parseEntriesTxt, parseEntriesPdf,
} from './entries.js';
import * as spotify from './spotify.js';
import {
  loadFavorites, togglePlace, toggleEntry, removePlace, removeEntry,
  isPlaceSaved, isEntrySaved, clearFavorites, favoritesExport,
  summarize, availablePeriods,
} from './favorites.js';

const $ = (id) => document.getElementById(id);
const todayKey = dateKeyInTimeZone();
// ?data=AAAA-MM-DD permite conferir outro dia (útil para testar a virada).
const previewDate = new URLSearchParams(location.search).get('data');
const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(previewDate || '') ? previewDate : todayKey;

const formatted = formatDatePtBr(dateKey);
$('today-date').textContent = formatted[0].toUpperCase() + formatted.slice(1);
if (dateKey !== todayKey) {
  $('today-sub').textContent = `Pré-visualização de ${dateKey} (parâmetro ?data=). Sem o parâmetro, vale o dia atual em America/Sao_Paulo.`;
}
// Se a página ficar aberta na virada da meia-noite local, recarrega sozinha.
setInterval(() => {
  if (!previewDate && dateKeyInTimeZone() !== dateKey) location.reload();
}, 60000);

// ---------- Favoritos (coração) ----------
let favs = loadFavorites();
let placesAll = [], entriesAll = [], currentPlace = null, currentEntry = null;

function syncHearts() {
  const placeBtn = $('save-place'), entryBtn = $('save-entry');
  if (currentPlace) {
    const saved = isPlaceSaved(favs, currentPlace.id);
    placeBtn.hidden = false;
    placeBtn.setAttribute('aria-pressed', String(saved));
    placeBtn.setAttribute('aria-label', saved ? `Remover ${currentPlace.name} dos lugares salvos` : `Salvar ${currentPlace.name} nos lugares salvos`);
    placeBtn.title = saved ? 'Salvo — toque para remover' : 'Salvar lugar';
    placeBtn.querySelector('span').textContent = saved ? '♥' : '♡';
  }
  if (currentEntry) {
    const saved = isEntrySaved(favs, currentEntry.term);
    entryBtn.hidden = false;
    entryBtn.setAttribute('aria-pressed', String(saved));
    entryBtn.setAttribute('aria-label', saved ? `Remover verbete ${currentEntry.term} dos salvos` : `Salvar verbete ${currentEntry.term}`);
    entryBtn.title = saved ? 'Salvo — toque para remover' : 'Salvar verbete';
    entryBtn.querySelector('span').textContent = saved ? '♥' : '♡';
  } else {
    entryBtn.hidden = true; // sem verbete importado (Quote of the day), sem coração
  }
  $('favorites-status').textContent =
    `${favs.places.length} lugar(es) e ${favs.entries.length} verbete(s) salvo(s) neste navegador.`;
}
$('save-place').addEventListener('click', () => {
  if (!currentPlace) return;
  favs = togglePlace(favs, currentPlace, { savedAt: todayKey, shownDate: dateKey }).favs;
  syncHearts(); renderSaved();
});
$('save-entry').addEventListener('click', () => {
  if (!currentEntry) return;
  favs = toggleEntry(favs, currentEntry, { savedAt: todayKey, shownDate: dateKey }).favs;
  syncHearts(); renderSaved();
});

// ---------- Lugar do dia ----------
async function renderPlace() {
  try {
    const res = await fetch('data/places.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { places } = await res.json();
    placesAll = places;
    const place = pickForDay(places, dateKey, 'place', 14);
    currentPlace = place;
    syncHearts(); renderSaved();
    if (!place) throw new Error('dataset vazio');
    document.title = `Daily Vibe — ${place.name}`;
    $('place-title').textContent = place.name;
    $('place-country').textContent = place.country;
    $('place-context').textContent = place.context;
    $('place-coords').textContent =
      `${Math.abs(place.lat).toFixed(4)}° ${place.lat >= 0 ? 'N' : 'S'} · ${Math.abs(place.lon).toFixed(4)}° ${place.lon >= 0 ? 'L' : 'O'}`;
    const img = $('place-img');
    img.alt = place.imageAlt || `Fotografia de ${place.name}, ${place.country}`;
    img.addEventListener('error', () => { img.hidden = true; $('place-photo-fallback').hidden = false; }, { once: true });
    img.src = place.imageUrl;
    $('place-credit').innerHTML = '';
    const creditLink = document.createElement('a');
    creditLink.href = place.sourceUrl; creditLink.target = '_blank'; creditLink.rel = 'noopener';
    creditLink.textContent = `Foto: ${place.credit} · ${place.license} · Wikimedia Commons`;
    $('place-credit').append(creditLink);
    $('place-source').innerHTML = '';
    const sourceLink = document.createElement('a');
    sourceLink.href = place.sourceUrl; sourceLink.target = '_blank'; sourceLink.rel = 'noopener';
    sourceLink.textContent = 'Ver fotografia e licença na fonte';
    $('place-source').append(sourceLink, document.createTextNode(` · ${places.length} destinos no acervo.`));

    const globe = await initGlobe({
      stage: $('globe-stage'), canvas: $('globe-canvas'), fallbackEl: $('globe-fallback'),
      lat: place.lat, lon: place.lon, label: `${place.name}, ${place.country}`,
    });
    $('globe-refly').addEventListener('click', () => globe.refly());
    const rotateBtn = $('globe-rotate');
    const syncRotateBtn = () => {
      rotateBtn.textContent = globe.autoRotate ? 'Pausar rotação' : 'Retomar rotação';
      rotateBtn.setAttribute('aria-pressed', String(globe.autoRotate));
    };
    syncRotateBtn();
    rotateBtn.addEventListener('click', () => { globe.setAutoRotate(!globe.autoRotate); syncRotateBtn(); });
  } catch (e) {
    $('place-title').textContent = 'Não foi possível carregar o lugar do dia';
    $('place-context').textContent = `Erro ao ler data/places.json (${e.message}). Se você abriu o arquivo direto do disco (file://), sirva a pasta por HTTP — veja o README.`;
    $('place-photo-fallback').hidden = false;
  }
}

// ---------- Quote of the day (só para quem não importou verbetes) ----------
// Visitante sem acervo local vê uma citação de domínio público verificada
// (data/quotes-public.json), sorteada pelo mesmo algoritmo determinístico
// (salt 'quote', janela de 30 dias) — igual para todos, estável no dia em
// America/Sao_Paulo. Sem coração: favoritos de verbete são só do verbete
// importado. Quem importou o PDF continua vendo o verbete completo.
let quotesCache = null;
async function renderQuote() {
  try {
    if (!quotesCache) {
      const res = await fetch('data/quotes-public.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      quotesCache = Array.isArray(data) ? data : data.quotes;
    }
    const quote = pickForDay(quotesCache, dateKey, 'quote', 30);
    if (!quote) return; // mantém o estado vazio honesto do HTML
    currentEntry = null;
    document.querySelector('.entry-card').classList.add('quote-mode');
    $('entry-eyebrow').textContent = 'Quote of the day';
    $('entry-tag').textContent = 'Domínio público';
    $('entry-title').textContent = `“${quote.text}”`;
    $('entry-text').innerHTML = '';
    const author = document.createElement('span');
    author.className = 'quote-author'; author.textContent = quote.author;
    $('entry-text').append(author, document.createTextNode(quote.work ? ` — ${quote.work}` : ''));
    $('entry-note').textContent = '';
    const src = $('quote-source');
    src.innerHTML = '';
    const link = document.createElement('a');
    link.href = quote.sourceUrl; link.target = '_blank'; link.rel = 'noopener';
    link.textContent = 'Ver citação na fonte';
    src.append(link, document.createTextNode(` · ${quotesCache.length} citações de domínio público no acervo.`));
    src.hidden = false;
    $('entry-tribute').hidden = true;
    $('entry-invite').hidden = false;
    syncHearts();
  } catch (e) {
    // Sem o dataset, fica o estado vazio honesto do HTML (convite a importar).
  }
}

// ---------- Verbete do dia (só do acervo local importado) ----------
async function renderEntry() {
  try {
    const entries = await listEntries();
    entriesAll = entries;
    $('entries-status').textContent = entries.length
      ? `${entries.length} verbete(s) guardado(s) neste navegador (IndexedDB, sem sincronização).`
      : 'Nenhum verbete guardado neste navegador ainda.';
    if (!entries.length) { currentEntry = null; syncHearts(); renderSaved(); await renderQuote(); return; }
    const entry = pickForDay(entries, dateKey, 'entry', 30);
    currentEntry = entry;
    document.querySelector('.entry-card').classList.remove('quote-mode');
    $('entry-eyebrow').textContent = 'Verbete do dia';
    $('entry-tag').textContent = 'The Dictionary of Obscure Sorrows';
    $('quote-source').hidden = true;
    $('entry-tribute').hidden = false;
    $('entry-invite').hidden = true;
    syncHearts(); renderSaved();
    $('entry-title').innerHTML = '';
    $('entry-title').append(document.createTextNode(entry.term));
    if (entry.partOfSpeech) {
      const span = document.createElement('span');
      span.className = 'entry-class'; span.textContent = ` ${entry.partOfSpeech}`;
      $('entry-title').append(span);
    }
    $('entry-text').textContent = entry.definition;
    $('entry-note').textContent = entry.note || '';
  } catch (e) {
    $('entries-status').textContent = `IndexedDB indisponível neste navegador (${e.message}).`;
  }
}

// ---------- Música do dia ----------
let playerCtl = null, dailyTrack = null, startedPlayback = false;
function musicError(msg) {
  $('music-title').textContent = 'Música do dia indisponível';
  $('music-text').textContent = msg;
  $('spotify-status').textContent = msg;
  hideTrackContext();
}

// "Por trás da faixa": dossiê curado da música do dia, em
// data/track-context.json (chaveado por trackId). Regra dura: só entra
// campo com fonte verificável linkada; campo sem fonte fica ausente do
// JSON e não aparece aqui. Significado é leitura (resumo original em
// pt-BR), nunca reprodução de letra. Faixa sem entrada mostra estado
// honesto discreto, sem quebrar o cartão.
let trackContextCache = null;
function hideTrackContext() {
  $('track-context-toggle').hidden = true;
  $('track-context-toggle').setAttribute('aria-expanded', 'false');
  $('track-context').hidden = true;
  $('track-context').innerHTML = '';
}
$('track-context-toggle').addEventListener('click', () => {
  const panel = $('track-context');
  const open = panel.hidden;
  panel.hidden = !open;
  $('track-context-toggle').setAttribute('aria-expanded', String(open));
});
function safeSourceLink(url, text) {
  if (!/^https?:\/\//i.test(url || '')) return null;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.className = 'track-source';
  a.textContent = text;
  return a;
}
function contextList(panel, title, items, formatItem) {
  const valid = (Array.isArray(items) ? items : []).filter((it) => it && safeSourceLink(it.sourceUrl, ''));
  if (!valid.length) return;
  const h = document.createElement('h3');
  h.textContent = title;
  const ul = document.createElement('ul');
  ul.className = 'track-list';
  for (const item of valid) {
    const li = document.createElement('li');
    li.append(document.createTextNode(formatItem(item) + ' '));
    li.append(safeSourceLink(item.sourceUrl, 'fonte'));
    ul.append(li);
  }
  panel.append(h, ul);
}
async function renderTrackContext(trackId) {
  const toggle = $('track-context-toggle');
  const panel = $('track-context');
  if (!trackId) { hideTrackContext(); return; }
  try {
    if (!trackContextCache) {
      const res = await fetch('data/track-context.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      trackContextCache = data.tracks || data || {};
    }
  } catch {
    trackContextCache = {};
  }
  const ctx = trackContextCache[trackId];
  panel.innerHTML = '';
  toggle.hidden = false;
  toggle.setAttribute('aria-expanded', 'false');
  panel.hidden = true;
  const hasContent = ctx && (ctx.releaseYear || ctx.album || ctx.meaningPt ||
    ctx.charts?.length || ctx.awards?.length || ctx.records?.length || ctx.screen?.length);
  if (!hasContent) {
    const p = document.createElement('p');
    p.className = 'track-context-empty';
    p.textContent = 'Contexto ainda não curado para esta faixa.';
    panel.append(p);
    return;
  }
  const chips = [];
  if (ctx.releaseYear) chips.push(String(ctx.releaseYear));
  if (ctx.album) chips.push(ctx.album);
  if (chips.length) {
    const ul = document.createElement('ul');
    ul.className = 'track-chips';
    for (const chip of chips) {
      const li = document.createElement('li');
      li.textContent = chip;
      ul.append(li);
    }
    panel.append(ul);
  }
  if (ctx.meaningPt) {
    const h = document.createElement('h3');
    h.textContent = 'Leitura da faixa';
    const p = document.createElement('p');
    p.className = 'track-meaning';
    p.textContent = ctx.meaningPt;
    panel.append(h, p);
    const link = safeSourceLink(ctx.meaningSourceUrl, 'Fonte da leitura');
    if (link) {
      const src = document.createElement('p');
      src.className = 'source-line';
      src.append(link);
      panel.append(src);
    }
  }
  contextList(panel, 'Charts', ctx.charts,
    (c) => `${c.label}: pico #${c.peak}`);
  contextList(panel, 'Prêmios e recordes', [...(ctx.awards || []), ...(ctx.records || [])],
    (a) => a.label);
  contextList(panel, 'Na tela', ctx.screen,
    (s) => `${s.title} (${s.kind})${s.note ? ` — ${s.note}` : ''}`);
}

// Player público para visitantes: sem OAuth, a faixa do dia sai da lista
// pública de referência (data/tracks-public.json — só IDs, títulos e
// artistas da playlist principal) com o MESMO algoritmo determinístico
// (salt spotify:<playlistId>, janela de 365 dias), e toca no embed oficial
// do Spotify. Visitante ouve a prévia, ou a faixa inteira se estiver
// logado no Spotify no navegador. Conectar a conta (Premium) troca pelo
// player completo, que segue a sequência da playlist.
let publicTracksCache = null;
async function renderPublicMusic(statusMsg) {
  const mainPlaylistId = spotify.PLAYLISTS[0].id;
  try {
    if (!publicTracksCache) {
      const res = await fetch('data/tracks-public.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      publicTracksCache = data.tracks || [];
    }
    const track = pickForDay(publicTracksCache, dateKey, `spotify:${mainPlaylistId}`, 365);
    if (!track) throw new Error('lista pública vazia');
    $('player').hidden = true;
    $('music-title').textContent = 'Música do dia';
    $('music-text').textContent =
      `${track.title} — ${track.artists}. Da playlist principal do Leandro (${publicTracksCache.length} faixas). ` +
      'Ouça aqui pelo player público do Spotify: prévia sem login, faixa inteira se você estiver logado no Spotify neste navegador.';
    const embed = $('spotify-embed');
    embed.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.src = `https://open.spotify.com/embed/track/${encodeURIComponent(track.trackId)}`;
    iframe.title = `Player do Spotify: ${track.title} — ${track.artists}`;
    iframe.loading = 'lazy';
    iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
    iframe.setAttribute('allowfullscreen', '');
    embed.append(iframe);
    embed.hidden = false;
    $('music-connect-btn').hidden = false;
    $('continue-spotify').href = track.spotifyUrl || `https://open.spotify.com/track/${track.trackId}`;
    $('continue-spotify').textContent = 'Continuar no Spotify';
    renderTrackContext(track.trackId);
    if (statusMsg) $('spotify-status').textContent = statusMsg;
    return true;
  } catch (e) {
    $('spotify-embed').hidden = true;
    musicError(`Não foi possível carregar a faixa do dia (${e.message}).`);
    return false;
  }
}

async function renderMusic() {
  const playlistId = spotify.getPlaylistId();
  $('continue-spotify').href = `https://open.spotify.com/playlist/${playlistId}`;
  if (!spotify.isConnected()) {
    // Visitante (ou dono ainda sem conectar): embed público da faixa do dia.
    // A lista pública é da playlist principal; se outra playlist estiver
    // selecionada nas Configurações, o embed só volta ao conectar.
    if (playlistId === spotify.PLAYLISTS[0].id) {
      await renderPublicMusic(spotify.getClientId()
        ? 'Client ID salvo; conta ainda não conectada. Visitantes ouvem pelo player público.'
        : 'Sem conexão: visitantes ouvem pelo player público. Para o player completo, configure um Client ID e conecte sua conta Premium.');
    } else {
      $('spotify-embed').hidden = true;
      hideTrackContext();
      $('music-title').textContent = 'Spotify não conectado';
      $('music-text').textContent = 'Conecte sua conta nas Configurações para sortear a faixa do dia da playlist selecionada. O player público cobre a playlist principal.';
      $('spotify-status').textContent = 'Conta ainda não conectada.';
    }
    return;
  }
  $('spotify-embed').hidden = true;
  $('music-title').textContent = 'Buscando sua playlist…';
  $('music-text').textContent = 'Lendo as faixas (com paginação) para sortear a de hoje.';
  try {
    const [meta, tracks] = await Promise.all([
      spotify.fetchPlaylistMeta(playlistId).catch(() => null),
      spotify.fetchPlaylistTracks(playlistId),
    ]);
    if (!tracks.length) throw new Error('A playlist configurada não tem faixas reproduzíveis (ou não é acessível com esta conta).');
    // Janela anti-repetição grande: com centenas de faixas, ~1 ano sem repetir.
    dailyTrack = pickForDay(tracks, dateKey, `spotify:${playlistId}`, 365);
    $('music-title').textContent = 'Música do dia';
    $('music-text').textContent =
      `De ${meta?.name ? `“${meta.name}”` : 'sua playlist'} (${tracks.length} faixas únicas). Aperte o play: a reprodução começa nela e segue a sequência da playlist.`;
    $('spotify-status').textContent = `Conectado. Playlist com ${tracks.length} faixas únicas lidas por completo.`;
    $('player').hidden = false;
    $('music-connect-btn').hidden = true;
    $('track-name').textContent = dailyTrack.name;
    $('track-artists').textContent = dailyTrack.artists.map((a) => a.name).join(', ');
    const cover = dailyTrack.album?.images?.[0]?.url;
    if (cover) { $('track-cover').src = cover; $('track-cover').alt = `Capa de ${dailyTrack.album.name}`; }
    $('player-state').textContent = 'Pronta para tocar';
    $('continue-spotify').href = dailyTrack.external_urls?.spotify ||
      `https://open.spotify.com/playlist/${playlistId}`;
    $('continue-spotify').textContent = 'Continuar no Spotify';
    renderTrackContext(dailyTrack.id);
  } catch (e) {
    // Conta conectada mas API recusou (ex.: 403 de allowlist): se a playlist
    // é a principal, o visitante ainda ouve a faixa do dia pelo embed
    // público, com o erro explicado nas Configurações.
    if (playlistId === spotify.PLAYLISTS[0].id && await renderPublicMusic(e.message)) {
      $('music-text').textContent += ' (O player completo da conta conectada falhou; veja o detalhe nas Configurações.)';
    } else {
      musicError(e.message);
    }
  }
}
async function ensurePlayer() {
  if (playerCtl) return playerCtl;
  $('player-state').textContent = 'Conectando o player…';
  playerCtl = await spotify.createPlayer({
    onState: (s) => {
      const t = s.track_window?.current_track;
      if (t) {
        $('track-name').textContent = t.name;
        $('track-artists').textContent = t.artists.map((a) => a.name).join(', ');
        const cover = t.album?.images?.[0]?.url;
        if (cover) $('track-cover').src = cover;
      }
      $('btn-play').textContent = s.paused ? '▶' : '⏸';
      $('player-state').textContent = s.paused ? 'Pausado' : 'Tocando — segue a sequência da playlist';
    },
    onError: (e) => { $('player-state').textContent = e.message; },
  });
  return playerCtl;
}
$('btn-play').addEventListener('click', async () => {
  try {
    const ctl = await ensurePlayer();
    if (!startedPlayback && dailyTrack) {
      await ctl.playDailyTrack(spotify.getPlaylistId(), dailyTrack.uri);
      startedPlayback = true;
    } else {
      await ctl.toggle();
    }
  } catch (e) { $('player-state').textContent = e.message; }
});
$('btn-next').addEventListener('click', async () => { try { await (await ensurePlayer()).next(); } catch (e) { $('player-state').textContent = e.message; } });
$('btn-prev').addEventListener('click', async () => { try { await (await ensurePlayer()).previous(); } catch (e) { $('player-state').textContent = e.message; } });

// ---------- Painel de salvos e resumo ----------
const savedBackdrop = $('saved-backdrop');
let savedTab = 'places';
let summaryPeriod = 'month';
let summaryKey = todayKey.slice(0, 7);

const fmtDay = (key) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return key || '';
  const s = formatDatePtBr(key);
  return s[0].toUpperCase() + s.slice(1);
};
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const heartBtn = (saved, label, onClick) => {
  const btn = el('button', 'btn-heart');
  btn.type = 'button';
  btn.setAttribute('aria-pressed', String(saved));
  btn.setAttribute('aria-label', label);
  btn.title = saved ? 'Salvo — toque para remover' : 'Salvar';
  btn.append(el('span', '', saved ? '♥' : '♡'));
  btn.querySelector('span').setAttribute('aria-hidden', 'true');
  btn.addEventListener('click', onClick);
  return btn;
};

function renderSavedPlaces() {
  const box = $('saved-places');
  box.innerHTML = '';
  if (!favs.places.length) {
    box.append(el('p', 'saved-empty', 'Nenhum lugar salvo ainda. Toque no coração do lugar do dia para guardar aqui.'));
    return;
  }
  const byId = new Map(placesAll.map((p) => [p.id, p]));
  const sorted = [...favs.places].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  for (const item of sorted) {
    const place = byId.get(item.id);
    const card = el('article', 'saved-item');
    if (place) {
      const img = el('img');
      img.src = place.imageUrl;
      img.alt = place.imageAlt || `Fotografia de ${place.name}, ${place.country}`;
      img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      card.append(img);
    }
    const body = el('div', 'saved-item-body');
    body.append(el('h3', '', place ? `${place.name} · ${place.country}` : item.id));
    if (place) {
      body.append(el('p', '', place.context));
      const credit = el('p', 'saved-meta');
      const link = el('a', '', `Foto: ${place.credit} · ${place.license} · Wikimedia Commons`);
      link.href = place.sourceUrl; link.target = '_blank'; link.rel = 'noopener';
      credit.append(link);
      body.append(credit);
    } else {
      body.append(el('p', 'saved-meta', 'Este lugar não está mais no acervo atual; o registro salvo foi mantido.'));
    }
    body.append(el('p', 'saved-meta', `Salvo em ${fmtDay(item.savedAt)} · exibido em ${fmtDay(item.shownDate)}`));
    card.append(body, heartBtn(true, `Remover ${place ? place.name : item.id} dos lugares salvos`, () => {
      favs = removePlace(favs, item.id); syncHearts(); renderSaved();
    }));
    box.append(card);
  }
}

function renderSavedEntries() {
  const box = $('saved-entries');
  box.innerHTML = '';
  if (!favs.entries.length) {
    box.append(el('p', 'saved-empty', 'Nenhum verbete salvo ainda. Toque no coração do verbete do dia para guardar aqui.'));
    return;
  }
  const byTerm = new Map(entriesAll.map((e) => [e.term.toLowerCase(), e]));
  const sorted = [...favs.entries].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  for (const item of sorted) {
    const entry = byTerm.get(item.term.toLowerCase());
    const card = el('article', 'saved-item');
    const body = el('div', 'saved-item-body');
    body.append(el('h3', '', entry?.partOfSpeech ? `${item.term} ${entry.partOfSpeech}` : item.term));
    if (entry) {
      body.append(el('p', '', entry.definition));
      if (entry.note) body.append(el('p', 'entry-note', entry.note));
    } else {
      body.append(el('p', 'saved-meta', 'Verbete salvo, mas o acervo importado não está neste navegador agora. Reimporte o seu PDF/JSON nas Configurações para ver o texto completo.'));
    }
    body.append(el('p', 'saved-meta', `Salvo em ${fmtDay(item.savedAt)} · exibido em ${fmtDay(item.shownDate)}`));
    card.append(body, heartBtn(true, `Remover verbete ${item.term} dos salvos`, () => {
      favs = removeEntry(favs, item.term); syncHearts(); renderSaved();
    }));
    box.append(card);
  }
}

function summaryLabel() {
  if (summaryPeriod === 'year') return summaryKey;
  const [y, m] = summaryKey.split('-').map(Number);
  const s = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' })
    .format(new Date(Date.UTC(y, m - 1, 1, 12)));
  return s[0].toUpperCase() + s.slice(1);
}
function shiftSummary(delta) {
  if (summaryPeriod === 'year') {
    summaryKey = String(Number(summaryKey) + delta);
  } else {
    const [y, m] = summaryKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1, 12));
    summaryKey = dt.toISOString().slice(0, 7);
  }
  renderSummary();
}

function renderSummary() {
  $('summary-label').textContent = summaryLabel();
  document.querySelectorAll('[data-summary-period]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.summaryPeriod === summaryPeriod)));
  const body = $('summary-body');
  body.className = 'summary-body';
  body.innerHTML = '';
  const summary = summarize(favs, {
    period: summaryPeriod, periodKey: summaryKey,
    placesById: new Map(placesAll.map((p) => [p.id, p])),
    entriesByTerm: new Map(entriesAll.map((e) => [e.term.toLowerCase(), e])),
  });
  const counts = el('div', 'summary-counts');
  counts.append(
    el('span', '', `♥ ${summary.placeCount} lugar(es)`),
    el('span', '', `♥ ${summary.entryCount} verbete(s)`),
  );
  body.append(counts);
  if (!summary.placeCount && !summary.entryCount) {
    const periods = availablePeriods(favs, summaryPeriod);
    body.append(el('p', 'saved-empty', periods.length
      ? `Nada salvo neste ${summaryPeriod === 'month' ? 'mês' : 'ano'}. Use as setas para navegar — há salvos em ${periods.join(', ')}.`
      : 'Nenhum salvo ainda. O resumo aparece aqui depois que você salvar lugares e verbetes com o coração.'));
    return;
  }
  if (summary.places.length) {
    body.append(el('h3', '', 'Lugares salvos no período'));
    const list = el('ul');
    for (const p of summary.places) {
      list.append(el('li', '', `${p.place ? `${p.place.name} (${p.place.country})` : p.id} — salvo em ${fmtDay(p.savedAt)}`));
    }
    body.append(list);
    if (summary.topCountries.length) {
      body.append(el('h4', '', 'Países mais salvos'));
      const top = el('ul');
      for (const [country, n] of summary.topCountries) top.append(el('li', '', `${country}: ${n}`));
      body.append(top);
    }
  }
  if (summary.entries.length) {
    body.append(el('h3', '', 'Verbetes salvos no período'));
    const list = el('ul');
    for (const e of summary.entries) {
      list.append(el('li', '', `${e.term}${e.entry?.partOfSpeech ? ` (${e.entry.partOfSpeech})` : ''} — salvo em ${fmtDay(e.savedAt)}`));
    }
    body.append(list);
    if (summary.entryClasses.length) {
      body.append(el('h4', '', 'Classes gramaticais'));
      const top = el('ul');
      for (const [cls, n] of summary.entryClasses) top.append(el('li', '', `${cls}: ${n}`));
      body.append(top);
    }
  }
}

function renderSaved() {
  document.querySelectorAll('[data-saved-tab]').forEach((b) =>
    b.setAttribute('aria-selected', String(b.dataset.savedTab === savedTab)));
  $('saved-places').hidden = savedTab !== 'places';
  $('saved-entries').hidden = savedTab !== 'entries';
  $('saved-summary').hidden = savedTab !== 'summary';
  renderSavedPlaces();
  renderSavedEntries();
  renderSummary();
}
document.querySelectorAll('[data-saved-tab]').forEach((b) =>
  b.addEventListener('click', () => { savedTab = b.dataset.savedTab; renderSaved(); }));
document.querySelectorAll('[data-summary-period]').forEach((b) =>
  b.addEventListener('click', () => {
    summaryPeriod = b.dataset.summaryPeriod;
    summaryKey = summaryPeriod === 'month' ? todayKey.slice(0, 7) : todayKey.slice(0, 4);
    renderSummary();
  }));
$('summary-prev').addEventListener('click', () => shiftSummary(-1));
$('summary-next').addEventListener('click', () => shiftSummary(1));
$('open-saved').addEventListener('click', () => {
  renderSaved();
  savedBackdrop.hidden = false;
  $('close-saved').focus();
});
$('close-saved').addEventListener('click', () => { savedBackdrop.hidden = true; });
savedBackdrop.addEventListener('click', (e) => { if (e.target === savedBackdrop) savedBackdrop.hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !savedBackdrop.hidden) savedBackdrop.hidden = true; });

// ---------- Configurações ----------
const backdrop = $('settings-backdrop');
const openSettings = () => { backdrop.hidden = false; $('close-settings').focus(); };
const closeSettings = () => { backdrop.hidden = true; };
$('open-settings').addEventListener('click', openSettings);
document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));
$('close-settings').addEventListener('click', closeSettings);
backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeSettings(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !backdrop.hidden) closeSettings(); });

$('redirect-uri').textContent = spotify.redirectUri();
const playlistSelect = $('spotify-playlist');
for (const p of spotify.PLAYLISTS) {
  const opt = document.createElement('option');
  opt.value = p.id; opt.textContent = p.label;
  playlistSelect.append(opt);
}
playlistSelect.value = spotify.PLAYLISTS.some((p) => p.id === spotify.getPlaylistId())
  ? spotify.getPlaylistId() : spotify.PLAYLISTS[0].id;
if (!spotify.PLAYLISTS.some((p) => p.id === spotify.getPlaylistId())) {
  $('spotify-playlist-custom').value = spotify.getPlaylistId();
}
$('spotify-client-id').value = spotify.getClientId();
$('spotify-client-id').addEventListener('change', (e) => { spotify.setClientId(e.target.value); renderMusic(); });
playlistSelect.addEventListener('change', () => {
  $('spotify-playlist-custom').value = '';
  spotify.setPlaylistId(playlistSelect.value);
  startedPlayback = false; renderMusic();
});
$('spotify-playlist-custom').addEventListener('change', (e) => {
  const id = spotify.parsePlaylistId(e.target.value);
  if (id) { spotify.setPlaylistId(id); startedPlayback = false; renderMusic(); }
  else if (e.target.value.trim()) $('spotify-status').textContent = 'Não reconheci esse ID/URL de playlist.';
});
$('spotify-connect').addEventListener('click', async () => {
  spotify.setClientId($('spotify-client-id').value);
  try { await spotify.beginLogin(); } catch (e) { $('spotify-status').textContent = e.message; }
});
$('spotify-disconnect').addEventListener('click', () => {
  spotify.disconnect(); startedPlayback = false;
  $('player').hidden = true; $('music-connect-btn').hidden = false;
  renderMusic();
});

// ---------- Importação de verbetes ----------
let pendingImport = null;
$('entries-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  $('import-preview').hidden = true; pendingImport = null;
  try {
    $('entries-status').textContent = `Lendo ${file.name} neste navegador…`;
    let entries;
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      entries = await parseEntriesPdf(await file.arrayBuffer(), (p, total) => {
        $('entries-status').textContent = `Lendo o PDF localmente… página ${p} de ${total}. Nada sai do aparelho.`;
      });
    } else {
      const text = await file.text();
      if (/\.json$/i.test(file.name)) entries = parseEntriesJson(text);
      else if (/\.csv$/i.test(file.name)) entries = parseCsv(text);
      else entries = parseEntriesTxt(text);
    }
    if (!entries.length) {
      $('entries-status').textContent = 'Nenhum verbete reconhecido nesse arquivo. Confira o formato (detalhes abaixo) ou tente o JSON.';
      return;
    }
    pendingImport = entries;
    const sample = entries.slice(0, 5).map((x) => x.term).join(', ');
    $('import-preview-text').textContent =
      `Prévia: ${entries.length} verbete(s) reconhecido(s) (ex.: ${sample}…). ` +
      'Confira se a contagem faz sentido antes de salvar — a leitura de PDF é melhor esforço. ' +
      'Salvar guarda só neste navegador (IndexedDB), sem sincronizar.';
    const previewBox = $('import-preview-entries');
    previewBox.innerHTML = '';
    for (const entry of entries.slice(0, 3)) {
      const block = document.createElement('article');
      block.className = 'preview-entry';
      const head = document.createElement('strong');
      head.textContent = entry.partOfSpeech ? `${entry.term} — ${entry.partOfSpeech}` : entry.term;
      const def = document.createElement('p'); def.textContent = entry.definition;
      block.append(head, def);
      if (entry.note) { const note = document.createElement('p'); note.className = 'dim'; note.textContent = entry.note; block.append(note); }
      previewBox.append(block);
    }
    $('import-preview').hidden = false;
    $('entries-status').textContent = 'Prévia pronta; nada foi salvo ainda.';
  } catch (err) {
    $('entries-status').textContent = `Falha na importação: ${err.message}`;
  }
});
$('import-confirm').addEventListener('click', async () => {
  if (!pendingImport) return;
  await saveEntries(pendingImport);
  pendingImport = null; $('import-preview').hidden = true;
  await renderEntry();
});
$('import-cancel').addEventListener('click', () => {
  pendingImport = null; $('import-preview').hidden = true;
  $('entries-status').textContent = 'Prévia descartada; nada foi salvo.';
  renderEntry();
});
$('entries-export').addEventListener('click', async () => {
  const entries = await listEntries();
  if (!entries.length) { $('entries-status').textContent = 'Nada para exportar ainda.'; return; }
  const blob = new Blob([JSON.stringify(entries.map(({ id, ...rest }) => rest), null, 2)],
    { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'daily-vibe-verbetes.json'; a.click();
  URL.revokeObjectURL(a.href);
});
$('entries-delete').addEventListener('click', async () => {
  if (!confirm('Apagar todos os verbetes importados deste navegador?')) return;
  await clearEntries();
  location.reload();
});
$('favorites-export').addEventListener('click', () => {
  if (!favs.places.length && !favs.entries.length) {
    $('favorites-status').textContent = 'Nada salvo para exportar ainda.';
    return;
  }
  const blob = new Blob([favoritesExport(favs)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'daily-vibe-salvos.json'; a.click();
  URL.revokeObjectURL(a.href);
});
$('favorites-delete').addEventListener('click', () => {
  if (!confirm('Apagar todos os lugares e verbetes salvos deste navegador?')) return;
  favs = clearFavorites();
  syncHearts(); renderSaved();
});
$('wipe-all').addEventListener('click', async () => {
  if (!confirm('Apagar verbetes, salvos, configurações e tokens do Spotify deste navegador?')) return;
  spotify.disconnect();
  favs = clearFavorites();
  localStorage.removeItem('dailyVibe.spotifyClientId');
  localStorage.removeItem('dailyVibe.spotifyPlaylistId');
  await deleteEntriesDb();
  $('wipe-status').textContent = 'Dados locais apagados. Recarregando…';
  setTimeout(() => location.reload(), 600);
});

// ---------- Início ----------
(async () => {
  try { await spotify.handleCallback(); }
  catch (e) { musicError(e.message); }
  syncHearts();
  renderSaved();
  renderPlace();
  renderEntry();
  renderMusic();
})();

// ---------- PWA: registra o service worker (shell offline) ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // Sem SW o site continua funcionando normalmente online.
    });
  });
}
