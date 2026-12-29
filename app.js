import * as THREE from "three";
import { OrbitControls } from "./lib/OrbitControls.js";

const SEA = 0xc5d0d6;
const LAND = 0xf4f0e6;
const LAND_SIDE = 0xcfc4b0;
const BORDER = 0xb7ad9c;
const BLOCK = 0x1b2430;
const ACCENT = 0xc45c26;

const GRID = 0.38;
const BLOCK_H = 0.32;
const YEAR_START = Date.parse("2026-01-01");

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const [companies, meta, topology] = await Promise.all(
  ["data.json", "meta.json", "countries-50m.json"].map((url) =>
    fetch(url).then((res) => res.json())
  )
);

function projectFactory() {
  const rad = Math.PI / 180;
  const lat1 = 43 * rad;
  const lat2 = 62 * rad;
  const lat0 = 50 * rad;
  const lon0 = 10 * rad;
  const n =
    Math.log(Math.cos(lat1) / Math.cos(lat2)) /
    Math.log(Math.tan(Math.PI / 4 + lat2 / 2) / Math.tan(Math.PI / 4 + lat1 / 2));
  const f = (Math.cos(lat1) * Math.tan(Math.PI / 4 + lat1 / 2) ** n) / n;
  const rho0 = f / Math.tan(Math.PI / 4 + lat0 / 2) ** n;
  const scale = 100;
  return (lon, lat) => {
    const rho = f / Math.tan(Math.PI / 4 + (lat * rad) / 2) ** n;
    const theta = n * (lon * rad - lon0);
    return [scale * rho * Math.sin(theta), -scale * (rho0 - rho * Math.cos(theta))];
  };
}

const project = projectFactory();

function decodeArcs(topo) {
  const { scale, translate } = topo.transform;
  return topo.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

function ringPoints(indices, arcs) {
  return indices.flatMap((index, ringIndex) => {
    const arc = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
    return ringIndex ? arc.slice(1) : arc;
  });
}

function clipRing(points) {
  const bounds = [
    [0, -25.5, 1],
    [0, 45.5, -1],
    [1, 27.4, 1],
    [1, 71.6, -1],
  ];
  for (const [axis, limit, sign] of bounds) {
    const next = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const aIn = sign * (a[axis] - limit) >= 0;
      const bIn = sign * (b[axis] - limit) >= 0;
      if (aIn) next.push(a);
      if (aIn !== bIn) {
        const t = (limit - a[axis]) / (b[axis] - a[axis]);
        next.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
    points = next;
    if (!points.length) break;
  }
  return points;
}

function formatEuro(amount) {
  if (!amount) return "undisclosed";
  if (amount >= 1e9) return `€${(amount / 1e9).toFixed(1)}B`;
  if (amount >= 1e6) {
    const value = amount / 1e6;
    return `€${value.toFixed(value < 10 ? 1 : 0).replace(".0", "")}M`;
  }
  return `€${Math.round(amount / 1e3)}K`;
}

function formatMonth(date) {
  return new Date(date).toLocaleDateString("en", { month: "short", timeZone: "UTC" });
}

function formatAsOf(date) {
  return new Date(date).toLocaleDateString("en", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

const width = innerWidth;
const height = innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(width, height);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(SEA);
scene.fog = new THREE.Fog(SEA, 95, 190);

const camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 600);
scene.add(new THREE.HemisphereLight(0xffffff, 0xc9c0b0, 2.05));
const sun = new THREE.DirectionalLight(0xffffff, 2.15);
sun.position.set(-42, 72, 28);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {
  left: -64,
  right: 64,
  top: 64,
  bottom: -64,
  near: 1,
  far: 200,
});
sun.shadow.bias = -0.0006;
scene.add(sun);

const landMat = new THREE.MeshLambertMaterial({ color: LAND });
const sideMat = new THREE.MeshLambertMaterial({ color: LAND_SIDE });
const arcs = decodeArcs(topology);

for (const geom of topology.objects.countries.geometries) {
  if (+geom.id === 304) continue;
  const polygons =
    geom.type === "Polygon" ? [geom.arcs] : geom.type === "MultiPolygon" ? geom.arcs : [];
  for (const polygon of polygons) {
    const clipped = clipRing(ringPoints(polygon[0], arcs));
    if (clipped.length < 4) continue;
    const projected = clipped.map((pt) => project(pt[0], pt[1]));
    const shape = new THREE.Shape(projected.map((pt) => new THREE.Vector2(pt[0], -pt[1])));
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false }), [
      landMat,
      sideMat,
    ]);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.5;
    mesh.receiveShadow = true;
    scene.add(mesh);
    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(
        projected.map((pt) => new THREE.Vector3(pt[0], 0.012, pt[1]))
      ),
      new THREE.LineBasicMaterial({ color: BORDER })
    );
    scene.add(outline);
  }
}

const occupied = new Map();
companies.forEach((company, index) => {
  const [x, z] = project(company.lo, company.la);
  const cx = Math.round(x / GRID);
  const cz = Math.round(z / GRID);
  let best = Infinity;
  let chosen = [cx, cz, 0, `${cx},${cz}`];
  for (let i = -7; i <= 7; i += 1) {
    for (let j = -7; j <= 7; j += 1) {
      const key = `${cx + i},${cz + j}`;
      const height = occupied.get(key) || 0;
      const cost = Math.hypot(i, j) * 2.5 + height * 0.64;
      if (cost < best) {
        best = cost;
        chosen = [cx + i, cz + j, height, key];
      }
    }
  }
  occupied.set(chosen[3], chosen[2] + 1);
  company.index = index;
  company.pos = [chosen[0] * GRID, (chosen[2] + 0.5) * BLOCK_H, chosen[1] * GRID];
  const day = Math.max(0, (Date.parse(company.d) - YEAR_START) / 86400000 / 363);
  company.appear = Math.min(1, day) * 0.9 + ((index * 7919) % 97) / 97 * 0.08;
});

const blocks = new THREE.InstancedMesh(
  new THREE.BoxGeometry(GRID * 0.86, BLOCK_H * 0.9, GRID * 0.86),
  new THREE.MeshLambertMaterial(),
  companies.length
);
blocks.castShadow = true;
blocks.receiveShadow = true;
blocks.frustumCulled = false;
scene.add(blocks);

const matrix = new THREE.Matrix4();
const color = new THREE.Color();
const blockColor = new THREE.Color(BLOCK);
const accentColor = new THREE.Color(ACCENT);

const controls = new OrbitControls(camera, renderer.domElement);
const home = project(8.4, 50.2);
const fit = () => (innerWidth / innerHeight < 0.8 ? 1.18 : 0.9);
controls.target.set(home[0], 0, home[1] + 2);
camera.position.set(home[0] - 3, 34 * fit(), home[1] + 32 * fit());
Object.assign(controls, {
  enableDamping: true,
  maxPolarAngle: 1.25,
  minDistance: 6,
  maxDistance: 110,
  zoomToCursor: true,
});
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
controls.mouseButtons = {
  LEFT: THREE.MOUSE.PAN,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.ROTATE,
};
controls.screenSpacePanning = false;

let dirty = true;
let highlight = "Germany";
let selected = null;
let fly = null;
let intro = reduceMotion ? 2 : 0;
controls.addEventListener("change", () => {
  dirty = true;
});

const cities = new Map();
for (const company of companies) {
  const key = `${company.c}|${company.k}`;
  if (!cities.has(key)) {
    cities.set(key, { city: company.c, country: company.k, list: [], top: 0 });
  }
  const city = cities.get(key);
  city.list.push(company);
  city.top = Math.max(city.top, company.pos[1]);
}

const cityList = [...cities.values()].sort((a, b) => b.list.length - a.list.length);
for (const city of cityList) {
  const [x, z] = project(city.list[0].lo, city.list[0].la);
  city.anchor = new THREE.Vector3(x, city.top + 0.95, z);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = `${city.city} ${city.list.length}`;
  if (city.country === "Germany") button.className = "de";
  button.hidden = true;
  button.addEventListener("click", () => openCity(city));
  $("labels").append(button);
  city.button = button;
}

function companyRow(company, showCity) {
  const link = document.createElement("a");
  link.href = `https://funding.tech.eu/companies/${company.u}`;
  link.target = "_blank";
  link.rel = "noopener";
  const text = document.createElement("div");
  const name = document.createElement("b");
  const metaLine = document.createElement("span");
  const amount = document.createElement("i");
  name.textContent = company.n;
  metaLine.textContent = [showCity ? company.c : "", company.s, company.b ? "mostly debt or grant" : ""]
    .filter(Boolean)
    .join(" · ");
  amount.textContent = `${formatEuro(company.e)} · ${formatMonth(company.d)}`;
  text.append(name, metaLine);
  link.append(text, amount);
  return link;
}

function showSheet(title, subtitle, rows, showCity) {
  $("title").hidden = false;
  $("list").hidden = false;
  $("close").hidden = false;
  $("title").textContent = title;
  const small = document.createElement("small");
  small.textContent = subtitle;
  $("title").append(small);
  $("list").replaceChildren(...rows.slice(0, 300).map((row) => companyRow(row, showCity)));
  $("list").scrollTop = 0;
}

function openCity(city) {
  selected = city;
  highlight = city.country;
  const target = city.anchor.clone();
  const stack = Math.max(3, city.top);
  target.y = stack * 0.32;
  if (innerWidth < 800) target.z += stack * 0.55 + 1;
  fly = {
    fromTarget: controls.target.clone(),
    toTarget: target,
    fromCam: camera.position.clone(),
    toCam: target.clone().add(new THREE.Vector3(-1, 8 + stack * 1.15, 9 + stack * 1.25)),
    started: performance.now(),
  };
  const count = city.list.length;
  showSheet(
    `${city.city}, ${city.country}`,
    `${count} ${count === 1 ? "startup" : "startups"} funded in 2026, largest first`,
    [...city.list].sort((a, b) => b.e - a.e),
    false
  );
  dirty = true;
}

function closeSheet() {
  selected = null;
  highlight = "Germany";
  $("q").value = "";
  $("title").hidden = true;
  $("list").hidden = true;
  $("close").hidden = true;
  dirty = true;
}

$("close").addEventListener("click", closeSheet);
addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeSheet();
});

$("q").addEventListener("input", () => {
  const query = $("q").value.trim().toLowerCase();
  dirty = true;
  if (query.length < 2) {
    if (!query) closeSheet();
    return;
  }
  selected = null;
  const exact = cityList.find((city) => city.city.toLowerCase() === query);
  if (exact) {
    openCity(exact);
    return;
  }
  const matches = companies
    .filter((company) =>
      `${company.n} ${company.c} ${company.s} ${company.k}`.toLowerCase().includes(query)
    )
    .sort((a, b) => b.e - a.e);
  showSheet(
    matches.length ? `${matches.length} ${matches.length === 1 ? "startup" : "startups"}` : "Nothing found",
    matches.length
      ? matches.length > 300
        ? "First 300, largest first"
        : "Largest first"
      : "Try a city like Berlin or a field like Health",
    matches,
    true
  );
});

const raycaster = new THREE.Raycaster();
let pointerDown = null;
renderer.domElement.addEventListener("pointerdown", (event) => {
  pointerDown = [event.clientX, event.clientY];
});
renderer.domElement.addEventListener("pointerup", (event) => {
  if (!pointerDown) return;
  const moved = Math.hypot(event.clientX - pointerDown[0], event.clientY - pointerDown[1]);
  pointerDown = null;
  if (moved > 8) return;
  raycaster.setFromCamera(
    new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2),
    camera
  );
  const hit = raycaster.intersectObject(blocks)[0];
  if (!hit) return;
  const company = companies[hit.instanceId];
  openCity(cities.get(`${company.c}|${company.k}`));
});

function draw(progress) {
  companies.forEach((company, index) => {
    const appear = (progress - company.appear) / 0.04;
    if (appear <= 0) {
      matrix.makeScale(0, 0, 0);
    } else {
      const t = Math.min(1, appear);
      const drop = (1 - t) * (1 - t) * 7;
      matrix.makeTranslation(company.pos[0], company.pos[1] + drop, company.pos[2]);
    }
    blocks.setMatrixAt(index, matrix);
    color.copy(blockColor);
    if (highlight && (highlight === company.k || highlight === company.c)) {
      color.lerp(accentColor, 1);
    }
    blocks.setColorAt(index, color);
  });
  blocks.instanceMatrix.needsUpdate = true;
  if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;

  const distance = camera.position.distanceTo(controls.target);
  scene.fog.near = distance * 1.15;
  scene.fog.far = distance * 1.15 + 48;
  renderer.render(scene, camera);
}

function placeLabels() {
  const used = [];
  const projected = new THREE.Vector3();
  const sheetTop = $("sheet").getBoundingClientRect().top;
  const searching = $("q").value.trim().length >= 2;
  for (const city of cityList) {
    projected.copy(city.anchor).project(camera);
    const x = ((projected.x + 1) / 2) * innerWidth;
    const y = ((1 - projected.y) / 2) * innerHeight;
    const labelWidth = city.city.length * 8 + 52;
    let visible =
      (!selected || city === selected) &&
      !searching &&
      projected.z < 1 &&
      x > labelWidth / 2 &&
      x < innerWidth - labelWidth / 2 &&
      y > 86 &&
      y < sheetTop - 18 &&
      used.length < 14;
    if (visible) {
      for (const other of used) {
        if (Math.abs(other[0] - x) < (other[2] + labelWidth) / 2 + 4 && Math.abs(other[1] - y) < 38) {
          visible = false;
          break;
        }
      }
    }
    city.button.hidden = !visible;
    if (visible) {
      used.push([x, y, labelWidth]);
      city.button.style.left = `${x}px`;
      city.button.style.top = `${y}px`;
    }
  }
}

function paint() {
  draw(intro);
  placeLabels();
}

addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  dirty = true;
});

$("asof").textContent = `as of ${formatAsOf(meta.asOf)}`;
$("stats").textContent = `${meta.placed.toLocaleString("en")} companies mapped from ${meta.rounds.toLocaleString("en")} rounds`;

const introStart = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  if (intro < 1.05) {
    intro = Math.min(1.05, (now - introStart) / 1400);
    dirty = true;
  }
  if (fly) {
    const t = Math.min(1, (now - fly.started) / (reduceMotion ? 1 : 900));
    const ease = t * t * (3 - 2 * t);
    controls.target.lerpVectors(fly.fromTarget, fly.toTarget, ease);
    camera.position.lerpVectors(fly.fromCam, fly.toCam, ease);
    dirty = true;
    if (t === 1) fly = null;
  }
  controls.update();
  if (dirty) {
    dirty = false;
    paint();
  }
}

blocks.computeBoundingSphere();
requestAnimationFrame(loop);
