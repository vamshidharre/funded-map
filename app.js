const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);

const COLORS = {
  night: "#071018",
  land: "#163042",
  coast: "#3d6274",
  undisclosed: "#8aa0b2",
  small: "#3ecfc4",
  mid: "#e2c15a",
  large: "#ff7a59",
  label: "#d5e2ea",
  dim: "rgba(7, 16, 24, 0.45)",
};

const BANDS = [
  { id: "undisclosed", label: "Undisclosed", color: COLORS.undisclosed },
  { id: "small", label: "Under €1M", color: COLORS.small },
  { id: "mid", label: "€1M–€10M", color: COLORS.mid },
  { id: "large", label: "€10M+", color: COLORS.large },
];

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
    return [scale * rho * Math.sin(theta), scale * (rho0 - rho * Math.cos(theta))];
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

function bandOf(amount) {
  if (!amount) return "undisclosed";
  if (amount < 1_000_000) return "small";
  if (amount < 10_000_000) return "mid";
  return "large";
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

const EUROPE_IDS = new Set([
  8, 20, 40, 56, 70, 100, 112, 191, 196, 203, 208, 233, 246, 250, 276, 300, 336, 348, 352,
  372, 376, 380, 383, 428, 438, 440, 442, 470, 492, 498, 499, 528, 578, 616, 620, 642,
  674, 688, 703, 705, 724, 752, 756, 792, 804, 807, 826,
]);

const arcs = decodeArcs(topology);
const lands = [];
for (const geom of topology.objects.countries.geometries) {
  const id = +geom.id;
  if (!EUROPE_IDS.has(id)) continue;
  const polygons =
    geom.type === "Polygon" ? [geom.arcs] : geom.type === "MultiPolygon" ? geom.arcs : [];
  for (const polygon of polygons) {
    const ring = ringPoints(polygon[0], arcs);
    if (ring.length < 4) continue;
    const hitsEurope = ring.some(
      ([lon, lat]) => lon >= -25 && lon <= 45 && lat >= 27 && lat <= 72
    );
    if (!hitsEurope) continue;
    lands.push(ring.map((pt) => project(pt[0], pt[1])));
  }
}

const cities = new Map();
for (const company of companies) {
  company.band = bandOf(company.e);
  const key = `${company.c}|${company.k}`;
  if (!cities.has(key)) {
    const [x, y] = project(company.lo, company.la);
    cities.set(key, { key, city: company.c, country: company.k, x, y, list: [] });
  }
  cities.get(key).list.push(company);
}

const cityList = [...cities.values()].sort((a, b) => b.list.length - a.list.length);
for (const city of cityList) {
  city.list.forEach((company, index) => {
    const angle = index * 2.399963;
    const radius = 0.18 + Math.sqrt(index) * 0.42;
    company.x = city.x + Math.cos(angle) * radius;
    company.y = city.y + Math.sin(angle) * radius;
  });
  city.radius = 0.4 + Math.sqrt(city.list.length) * 0.42;
}

const activeBands = new Set(BANDS.map((band) => band.id));
const view = { x: 2, y: 6, scale: 8.4 };
let selected = null;
let hoverCity = null;
let dragging = false;
let dragMoved = false;
let lastPointer = null;
let width = 0;
let height = 0;

function resize() {
  width = innerWidth;
  height = innerHeight;
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function mapOffset() {
  const rail = $("rail").getBoundingClientRect();
  if (innerWidth <= 860) return { x: 0, y: rail.height * 0.18 };
  return { x: rail.width * 0.18, y: 0 };
}

function toScreen(x, y) {
  const offset = mapOffset();
  return [
    width / 2 + offset.x + (x - view.x) * view.scale,
    height / 2 + offset.y - (y - view.y) * view.scale,
  ];
}

function toWorld(sx, sy) {
  const offset = mapOffset();
  return [
    view.x + (sx - width / 2 - offset.x) / view.scale,
    view.y - (sy - height / 2 - offset.y) / view.scale,
  ];
}

function visible(company) {
  return activeBands.has(company.band);
}

function draw() {
  ctx.fillStyle = COLORS.night;
  ctx.fillRect(0, 0, width, height);

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const ring of lands) {
    ctx.beginPath();
    ring.forEach((pt, index) => {
      const [sx, sy] = toScreen(pt[0], pt[1]);
      if (index === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = COLORS.land;
    ctx.fill();
    ctx.strokeStyle = COLORS.coast;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const starSize = Math.max(1.3, Math.min(3.4, view.scale * 0.28));
  for (const company of companies) {
    if (!visible(company)) continue;
    const dimmed = selected && `${company.c}|${company.k}` !== selected.key;
    const [sx, sy] = toScreen(company.x, company.y);
    if (sx < -8 || sy < -8 || sx > width + 8 || sy > height + 8) continue;
    ctx.beginPath();
    ctx.fillStyle = dimmed ? COLORS.dim : COLORS[company.band];
    ctx.globalAlpha = dimmed ? 0.35 : 0.95;
    ctx.arc(sx, sy, company.band === "large" ? starSize * 1.25 : starSize, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (selected) {
    const [sx, sy] = toScreen(selected.x, selected.y);
    ctx.beginPath();
    ctx.strokeStyle = "#f4efe4";
    ctx.lineWidth = 1.5;
    ctx.arc(sx, sy, Math.max(16, selected.radius * view.scale + 8), 0, Math.PI * 2);
    ctx.stroke();
  }

  const labelLimit = view.scale > 10 ? 28 : 16;
  ctx.font = "600 12px 'Source Sans 3', sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const used = [];
  for (const city of cityList) {
    if (used.length >= labelLimit) break;
    if (selected && city !== selected) continue;
    const [sx, sy] = toScreen(city.x, city.y - city.radius - 0.4);
    if (sx < 20 || sy < 20 || sx > width - 80 || sy > height - 20) continue;
    const text = `${city.city} ${city.list.filter(visible).length}`;
    const tw = ctx.measureText(text).width;
    const box = [sx + 8, sy - 8, tw + 8, 16];
    const overlaps = used.some(
      (other) =>
        Math.abs(other[0] + other[2] / 2 - (box[0] + box[2] / 2)) < (other[2] + box[2]) / 2 + 6 &&
        Math.abs(other[1] + other[3] / 2 - (box[1] + box[3] / 2)) < 18
    );
    if (overlaps) continue;
    ctx.fillStyle = "rgba(7, 16, 24, 0.72)";
    ctx.fillRect(...box);
    ctx.fillStyle = hoverCity === city || selected === city ? "#f4efe4" : COLORS.label;
    ctx.fillText(text, sx + 12, sy);
    used.push(box);
  }
}

function cityAt(sx, sy) {
  const [wx, wy] = toWorld(sx, sy);
  let best = null;
  let bestDist = Infinity;
  for (const city of cityList) {
    const dist = Math.hypot(city.x - wx, city.y - wy);
    const reach = Math.max(1.6, city.radius + 0.8);
    if (dist < reach && dist < bestDist) {
      best = city;
      bestDist = dist;
    }
  }
  return best;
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
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = COLORS[company.band];
  name.textContent = company.n;
  metaLine.textContent = [showCity ? company.c : "", company.s, company.b ? "mostly debt or grant" : ""]
    .filter(Boolean)
    .join(" · ");
  amount.append(dot, document.createTextNode(`${formatEuro(company.e)} · ${formatMonth(company.d)}`));
  text.append(name, metaLine);
  link.append(text, amount);
  return link;
}

function openDrawer(title, subtitle, rows, showCity) {
  $("drawer").hidden = false;
  $("title").textContent = title;
  $("subtitle").textContent = subtitle;
  $("list").replaceChildren(...rows.slice(0, 300).map((row) => companyRow(row, showCity)));
  $("list").scrollTop = 0;
}

function openCity(city) {
  selected = city;
  const shown = city.list.filter(visible).sort((a, b) => b.e - a.e);
  openDrawer(
    `${city.city}, ${city.country}`,
    `${shown.length} ${shown.length === 1 ? "company" : "companies"} in the current color filter`,
    shown,
    false
  );
  view.x = city.x;
  view.y = city.y;
  view.scale = Math.max(view.scale, 14);
  draw();
}

function closeDrawer() {
  selected = null;
  $("drawer").hidden = true;
  $("q").value = "";
  draw();
}

function renderFilters() {
  $("filters").replaceChildren(
    ...BANDS.map((band) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = band.label;
      button.setAttribute("aria-pressed", String(activeBands.has(band.id)));
      button.addEventListener("click", () => {
        if (activeBands.has(band.id) && activeBands.size > 1) activeBands.delete(band.id);
        else activeBands.add(band.id);
        renderFilters();
        if (selected) openCity(selected);
        else draw();
      });
      return button;
    })
  );
}

$("close").addEventListener("click", closeDrawer);
addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeDrawer();
});

$("q").addEventListener("input", () => {
  const query = $("q").value.trim().toLowerCase();
  if (query.length < 2) {
    if (!query) closeDrawer();
    return;
  }
  const exact = cityList.find((city) => city.city.toLowerCase() === query);
  if (exact) {
    openCity(exact);
    return;
  }
  selected = null;
  const matches = companies
    .filter(visible)
    .filter((company) =>
      `${company.n} ${company.c} ${company.s} ${company.k}`.toLowerCase().includes(query)
    )
    .sort((a, b) => b.e - a.e);
  openDrawer(
    matches.length ? `${matches.length} ${matches.length === 1 ? "company" : "companies"}` : "Nothing found",
    matches.length
      ? matches.length > 300
        ? "First 300, largest first"
        : "Largest first"
      : "Try a city like Berlin or a field like Healthtech",
    matches,
    true
  );
  draw();
});

canvas.addEventListener("pointerdown", (event) => {
  dragging = true;
  dragMoved = false;
  lastPointer = [event.clientX, event.clientY];
  canvas.classList.add("dragging");
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  if (dragging && lastPointer) {
    const dx = event.clientX - lastPointer[0];
    const dy = event.clientY - lastPointer[1];
    if (Math.hypot(dx, dy) > 3) dragMoved = true;
    view.x -= dx / view.scale;
    view.y += dy / view.scale;
    lastPointer = [event.clientX, event.clientY];
    draw();
    return;
  }
  hoverCity = cityAt(event.clientX, event.clientY);
  canvas.style.cursor = hoverCity ? "pointer" : "grab";
});

canvas.addEventListener("pointerup", (event) => {
  dragging = false;
  canvas.classList.remove("dragging");
  lastPointer = null;
  if (dragMoved) return;
  const city = cityAt(event.clientX, event.clientY);
  if (city) openCity(city);
});

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const [wx, wy] = toWorld(event.clientX, event.clientY);
    view.scale = Math.min(36, Math.max(3.2, view.scale * (event.deltaY > 0 ? 0.9 : 1.12)));
    const [nx, ny] = toWorld(event.clientX, event.clientY);
    view.x += wx - nx;
    view.y += wy - ny;
    draw();
  },
  { passive: false }
);

addEventListener("resize", resize);

$("asof").textContent = `as of ${formatAsOf(meta.asOf)}`;
$("stats").textContent = `${meta.placed.toLocaleString("en")} companies from ${meta.rounds.toLocaleString("en")} rounds`;
renderFilters();
resize();
