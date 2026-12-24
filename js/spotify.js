// Spotify via Authorization Code com PKCE, direto no navegador.
// Sem Client Secret (não existe segredo seguro em site estático), sem backend.
// Tokens ficam no localStorage deste navegador e podem ser apagados em
// Configurações > Desconectar. A redirect URI exata só existe depois da
// publicação: é a URL pública do Daily Vibe, mostrada nas Configurações.
export const PLAYLISTS = [
  { id: '2Jxc41vma6oYIOfopNAOWo', label: 'Playlist principal compilada por você (> Wrapped)' },
  { id: '37i9dQZF1EtoqkDjNZNcdh', label: 'Wrapped fornecida 1' },
  { id: '37i9dQZF1FamYZCcBGd99j', label: 'Wrapped fornecida 2' },
  { id: '37i9dQZF1FoFYFmAUdirXz', label: 'Wrapped fornecida 3' },
  { id: '37i9dQZEVXcXWNkSfoVajm', label: 'Wrapped fornecida 4' },
  { id: '37i9dQZF1CL78uQUkjAjHz', label: 'Wrapped fornecida 5' },
  { id: '37i9dQZEVXgQmf4ZPRDvox', label: 'Wrapped fornecida 6' },
  { id: '37i9dQZF1EUMDoJuT8yJsl', label: 'Wrapped fornecida 7' },
  { id: '37i9dQZF1F0sijgNaJdgit', label: 'Wrapped fornecida 8' },
  { id: '37i9dQZF1EjeBsvphUNPgo', label: 'Wrapped fornecida 9' },
];
export const SCOPES = [
  'playlist-read-private', 'playlist-read-collaborative',
  'streaming', 'user-read-email', 'user-read-private',
  'user-modify-playback-state', 'user-read-playback-state',
].join(' ');

const LS = {
  clientId: 'dailyVibe.spotifyClientId',
  playlistId: 'dailyVibe.spotifyPlaylistId',
  tokens: 'dailyVibe.spotifyTokens',
  verifier: 'dailyVibe.pkceVerifier',
  state: 'dailyVibe.pkceState',
};
export const redirectUri = () => `${location.origin}${location.pathname}`;
export const getClientId = () => localStorage.getItem(LS.clientId) || '';
export const setClientId = (v) => v ? localStorage.setItem(LS.clientId, v.trim()) : localStorage.removeItem(LS.clientId);
export const getPlaylistId = () => localStorage.getItem(LS.playlistId) || PLAYLISTS[0].id;
export const setPlaylistId = (v) => localStorage.setItem(LS.playlistId, v);
export const isConnected = () => !!readTokens();
export function disconnect() {
  localStorage.removeItem(LS.tokens);
  localStorage.removeItem(LS.verifier);
  localStorage.removeItem(LS.state);
}
export function parsePlaylistId(input) {
  const m = String(input || '').trim().match(/(?:playlist[/:])([A-Za-z0-9]+)/) ||
            String(input || '').trim().match(/^([A-Za-z0-9]{16,})$/);
  return m ? m[1] : '';
}

function readTokens() {
  try { return JSON.parse(localStorage.getItem(LS.tokens) || 'null'); } catch { return null; }
}
function saveTokens(t) {
  const prev = readTokens() || {};
  localStorage.setItem(LS.tokens, JSON.stringify({
    accessToken: t.access_token,
    refreshToken: t.refresh_token || prev.refreshToken || '',
    expiresAt: Date.now() + (t.expires_in || 3600) * 1000,
  }));
}
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function beginLogin() {
  const clientId = getClientId();
  if (!clientId) throw new Error('Informe o Client ID do seu app Spotify nas Configurações.');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  localStorage.setItem(LS.verifier, verifier);
  localStorage.setItem(LS.state, state);
  const params = new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri(),
    scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.assign(`https://accounts.spotify.com/authorize?${params}`);
}

// Se a URL trouxer ?code= do Spotify, troca por tokens e limpa a URL.
export async function handleCallback() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code'), error = params.get('error');
  if (!code && !error) return null;
  history.replaceState({}, '', location.pathname);
  if (error) throw new Error(`Spotify recusou a autorização (${error}).`);
  if (params.get('state') !== localStorage.getItem(LS.state)) {
    throw new Error('Estado OAuth não confere; tente conectar de novo.');
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code', code, redirect_uri: redirectUri(),
    client_id: getClientId(), code_verifier: localStorage.getItem(LS.verifier) || '',
  });
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  if (!res.ok) throw new Error(`Falha ao trocar o código por token (HTTP ${res.status}). Confira Client ID e redirect URI cadastrada.`);
  saveTokens(await res.json());
  localStorage.removeItem(LS.verifier); localStorage.removeItem(LS.state);
  return true;
}

async function accessToken() {
  const t = readTokens();
  if (!t) throw new Error('Spotify não conectado.');
  if (Date.now() < t.expiresAt - 60000) return t.accessToken;
  if (!t.refreshToken) { disconnect(); throw new Error('Sessão do Spotify expirou; conecte de novo.'); }
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', refresh_token: t.refreshToken, client_id: getClientId(),
    }),
  });
  if (!res.ok) { disconnect(); throw new Error('Não foi possível renovar o acesso ao Spotify; conecte de novo.'); }
  saveTokens(await res.json());
  return readTokens().accessToken;
}

async function api(path, options = {}) {
  const token = await accessToken();
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  if (res.status === 401) { disconnect(); throw new Error('Acesso ao Spotify expirou ou foi revogado; conecte de novo.'); }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch { /* sem corpo */ }
    if (res.status === 403) {
      throw new Error('Spotify respondeu HTTP 403 (Forbidden). Em app em development mode, confira: ' +
        '1) o seu e-mail está em Spotify for Developers > seu app > Settings > User Management ' +
        '(a allowlist é obrigatória, inclusive para o dono do app); ' +
        '2) a playlist é sua ou colaborativa — desde fev/2026 a API só devolve o conteúdo ' +
        'de playlists do próprio usuário ou colaborativas.');
    }
    throw new Error(`Spotify respondeu HTTP ${res.status}${detail ? `: ${detail}` : ''}.`);
  }
  return res.status === 204 ? null : res.json();
}

// Extrai as faixas reproduzíveis de uma página de /playlists/{id}/items.
// Desde fev/2026 (development mode) o endpoint /tracks foi removido e o
// campo virou items[].item; o fallback para items[].track mantém compat com
// respostas antigas. Episódios e faixas locais ficam de fora.
export function tracksFromItemsPage(page) {
  const out = [];
  for (const entry of page?.items || []) {
    const t = entry?.item ?? entry?.track;
    if (t && t.id && t.uri && !t.is_local && (!t.type || t.type === 'track')) out.push(t);
  }
  return out;
}

// Lê TODAS as faixas da playlist, paginando (playlists grandes têm centenas
// de faixas; usamos limit=50 e seguimos o campo `next` até acabar). Só
// funciona para playlist do próprio usuário ou colaborativa (regra fev/2026).
export async function fetchPlaylistTracks(playlistId) {
  const tracks = [];
  let url = `/playlists/${encodeURIComponent(playlistId)}/items?limit=50&fields=next,items(item(id,uri,name,type,artists(name),album(name,images),external_urls,duration_ms,is_local))`;
  let guard = 0;
  while (url && guard++ < 100) {
    const page = await api(url.replace('https://api.spotify.com/v1', ''));
    tracks.push(...tracksFromItemsPage(page));
    url = page.next;
  }
  // Deduplica por id mantendo a ordem da playlist (o sorteio é sobre faixas únicas).
  const seen = new Set();
  return tracks.filter((t) => (seen.has(t.id) ? false : seen.add(t.id)));
}
export const fetchPlaylistMeta = (playlistId) =>
  api(`/playlists/${encodeURIComponent(playlistId)}?fields=name,external_urls,items(total)`);

// --- Web Playback SDK: player compacto no navegador (exige Premium) ---
let sdkPromise = null;
function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      window.onSpotifyWebPlaybackSDKReady = () => resolve(window.Spotify);
      const s = document.createElement('script');
      s.src = 'https://sdk.scdn.co/spotify-player.js';
      s.onerror = () => reject(new Error('Não foi possível carregar o player do Spotify (sem internet?).'));
      document.head.appendChild(s);
      setTimeout(() => reject(new Error('O player do Spotify demorou demais para carregar.')), 20000);
    });
  }
  return sdkPromise;
}

export async function createPlayer({ onState, onError }) {
  const Spotify = await loadSdk();
  const player = new Spotify.Player({
    name: 'Daily Vibe',
    getOAuthToken: async (cb) => { try { cb(await accessToken()); } catch (e) { onError(e); } },
    volume: 0.8,
  });
  player.addListener('player_state_changed', (s) => { if (s) onState(s); });
  for (const ev of ['initialization_error', 'authentication_error', 'account_error', 'playback_error']) {
    player.addListener(ev, ({ message }) => onError(new Error(
      ev === 'account_error'
        ? 'O player no navegador exige Spotify Premium na conta conectada.'
        : `Player Spotify: ${message}`)));
  }
  const deviceId = await new Promise((resolve, reject) => {
    player.addListener('ready', ({ device_id }) => resolve(device_id));
    player.addListener('not_ready', () => onError(new Error('Player do Spotify ficou indisponível.')));
    player.connect().then((ok) => { if (!ok) reject(new Error('Não foi possível conectar o player do Spotify.')); });
  });
  return {
    player, deviceId,
    // Começa no contexto da playlist com offset na faixa do dia: ao terminar,
    // a reprodução segue a sequência da playlist (comportamento a confirmar
    // com a conta real após a publicação — ver README).
    async playDailyTrack(playlistId, trackUri) {
      await api(`/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          context_uri: `spotify:playlist:${playlistId}`,
          offset: { uri: trackUri },
          position_ms: 0,
        }),
      });
    },
    toggle: () => player.togglePlay(),
    next: () => player.nextTrack(),
    previous: () => player.previousTrack(),
  };
}
