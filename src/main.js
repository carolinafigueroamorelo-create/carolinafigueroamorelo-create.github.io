import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import Lenis from "lenis";
import TL from "./reel-timeline.json";

/* ───────────── helpers ───────────── */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const range = (p, a, b) => clamp((p - a) / (b - a));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const backOut = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const lerp = (a, b, t) => a + (b - a) * t;
const BLUE = new THREE.Color("#29abe2");
const BASE = import.meta.env.BASE_URL;

/* ───────────── renderer ───────────── */
const canvas = document.getElementById("world");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 400);
const fitFov = () => { camera.aspect = window.innerWidth / window.innerHeight; camera.fov = camera.aspect < 1 ? 52 : 35; camera.updateProjectionMatrix(); };
fitFov();
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const loader = new GLTFLoader();
const load = (name) => loader.loadAsync(`${BASE}models/${name}.glb`).then((g) => g.scene);
const texLoader = new THREE.TextureLoader();

/** Fit an object so its height = h and its base sits on y=0, centred on x/z. */
function normalise(obj, h) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const s = h / size.y;
  obj.scale.multiplyScalar(s);
  const box2 = new THREE.Box3().setFromObject(obj);
  const c = box2.getCenter(new THREE.Vector3());
  obj.position.x -= c.x;
  obj.position.z -= c.z;
  obj.position.y -= box2.min.y;
  return obj;
}
const wrap = (obj) => { const g = new THREE.Group(); g.add(obj); return g; };
const meshes = (obj) => { const m = []; obj.traverse((o) => o.isMesh && m.push(o)); return m; };

/* ───────────── worlds ───────────── */
const worlds = {};
if (import.meta.env.DEV) window.__worlds = worlds;

function makeScene(bg) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(bg);
  s.environment = envTex;
  return s;
}

/* 01 · ISLA ─ diorama: props drop in, camera descends from top view */
async function buildIsla() {
  const scene = makeScene("#07090c");
  scene.fog = new THREE.Fog("#07090c", 30, 75);
  scene.environmentIntensity = 0.55;

  const sun = new THREE.DirectionalLight("#ffe2b8", 3.2);
  sun.position.set(-14, 22, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 70 });
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight("#8fd6f5", "#5a4628", 1.1));

  // island: domed sand disc
  const R = 9;
  const geo = new THREE.CylinderGeometry(R, R + 0.8, 1.6, 96, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > 0.7) {
      const r2 = (x * x + z * z) / (R * R);
      pos.setY(i, y + (1 - r2) * 0.9 + Math.sin(x * 0.8) * Math.cos(z * 0.7) * 0.12);
    }
  }
  geo.computeVertexNormals();
  const sandTex = texLoader.load(`${BASE}img/arena.jpg`);
  sandTex.colorSpace = THREE.SRGBColorSpace;
  sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping;
  sandTex.repeat.set(3, 3);
  const island = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: sandTex, color: "#f1dcb0", roughness: 0.95 }));
  island.position.y = -0.8;
  island.receiveShadow = true;
  scene.add(island);
  const top = (x, z) => -0.8 + 0.8 + (1 - (x * x + z * z) / (R * R)) * 0.9;

  // water
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160, 160, 160),
    new THREE.ShaderMaterial({
      transparent: true,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uR: { value: R } }]),
      vertexShader: /* glsl */ `
        uniform float uTime; varying vec2 vXZ; varying float vH;
        #include <fog_pars_vertex>
        void main(){
          vec3 p = position;
          float h = sin(p.x*0.35 + uTime*1.1)*0.12 + cos(p.y*0.42 + uTime*0.8)*0.1;
          p.z += h; vH = h; vXZ = p.xy;
          vec4 mvPosition = modelViewMatrix * vec4(p,1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uR; varying vec2 vXZ; varying float vH;
        #include <fog_pars_fragment>
        void main(){
          float d = length(vXZ);
          vec3 deep = vec3(0.02,0.16,0.26);
          vec3 shallow = vec3(0.16,0.67,0.89);
          float shore = smoothstep(uR+7.0, uR+0.6, d);
          vec3 col = mix(deep, shallow, shore*0.85);
          float foam = smoothstep(0.55, 0.0, abs(d - (uR+1.1) - sin(uTime*1.3 + atan(vXZ.y,vXZ.x)*6.0)*0.25));
          col = mix(col, vec3(0.92,0.97,1.0), foam*0.8);
          col += vH*0.6;
          float stripes = smoothstep(0.92,1.0, sin(d*2.2 - uTime*1.6)) * shore * 0.25;
          col += stripes;
          gl_FragColor = vec4(col, 0.94);
          #include <fog_fragment>
        }`,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.35;
  scene.add(water);

  const [caja, barril, p1, p2, p3] = await Promise.all(["caja", "barril", "palmera1", "palmera2", "palmera3"].map(load));
  for (const m of [...meshes(p1), ...meshes(p2), ...meshes(p3)]) {
    m.material.alphaTest = 0.5;
    m.material.transparent = false;
    m.material.depthWrite = true;
    m.material.side = THREE.DoubleSide;
  }
  const props = [];
  const place = (src, h, x, z, rotY = 0, extraY = 0, rotZ = 0, delay = 0) => {
    const o = wrap(normalise(src.clone(true), h));
    o.position.set(x, top(x, z) + extraY - 0.05, z);
    o.rotation.set(0, rotY, rotZ);
    o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    o.userData = { y0: o.position.y, delay, s0: 1 };
    scene.add(o);
    props.push(o);
    return o;
  };
  // palms first (they grow), then crates/barrels drop
  const palms = [
    place(p1, 7.2, -3.2, -2.4, 0.4, 0, 0, 0.0),
    place(p2, 6.4, 3.6, -3.4, 2.1, 0, 0, 0.04),
    place(p3, 5.6, 1.2, 3.8, 4.2, 0, 0, 0.08),
  ];
  palms.forEach((p) => (p.userData.palm = true));
  place(caja, 1.1, -0.4, -0.2, 0.3, 0, 0, 0.16);
  place(caja, 1.1, 0.75, 0.05, -0.2, 0, 0, 0.2);
  place(caja, 1.1, 0.2, -0.05, 0.7, 1.08, 0, 0.26);
  place(caja, 1.1, -5.2, 1.6, 1.0, 0, 0, 0.3);
  place(barril, 1.05, -2.0, 1.5, 0, 0, 0, 0.34);
  place(barril, 1.05, -1.0, 2.6, 0, 0, Math.PI / 2, 0.38);
  place(barril, 1.05, 5.4, 1.0, 0.5, 0, 0, 0.42);
  place(barril, 1.05, 4.6, 2.3, 1.3, 0, Math.PI / 2, 0.46);
  place(barril, 1.05, -4.0, -5.4, 0, 0, 0, 0.5);

  const look = new THREE.Vector3(0, 3.0, 0);
  return {
    scene,
    update(p, t) {
      water.material.uniforms.uTime.value = t;
      // camera: top-down → low orbit
      const k = easeInOut(range(p, 0.0, 0.85));
      const ang = lerp(1.2, -0.75, k);
      const radius = lerp(4, 25, k);
      const height = lerp(46, 7.5, k);
      camera.position.set(Math.sin(ang) * radius, height, Math.cos(ang) * radius);
      camera.lookAt(look);
      for (const o of props) {
        const d = o.userData.delay;
        if (o.userData.palm) {
          const g = backOut(range(p, 0.05 + d, 0.28 + d));
          o.scale.setScalar(Math.max(0.0001, g));
          o.rotation.z = Math.sin(t * 0.8 + d * 10) * 0.015;
        } else {
          const f = range(p, 0.12 + d * 0.9, 0.22 + d * 0.9);
          o.visible = f > 0;
          o.position.y = o.userData.y0 + (1 - backOut(f)) * 14;
        }
      }
    },
  };
}

/* 02 · CAJA ─ crate splits into its six faces + wireframe */
async function buildCaja() {
  const scene = makeScene("#0a1018");
  scene.environmentIntensity = 0.7;
  const key = new THREE.SpotLight("#ffd9a8", 260, 40, 0.5, 0.6);
  key.position.set(-6, 9, 7);
  scene.add(key);
  const rim = new THREE.PointLight(BLUE, 90, 30);
  rim.position.set(6, 3, -6);
  scene.add(rim);
  const grid = new THREE.GridHelper(40, 40, BLUE, "#1c3446");
  grid.position.y = -2.4;
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  scene.add(grid);

  const src = normalise(await load("caja"), 3.0);
  src.updateMatrixWorld(true);
  const mesh = meshes(src)[0];
  const g = mesh.geometry.toNonIndexed();
  g.applyMatrix4(mesh.matrixWorld);
  g.translate(0, -1.5, 0);
  // group triangles by dominant normal direction
  const groups = {};
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    const ax = Math.abs(n.x) > Math.abs(n.y) && Math.abs(n.x) > Math.abs(n.z) ? "x" : Math.abs(n.y) > Math.abs(n.z) ? "y" : "z";
    // which side: use triangle centroid
    const cen = a.clone().add(b).add(c).divideScalar(3);
    const key2 = ax + (cen[ax] >= 0 ? "+" : "-");
    (groups[key2] ||= []).push(i);
  }
  const pieces = new THREE.Group();
  const mat = mesh.material;
  for (const [k, idx] of Object.entries(groups)) {
    const pg = new THREE.BufferGeometry();
    const take = (attr, size) => {
      const arr = new Float32Array(idx.length * 3 * size);
      idx.forEach((i0, j) => { for (let v = 0; v < 3; v++) for (let s = 0; s < size; s++) arr[(j * 3 + v) * size + s] = attr.array[(i0 + v) * size + s]; });
      return new THREE.BufferAttribute(arr, size);
    };
    pg.setAttribute("position", take(P, 3));
    pg.setAttribute("normal", take(N, 3));
    if (U) pg.setAttribute("uv", take(U, 2));
    const piece = new THREE.Mesh(pg, mat);
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(pg), new THREE.LineBasicMaterial({ color: BLUE, transparent: true, opacity: 0 }));
    piece.add(wire);
    const dir = new THREE.Vector3(k[0] === "x" ? 1 : 0, k[0] === "y" ? 1 : 0, k[0] === "z" ? 1 : 0).multiplyScalar(k[1] === "+" ? 1 : -1);
    piece.userData = { dir, wire, spin: new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6) };
    pieces.add(piece);
  }
  scene.add(pieces);
  return {
    scene,
    update(p, t) {
      const ex = easeInOut(range(p, 0.18, 0.62));
      const wireOn = range(p, 0.45, 0.7) * (1 - range(p, 0.9, 1));
      pieces.rotation.y = t * 0.15 + p * 2.4;
      pieces.rotation.x = 0.35 + Math.sin(t * 0.4) * 0.05;
      pieces.position.y = Math.sin(t * 0.9) * 0.08;
      for (const piece of pieces.children) {
        const u = piece.userData;
        piece.position.copy(u.dir).multiplyScalar(ex * 1.8);
        piece.rotation.set(u.spin.x * ex, u.spin.y * ex, u.spin.z * ex);
        u.wire.material.opacity = wireOn;
      }
      camera.position.set(lerp(-2.5, 3, p), lerp(1.8, 2.8, p), lerp(9.5, 10.5, ex));
      camera.lookAt(0, 0, 0);
    },
  };
}

/* shared: wireframe → clay → textured turntable (Nefertiti, Sr Luis) */
async function buildBust(name, h, bg, light) {
  const scene = makeScene(bg);
  scene.environmentIntensity = 0.35;
  const key = new THREE.SpotLight(light, 420, 40, 0.55, 0.8);
  key.position.set(-6, 8, 6);
  scene.add(key);
  const rim = new THREE.PointLight(BLUE, 120, 30);
  rim.position.set(5, 4, -5);
  scene.add(rim);
  scene.add(new THREE.AmbientLight("#ffffff", 0.08));
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.MeshStandardMaterial({ color: "#0d1117", roughness: 0.35, metalness: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 2.63, 128), new THREE.MeshBasicMaterial({ color: BLUE, transparent: true, opacity: 0.6 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  scene.add(ring);

  const model = wrap(normalise(await load(name), h));
  const layers = [];
  meshes(model).forEach((m) => {
    const tex = m.material;
    tex.transparent = true;
    const clay = new THREE.Mesh(m.geometry, new THREE.MeshStandardMaterial({ color: "#d9d6cf", roughness: 0.75, transparent: true, opacity: 0 }));
    const wire = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ color: BLUE, wireframe: true, transparent: true, opacity: 1 }));
    m.add(clay, wire);
    layers.push({ tex, clay: clay.material, wire: wire.material });
  });
  scene.add(model);
  return {
    scene,
    update(p, t) {
      model.rotation.y = -0.9 + easeInOut(p) * (Math.PI * 2 + 0.9) + Math.sin(t * 0.5) * 0.03;
      const toClay = range(p, 0.18, 0.4);
      const toTex = range(p, 0.48, 0.7);
      for (const l of layers) {
        l.wire.opacity = 1 - toClay * 0.85;
        l.clay.opacity = toClay * (1 - toTex);
        l.tex.opacity = toTex;
        l.tex.depthWrite = toTex > 0.5;
        l.clay.depthWrite = toClay > 0.5 && toTex < 0.5;
      }
      const z = easeInOut(range(p, 0.55, 1));
      camera.position.set(lerp(3, 1.2, z), lerp(h * 0.55, h * 0.66, z), lerp(h * 2.3, h * 1.7, z));
      camera.lookAt(0, lerp(h * 0.5, h * 0.6, z), 0);
    },
  };
}

/* ───────────── scroll wiring ───────────── */
const sections = [...document.querySelectorAll("main > section")];
const worldSections = sections.filter((s) => s.classList.contains("world"));
const hudWorld = document.querySelector(".hud-world");
const hudName = document.querySelector(".hud-name");
const counters = [...document.querySelectorAll("[data-count]")];
const fmt = new Intl.NumberFormat("es-CO");

function sectionProgress(el) {
  const r = el.getBoundingClientRect();
  return clamp(-r.top / (r.height - window.innerHeight));
}

let active = null;
const clock = new THREE.Clock();

function frame() {
  const t = clock.getElapsedTime();
  // HUD: section at viewport centre
  const mid = window.innerHeight / 2;
  const cur = sections.find((s) => { const r = s.getBoundingClientRect(); return r.top <= mid && r.bottom > mid; }) || sections[0];
  const idx = sections.indexOf(cur);
  hudWorld.textContent = `${String(Math.min(idx, 8)).padStart(2, "0")} / 08`;
  hudName.textContent = cur.dataset.name;

  const w = cur.dataset.world;
  active = worlds[w] ? w : null;
  canvas.style.opacity = active ? 1 : 0;
  if (active) {
    const p = sectionProgress(cur);
    worlds[active].update(p, t);
    renderer.render(worlds[active].scene, camera);
    for (const c of cur.querySelectorAll("[data-count]")) {
      const from = Number(c.dataset.from || 0);
      const to = Number(c.dataset.count);
      c.textContent = fmt.format(Math.round(lerp(from, to, easeOut(range(p, 0.15, 0.7)))));
    }
  }
  for (const [el, fn] of pinned) {
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) fn(sectionProgress(el), t);
  }
  requestAnimationFrame(frame);
}


/* ───────────── pinned HTML scenes ───────────── */


/** Scroll-linked title steps: bounds = [b1, b2, ...] where step k lives between bounds[k-1] and bounds[k]. */
const setSteps = (root, p, bounds) => root.querySelectorAll(".steps > span").forEach((s, k) => {
  const a = k === 0 ? -1 : bounds[k - 1], b = k < bounds.length ? bounds[k] : 2;
  const o = range(p, a - 0.015, a + 0.015) * (1 - range(p, b - 0.015, b + 0.015));
  s.style.opacity = o;
  s.style.transform = `translateY(${(1 - o) * (p < a + 0.015 ? 24 : -24)}px)`;
});

/* AUDIOVISUAL · editing suite driven by scroll */
function setupAV() {
  const sec = document.getElementById("audiovisual");
  const video = sec.querySelector(".monitor video");
  const monitor = sec.querySelector(".monitor");
  const ratio = sec.querySelector(".ratio");
  const tc = sec.querySelector(".tc");
  const tl = sec.querySelector(".timeline");
  const head = sec.querySelector(".playhead");
  const ruler = sec.querySelector(".ruler");
  const v1 = sec.querySelector(".t-v1 .lane");
  const v2 = sec.querySelector(".t-v2 .lane");
  const wave = sec.querySelector(".wave");
  const ring = sec.querySelector(".wall-ring");
  const cards = [...ring.children];
  const D = TL.dur;
  for (let s = 0; s <= D; s += 2.5) ruler.insertAdjacentHTML("beforeend", `<span style="left:${(s / D) * 100}%">${String(Math.floor(s)).padStart(2, "0")}s</span>`);
  const clips = [];
  TL.names.forEach((n, i) => {
    const a = TL.cuts[i], b = TL.cuts[i + 1];
    const el = document.createElement("div");
    el.className = "clip";
    el.style.left = `${(a / D) * 100}%`;
    el.style.width = `calc(${((b - a) / D) * 100}% - 2px)`;
    el.textContent = n;
    v1.appendChild(el);
    clips.push([a, b, el]);
  });
  [[0.6, 3.6, "TITLE · logo"], [7.5, 10, "KINETIC TYPE"], [11, 13, "COUNTERS"], [20, 22.5, "END CARD"]].forEach(([a, b, n]) => {
    const el = document.createElement("div");
    el.className = "clip";
    el.style.left = `${(a / D) * 100}%`;
    el.style.width = `calc(${((b - a) / D) * 100}% - 2px)`;
    el.textContent = n;
    v2.appendChild(el);
    clips.push([a, b, el]);
  });
  const bars = TL.wave.map((h) => { const i = document.createElement("i"); i.style.height = `${12 + h * 88}%`; wave.appendChild(i); return i; });
  const R = () => window.innerWidth * (window.innerWidth < 860 ? 0.62 : 0.27);
  let lastT = -1;

  return (p) => {
    // phases: A edit 0-.42 · B wall .42-.72 · C formats .72-1
    const a = range(p, 0.0, 0.4), bIn = range(p, 0.4, 0.5), bOut = range(p, 0.68, 0.76);
    setSteps(sec, p, [0.43, 0.72]);
    // scrub
    const tA = a * D;
    const tC = range(p, 0.74, 1) * 6 + 2;
    const t = p < 0.72 ? tA : tC;
    if (video.readyState >= 1 && Math.abs(t - lastT) > 0.033) { video.currentTime = Math.min(t, (video.duration || D) - 0.05); lastT = t; }
    const fps = 30, tt = Math.floor(t * fps);
    tc.textContent = `00:00:${String(Math.floor(tt / fps)).padStart(2, "0")}:${String(tt % fps).padStart(2, "0")}`;
    const laneStart = 50, laneW = tl.clientWidth - 64;
    head.style.left = `${laneStart + (tA / D) * laneW}px`;
    for (const [s, e, el] of clips) el.classList.toggle("live", tA >= s && tA < e && p < 0.43);
    const nb = Math.floor((tA / D) * bars.length);
    bars.forEach((b, i) => b.classList.toggle("past", i < nb));
    // monitor: centred in A, gone in B, back & morphing aspect in C
    const ratioK = range(p, 0.78, 0.98);
    const ar = ratioK < 0.5 ? lerp(16 / 9, 1, easeInOut(ratioK * 2)) : lerp(1, 9 / 16, easeInOut((ratioK - 0.5) * 2));
    const mobile = window.innerWidth < 860;
    const h = mobile ? Math.min(window.innerHeight * 0.4, (window.innerWidth * 0.9) / ar) : Math.min(window.innerHeight * 0.56, (window.innerWidth * 0.56) / (16 / 9));
    monitor.style.height = `${h}px`;
    monitor.style.width = `${h * ar}px`;
    monitor.style.aspectRatio = "auto";
    const mVis = 1 - bIn + bOut;
    const cx = mobile ? -50 : lerp(-22, -50, range(p, 0.72, 0.8));
    monitor.style.transform = `translate(${cx}%, -50%) scale(${0.75 + 0.25 * mVis})`;
    monitor.style.opacity = clamp(mVis);
    ratio.textContent = ar > 1.4 ? "16:9" : ar > 0.8 ? "1:1" : "9:16";
    tl.style.opacity = 1 - bIn;
    tl.style.transform = `translateY(${bIn * 60}px)`;
    // wall: coverflow ring
    const wallVis = bIn * (1 - bOut);
    ring.parentElement.style.opacity = wallVis;
    const spin = lerp(50, -50, range(p, 0.42, 0.74));
    const r = R();
    ring.style.transform = `translateZ(${-r}px) rotateY(${spin}deg)`;
    cards.forEach((c, i) => {
      const ang = (i - (cards.length - 1) / 2) * (window.innerWidth < 860 ? 46 : 34);
      c.style.transform = `rotateY(${ang}deg) translateZ(${r}px)`;
    });
  };
}

/* PERSONAJES · Klaren poses → scan → Solaris Hops → badge ring */
function setupChars() {
  const sec = document.getElementById("personajes");
  const stage = sec.querySelector(".stage");
  const poses = [...sec.querySelectorAll(".poses img")];
  const scan = sec.querySelector(".scan");
  const rig = sec.querySelector(".l-rig");
  const render = sec.querySelector(".l-render");
  const line = sec.querySelector(".scanline");
  const steps = [...sec.querySelectorAll(".scan-steps li")];
  const beach = sec.querySelector(".beach");
  const bg = sec.querySelector(".beach-bg");
  const hop = sec.querySelector(".hop");
  const ringWrap = sec.querySelector(".ring-wrap");
  const ring = sec.querySelector(".ring");
  const badges = [...ring.children];
  const dots = [...sec.querySelectorAll(".ch-dots i")];
  const title = sec.querySelector(".ch-title");
  const paper = new THREE.Color("#e9e8e4"), ink = new THREE.Color("#07090c"), tmp = new THREE.Color();

  return (p, t) => {
    const chap = p < 0.17 ? 0 : p < 0.44 ? 1 : p < 0.7 ? 2 : 3;
    setSteps(sec, p, [0.17, 0.44, 0.7]);
    dots.forEach((d, i) => d.classList.toggle("on", i === chap));
    // 1 · poses rise, then spread away
    const spread = easeInOut(range(p, 0.15, 0.24));
    poses.forEach((img, i) => {
      const k = backOut(range(p, 0.0 + i * 0.025, 0.09 + i * 0.025));
      const dir = i < 2 ? -1 : 1;
      const out = spread * (i < 2 ? 2 - i : i - 1);
      img.style.opacity = clamp(k * 1.4) * (1 - spread);
      img.style.transform = `translateY(${(1 - k) * 60 + Math.sin(t * 1.6 + i) * 0.6}vh) translateX(${dir * out * 18}vw) rotate(${(1 - k) * (i % 2 ? 8 : -8)}deg) scale(${1 - spread * 0.3})`;
    });
    // 2 · scanner: wire → rig → render
    const sIn = range(p, 0.18, 0.24), sOut = range(p, 0.42, 0.48);
    scan.style.opacity = sIn * (1 - sOut);
    scan.style.transform = `translate(-50%, -50%) scale(${0.9 + sIn * 0.1 + sOut * 0.25})`;
    const r1 = range(p, 0.25, 0.32), r2 = range(p, 0.34, 0.41);
    rig.style.clipPath = `inset(0 0 ${(1 - r1) * 100}% 0)`;
    render.style.clipPath = `inset(0 0 ${(1 - r2) * 100}% 0)`;
    const lp = r1 < 1 ? r1 : r2;
    line.style.top = `${lp * 100}%`;
    line.style.opacity = (r1 > 0 && r1 < 1) || (r2 > 0 && r2 < 1) ? 1 : 0;
    steps.forEach((s, i) => s.classList.toggle("on", i === (r2 >= 1 ? 2 : r1 >= 1 ? 1 : 0)));
    // 3 · Solaris Hops
    const bIn = range(p, 0.44, 0.52), bOut = range(p, 0.68, 0.74);
    beach.style.opacity = bIn * (1 - bOut);
    bg.style.transform = `scale(${1.25 - easeOut(range(p, 0.44, 0.68)) * 0.25})`;
    const hk = backOut(range(p, 0.5, 0.58));
    hop.style.transform = `translateX(${(1 - hk) * 70}vw) rotate(${(1 - hk) * 20 + Math.sin(t * 2) * 2}deg) translateY(${Math.sin(t * 2.4) * 8}px)`;
    // 4 · badges ring on dark
    const dk = range(p, 0.68, 0.75);
    stage.style.background = `#${tmp.copy(paper).lerp(ink, dk).getHexString()}`;
    stage.style.color = dk > 0.5 ? "#f4f4f2" : "#07090c";
    title.querySelector(".kicker").style.color = dk > 0.5 ? "rgba(244,244,242,.7)" : "";
    ringWrap.style.opacity = range(p, 0.72, 0.78);
    const rr = Math.max(Math.min(window.innerWidth * 0.32, 520), badges[0].offsetWidth * 1.75);
    ring.style.transform = `translateZ(${-rr}px) rotateX(-8deg) rotateY(${-range(p, 0.72, 1) * 300 - t * 6}deg)`;
    badges.forEach((b, i) => (b.style.transform = `rotateY(${i * 36}deg) translateZ(${rr}px)`));
  };
}

const pinned = [
  [document.getElementById("audiovisual"), setupAV()],
  [document.getElementById("personajes"), setupChars()],
];

/* ───────────── boot ───────────── */
const loaderEl = document.createElement("div");
loaderEl.className = "loader";
loaderEl.innerHTML = "<i></i>";
document.body.appendChild(loaderEl);
canvas.style.transition = "opacity .5s";

const lenis = new Lenis({ lerp: 0.09 });
function raf(time) { lenis.raf(time); requestAnimationFrame(raf); }
requestAnimationFrame(raf);
document.querySelectorAll('a[href^="#"]').forEach((a) =>
  a.addEventListener("click", (e) => { e.preventDefault(); lenis.scrollTo(a.getAttribute("href"), { duration: 1.6 }); }),
);

const modal = document.getElementById("reel-modal");
const modalVideo = modal.querySelector("video");
document.getElementById("play-reel").addEventListener("click", () => { modal.classList.add("open"); modalVideo.currentTime = 0; modalVideo.play(); });
modal.querySelector(".close").addEventListener("click", () => { modal.classList.remove("open"); modalVideo.pause(); });

window.addEventListener("resize", () => {
  fitFov();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

Promise.all([
  buildIsla().then((w) => (worlds.isla = w)),
  buildCaja().then((w) => (worlds.caja = w)),
  buildBust("nefertiti", 3.2, "#0b0807", "#ff8a5c").then((w) => (worlds.nefertiti = w)),
  buildBust("srluis", 3.4, "#0a1018", "#ffe6c7").then((w) => (worlds.srluis = w)),
])
  .catch((e) => console.error(e))
  .finally(() => {
    // compile every world once so scrolling never stalls
    for (const w of Object.values(worlds)) renderer.compile(w.scene, camera);
    loaderEl.classList.add("done");
    requestAnimationFrame(frame);
  });
