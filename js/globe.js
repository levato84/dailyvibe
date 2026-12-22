// Globo do lugar do dia — adaptação da especificação atlas.md para um cartão
// do dashboard (não é o explorador completo: sem wordmark, sem picking de
// países, sem painel de destaques). Mantém: Three.js, textura NASA Blue
// Marble, shader dia/noite com encode sRGB manual, fly-to até as coordenadas,
// drag com momentum, DPR cap 1.75, câmera responsiva, prefers-reduced-motion
// e fallback 2D/textual sem WebGL. O palco escuro fica restrito a este bloco;
// o resto do dashboard é cinza-claro/branco/preto. A rolagem (wheel) NÃO gira
// o globo aqui, para não prender a rolagem da página dentro de um cartão.
const TEXTURES = {
  day: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4d/Whole_world_-_land_and_oceans.jpg/3840px-Whole_world_-_land_and_oceans.jpg',
  night: 'https://raw.githubusercontent.com/mrdoob/three.js/master/examples/textures/planets/earth_lights_2048.png',
  spec: 'https://raw.githubusercontent.com/mrdoob/three.js/master/examples/textures/planets/earth_specular_2048.jpg',
  clouds: 'https://raw.githubusercontent.com/mrdoob/three.js/master/examples/textures/planets/earth_clouds_1024.png',
};
const AXIAL_TILT = -0.409; // 23.4°, como no atlas.md
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Ponto da superfície nas coordenadas, no espaço local da esfera do Three.js
// (mapeamento UV equirretangular padrão).
export function latLonToVec3(lat, lon, r = 1) {
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  return [r * Math.cos(la) * Math.cos(lo), r * Math.sin(la), -r * Math.cos(la) * Math.sin(lo)];
}
// Aplica Rx(pitch)·Rz(axial)·Ry(spin) ao ponto (hierarquia tilt>spin do atlas).
function applyRot([x, y, z], spin, pitch) {
  let c = Math.cos(spin), s = Math.sin(spin);
  [x, z] = [x * c + z * s, -x * s + z * c];                    // Ry(spin)
  c = Math.cos(AXIAL_TILT); s = Math.sin(AXIAL_TILT);
  [x, y] = [x * c - y * s, x * s + y * c];                     // Rz(axial)
  c = Math.cos(pitch); s = Math.sin(pitch);
  [y, z] = [y * c - z * s, y * s + z * c];                     // Rx(pitch)
  return [x, y, z];
}
// Resolve spin/pitch que trazem o pin para a frente da câmera (+z), por busca
// numérica com refinamento — preciso mesmo com a inclinação axial.
export function solveFlyTo(lat, lon) {
  const p = latLonToVec3(lat, lon);
  let spin = (-lon - 90) * Math.PI / 180, pitch = lat * Math.PI / 180;
  let best = applyRot(p, spin, pitch)[2];
  for (let step = 0.5; step > 1e-5; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [ds, dp] of [[step,0],[-step,0],[0,step],[0,-step]]) {
        const z = applyRot(p, spin + ds, pitch + dp)[2];
        if (z > best) { best = z; spin += ds; pitch += dp; improved = true; }
      }
    }
  }
  return { spin, pitch, facing: best };
}

const VERT = `
varying vec2 vUv; varying vec3 vNormalW; varying vec3 vViewDir;
void main(){
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vViewDir = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const FRAG = `
precision highp float;
uniform sampler2D dayTex, nightTex, specTex;
uniform vec3 sunDir;
varying vec2 vUv; varying vec3 vNormalW; varying vec3 vViewDir;
void main(){
  vec3 n = normalize(vNormalW);
  vec3 s = normalize(sunDir);
  float day = smoothstep(-0.32, 0.18, dot(n, s));
  vec3 dayCol = texture2D(dayTex, vUv).rgb;
  vec3 nightCol = texture2D(nightTex, vUv).rgb;
  float ocean = texture2D(specTex, vUv).r;
  vec3 hlf = normalize(s + vViewDir);
  float spec = pow(max(dot(n, hlf), 0.0), 42.0) * ocean * day;
  vec3 col = dayCol * (0.48 + 1.05 * day);
  col += nightCol * (1.0 - day) * 0.5;
  col += spec * vec3(0.7, 0.82, 1.0) * 0.28;
  col = mix(col, col * vec3(0.72, 0.86, 1.12), ocean * 0.5);
  float facing = max(dot(n, vViewDir), 0.0);
  col *= mix(0.86, 1.0, smoothstep(0.0, 0.5, facing));
  col = pow(max(col, 0.0), vec3(0.4545)); // linear -> sRGB (gotcha do atlas.md)
  gl_FragColor = vec4(col, 1.0);
}`;
const CLOUD_FRAG = `
precision highp float;
uniform sampler2D cloudsTex; uniform vec3 sunDir;
varying vec2 vUv; varying vec3 vNormalW; varying vec3 vViewDir;
void main(){
  float c = smoothstep(0.66, 0.99, texture2D(cloudsTex, vUv).r);
  float day = smoothstep(-0.05, 0.45, dot(normalize(vNormalW), normalize(sunDir)));
  gl_FragColor = vec4(vec3(0.85) * (0.5 + day * 0.5), c * day * 0.08);
}`;

export async function initGlobe({ stage, canvas, fallbackEl, lat, lon, label }) {
  const state = { autoRotate: !reducedMotion(), refly: () => {}, setAutoRotate: () => {} };
  const showFallback = (msg) => {
    drawFallback2D(canvas, lat, lon);
    if (fallbackEl) { fallbackEl.hidden = false; fallbackEl.textContent = msg; }
    stage.setAttribute('aria-label', `Mapa simplificado com pin em ${label}. ${msg}`);
  };
  let THREE;
  try {
    THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
  } catch {
    showFallback('Globo 3D indisponível (sem rede para a biblioteca). Pin nas coordenadas do lugar do dia, mostradas no cartão.');
    return state;
  }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  } catch {
    showFallback('WebGL não disponível neste navegador. Pin nas coordenadas do lugar do dia, mostradas no cartão.');
    return state;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75)); // DPR cap do atlas
  renderer.setClearAlpha(0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const tilt = new THREE.Group(); tilt.rotation.z = AXIAL_TILT;
  const spin = new THREE.Group(); tilt.add(spin); scene.add(tilt);

  const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');
  const loadTex = (url, srgb) => new Promise((resolve, reject) => {
    loader.load(url, (t) => {
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      resolve(t);
    }, undefined, reject);
  });
  let dayTex, nightTex, specTex, cloudsTex;
  try {
    [dayTex, nightTex, specTex, cloudsTex] = await Promise.all([
      loadTex(TEXTURES.day, true), loadTex(TEXTURES.night, true),
      loadTex(TEXTURES.spec, false), loadTex(TEXTURES.clouds, false),
    ]);
  } catch {
    renderer.dispose();
    showFallback('As texturas do globo não carregaram. Pin nas coordenadas do lugar do dia, mostradas no cartão.');
    return state;
  }
  const sunDir = new THREE.Vector3(0.32, 0.18, 0.95).normalize();
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 96),
    new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { dayTex: { value: dayTex }, nightTex: { value: nightTex },
                  specTex: { value: specTex }, sunDir: { value: sunDir } },
    }));
  spin.add(earth);
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(1.006, 64, 64),
    new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false,
      uniforms: { cloudsTex: { value: cloudsTex }, sunDir: { value: sunDir } },
    }));
  spin.add(clouds);

  // Pin: esfera + anel pulsante sobre a superfície, nas coordenadas do destino.
  const pinPos = new THREE.Vector3(...latLonToVec3(lat, lon, 1.012));
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.022, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  pin.position.copy(pinPos);
  const pinCore = new THREE.Mesh(new THREE.SphereGeometry(0.012, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0x111111 }));
  pinCore.position.copy(new THREE.Vector3(...latLonToVec3(lat, lon, 1.03)));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.045, 48),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.position.copy(pinPos);
  ring.lookAt(pinPos.clone().multiplyScalar(2));
  spin.add(pin, pinCore, ring);

  const target = solveFlyTo(lat, lon);
  // Começa deslocado e voa até o pin (sem animação se movimento reduzido).
  spin.rotation.y = target.spin + (reducedMotion() ? 0 : 1.4);
  tilt.rotation.x = target.pitch + (reducedMotion() ? 0 : 0.35);
  let fly = reducedMotion() ? null : {
    start: performance.now(), dur: 1600, fromSpin: spin.rotation.y, fromPitch: tilt.rotation.x,
    toSpin: target.spin, toPitch: target.pitch,
  };
  state.refly = () => {
    if (reducedMotion()) { spin.rotation.y = target.spin; tilt.rotation.x = target.pitch; return; }
    // caminho angular mais curto até o pin
    let toSpin = target.spin;
    while (toSpin - spin.rotation.y > Math.PI) toSpin -= 2 * Math.PI;
    while (toSpin - spin.rotation.y < -Math.PI) toSpin += 2 * Math.PI;
    fly = { start: performance.now(), dur: 1300, fromSpin: spin.rotation.y, fromPitch: tilt.rotation.x, toSpin, toPitch: target.pitch };
    velY = 0; velX = 0;
  };
  state.setAutoRotate = (on) => { state.autoRotate = on && !reducedMotion(); };

  // Drag com momentum (Pointer Events, como no atlas.md)
  let dragging = false, lastX = 0, lastY = 0, velY = 0, velX = 0;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; fly = null; lastX = e.clientX; lastY = e.clientY; velY = 0; velX = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    velY = dx * 0.005; velX = dy * 0.005;
    spin.rotation.y += velY;
    tilt.rotation.x = Math.max(-1.2, Math.min(1.2, tilt.rotation.x + velX));
  });
  const endDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Câmera responsiva do atlas: afasta em telas estreitas para não cortar.
    camera.position.z = Math.max(3.4, 1 / (0.86 * Math.tan(Math.PI / 12) * camera.aspect));
    camera.updateProjectionMatrix();
  }
  resize();
  new ResizeObserver(resize).observe(stage);

  let last = performance.now(), raf = 0, visible = true;
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; last = performance.now(); });
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (fly) {
      const t = (now - fly.start) / fly.dur; // relógio de parede: aba em 2º plano não trava o voo
      const k = easeInOut(Math.min(t, 1));
      spin.rotation.y = fly.fromSpin + (fly.toSpin - fly.fromSpin) * k;
      tilt.rotation.x = fly.fromPitch + (fly.toPitch - fly.fromPitch) * k;
      if (t >= 1) fly = null;
    } else if (!dragging) {
      if (state.autoRotate) spin.rotation.y += 0.02 * dt; // deriva suave, pausável
      spin.rotation.y += velY; velY *= 0.94;
      tilt.rotation.x = Math.max(-1.2, Math.min(1.2, tilt.rotation.x + velX)); velX *= 0.94;
    }
    if (!reducedMotion()) {
      clouds.rotation.y += 0.006 * dt;
      const pulse = 1 + 0.35 * Math.sin(now / 450);
      ring.scale.setScalar(pulse);
      ring.material.opacity = 0.55 + 0.35 * Math.cos(now / 450);
    }
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);
  stage.dataset.globeReady = 'true';
  return state;
}

// Fallback 2D: projeção ortográfica com graticula e pin, centrada no destino.
function drawFallback2D(canvas, lat, lon) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 300, h = canvas.clientHeight || 300;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.scale(dpr, dpr);
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.42;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.fillStyle = '#dfe7ee'; ctx.fill(); ctx.strokeStyle = '#111'; ctx.stroke();
  const la0 = lat * Math.PI / 180, lo0 = lon * Math.PI / 180;
  const proj = (laDeg, loDeg) => {
    const la = laDeg * Math.PI / 180, lo = loDeg * Math.PI / 180;
    const cosc = Math.sin(la0) * Math.sin(la) + Math.cos(la0) * Math.cos(la) * Math.cos(lo - lo0);
    if (cosc < 0) return null;
    return [cx + R * Math.cos(la) * Math.sin(lo - lo0),
            cy - R * (Math.cos(la0) * Math.sin(la) - Math.sin(la0) * Math.cos(la) * Math.cos(lo - lo0))];
  };
  ctx.strokeStyle = 'rgba(17,17,17,.35)'; ctx.lineWidth = 1;
  for (let lo = -180; lo < 180; lo += 30) {
    ctx.beginPath(); let pen = false;
    for (let la = -90; la <= 90; la += 3) { const p = proj(la, lo); if (p) { pen ? ctx.lineTo(...p) : ctx.moveTo(...p); pen = true; } else pen = false; }
    ctx.stroke();
  }
  for (let la = -60; la <= 60; la += 30) {
    ctx.beginPath(); let pen = false;
    for (let lo = -180; lo <= 180; lo += 3) { const p = proj(la, lo); if (p) { pen ? ctx.lineTo(...p) : ctx.moveTo(...p); pen = true; } else pen = false; }
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(cx, cy, 7, 0, 2 * Math.PI); ctx.fillStyle = '#111'; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 2 * Math.PI); ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.stroke();
}
