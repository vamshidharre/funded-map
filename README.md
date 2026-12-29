# Where Europe raised in 2026

A night atlas of European companies that raised money in 2026. Each star is one company. Color shows how much they raised.

Live: https://vamshidharre.github.io/funded-map/

## How to read the map

- Dark water is the sea. Ink land is Europe.
- Slate stars: amount not made public
- Teal stars: under €1 million
- Gold stars: €1 million to €10 million
- Coral stars: €10 million or more

Click a city cluster to see the companies. Use the color filters to hide or show a band.

## Data

- Funding rounds: [Tech.eu Funding Explorer](https://funding.tech.eu/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), pulled from the [public API](https://funding.tech.eu/api/v1/rounds?from=2026-01-01). Amounts from multiple 2026 rounds are added per company. Includes grants and debt.
- City coordinates: [Open-Meteo geocoding](https://open-meteo.com/) (GeoNames).
- Country shapes: [world-atlas](https://github.com/topojson/world-atlas) / Natural Earth.
- Fonts: Newsreader and Source Sans 3 (SIL OFL).

A raise does not mean a company is hiring.

Refresh the dataset:

```bash
python scripts/fetch_data.py
```

Local preview:

```bash
python -m http.server 8080
```
