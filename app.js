const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);

const COLORS = {
  sea: "#d5dee4",
  land: "#f3f0e8",
  coast: "#9aa8b1",
  tile: "#1c3348",
  active: "#c4512c",
  dim: "#b7c2c9",
  label: "#1c3348",
};

const TILE = 0.24;
const GAP = 0.05;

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
  const key = `${company.c}|${company.k}`;
  if (!cities.has(key)) {
    const [x, y] = project(company.lo, company.la);
    cities.set(key, { key, city: company.c, country: company.k, x, y, list: [] });
  }
  cities.get(key).list.push(company);
}

const cityList = [...cities.values()].sort((a, b) => b.list.length - a.list.length);
for (const city of cityList) {
  const count = city.list.length;
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const step = TILE + GAP;
  const width = cols * step - GAP;
  const height = rows * step - GAP;
  city.list.forEach((company, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    company.x = city.x - width / 2 + col * step;
    company.y = city.y + height / 2 - row * step;
  });
  city.w = width;
  city.h = height;
}

const view = { x: 2, y: 6, scale: 10.4 };
let selected = null;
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
  if (innerWidth <= 860) return { x: 0, y: rail.height * 0.2 };
  return { x: rail.width * 0.16, y: 0 };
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

function draw() {
  ctx.fillStyle = COLORS.sea;
  ctx.fillRect(0, 0, width, height);

  ctx.lineJoin = "round";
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

  const size = Math.max(2, TILE * view.scale);
  for (const city of cityList) {
    const active = selected && city === selected;
    const dimmed = selected && !active;
    ctx.fillStyle = active ? COLORS.active : dimmed ? COLORS.dim : COLORS.tile;
    for (const company of city.list) {
      const [sx, sy] = toScreen(company.x, company.y + TILE);
      if (sx < -size || sy < -size || sx > width + size || sy > height + size) continue;
      ctx.fillRect(sx, sy, size, size);
    }
  }

  const labelLimit = view.scale > 11 ? 24 : 14;
  ctx.font = "600 12px 'Source Sans 3', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const used = [];
  for (const city of cityList) {
    if (used.length >= labelLimit) break;
    if (selected && city !== selected) continue;
    const [sx, sy] = toScreen(city.x, city.y - city.h / 2 - 0.55);
    if (sx < 24 || sy < 16 || sx > width - 24 || sy > height - 24) continue;
    const text = `${city.city} ${city.list.length}`;
    const tw = ctx.measureText(text).width;
    const overlaps = used.some(
      (other) => Math.abs(other[0] - sx) < (other[1] + tw) / 2 + 8 && Math.abs(other[2] - sy) < 16
    );
    if (overlaps) continue;
    ctx.fillStyle = "rgba(247, 245, 240, 0.88)";
    ctx.fillRect(sx - tw / 2 - 3, sy + 2, tw + 6, 15);
    ctx.fillStyle = selected === city ? COLORS.active : COLORS.label;
    ctx.fillText(text, sx, sy + 4);
    used.push([sx, tw, sy]);
  }
}

function cityAt(sx, sy) {
  const [wx, wy] = toWorld(sx, sy);
  let best = null;
  let bestDist = Infinity;
  for (const city of cityList) {
    const dx = Math.abs(wx - city.x) - city.w / 2;
    const dy = Math.abs(wy - city.y) - city.h / 2;
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    const inside = dx <= 0 && dy <= 0;
    const dist = inside ? 0 : outside;
    if (dist < 1.2 && dist < bestDist) {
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
  name.textContent = company.n;
  metaLine.textContent = [showCity ? company.c : "", company.s, company.b ? "mostly debt or grant" : ""]
    .filter(Boolean)
    .join(" · ");
  amount.textContent = `${formatEuro(company.e)} · ${formatMonth(company.d)}`;
  text.append(name, metaLine);
  link.append(text, amount);
  return link;
}

function markCityButtons() {
  for (const button of $("cities").querySelectorAll("button")) {
    if (selected && button.dataset.key === selected.key) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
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
  const rows = [...city.list].sort((a, b) => b.e - a.e);
  openDrawer(
    `${city.city}, ${city.country}`,
    `${rows.length} ${rows.length === 1 ? "company" : "companies"} raised money in 2026`,
    rows,
    false
  );
  view.x = city.x;
  view.y = city.y;
  view.scale = Math.max(view.scale, 16);
  markCityButtons();
  draw();
}

function closeDrawer() {
  selected = null;
  $("drawer").hidden = true;
  $("q").value = "";
  markCityButtons();
  draw();
}

function renderCityList() {
  $("cities").replaceChildren(
    ...cityList.slice(0, 40).map((city) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.key = city.key;
      button.innerHTML = `<b>${city.city}</b><span>${city.list.length}</span>`;
      button.addEventListener("click", () => openCity(city));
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
  markCityButtons();
  const matches = companies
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
  if (!dragging || !lastPointer) {
    canvas.style.cursor = cityAt(event.clientX, event.clientY) ? "pointer" : "grab";
    return;
  }
  const dx = event.clientX - lastPointer[0];
  const dy = event.clientY - lastPointer[1];
  if (Math.hypot(dx, dy) > 3) dragMoved = true;
  view.x -= dx / view.scale;
  view.y += dy / view.scale;
  lastPointer = [event.clientX, event.clientY];
  draw();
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
    view.scale = Math.min(40, Math.max(3.4, view.scale * (event.deltaY > 0 ? 0.9 : 1.12)));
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
renderCityList();
resize();
