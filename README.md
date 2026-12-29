# Startups funded in Europe, 2026

A 3D map of European companies that raised money in 2026. One block is one company. Tap a city to see the names, or search a startup, city, or field.

Live: https://vamshidharre.github.io/funded-map/

## How to read the map

- Pale shapes are the land.
- Each dark block is one funded company.
- Orange blocks and labels are Germany.

## Data

- Funding rounds: [Tech.eu Funding Explorer](https://funding.tech.eu/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), pulled from the [public API](https://funding.tech.eu/api/v1/rounds?from=2026-01-01). Amounts from multiple 2026 rounds are added per company. Includes grants and debt.
- City coordinates: [Open-Meteo geocoding](https://open-meteo.com/) (GeoNames).
- Country shapes: [world-atlas](https://github.com/topojson/world-atlas) / Natural Earth.
- 3D: [three.js](https://threejs.org/) (MIT).
- Fonts: Newsreader and Source Sans 3 (SIL OFL).

Got funded does not mean a company is hiring.

Refresh the dataset:

```bash
python scripts/fetch_data.py
```

Local preview:

```bash
python -m http.server 8080
```
