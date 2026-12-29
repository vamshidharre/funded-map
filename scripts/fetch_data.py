#!/usr/bin/env python3
"""Pull 2026 European funding rounds from Tech.eu and place companies on a map.

Data: Tech.eu Funding Explorer, CC BY 4.0.
https://funding.tech.eu/api/v1/rounds
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "work"
OUT = ROOT / "data.json"
META = ROOT / "meta.json"

API = "https://funding.tech.eu/api/v1/rounds"
GEO = "https://geocoding-api.open-meteo.com/v1/search"
UA = "funded-map/1.0 (personal GitHub Pages map; attribution Tech.eu Funding Explorer)"

COUNTRY_ISO = {
    "Albania": "AL",
    "Andorra": "AD",
    "Armenia": "AM",
    "Austria": "AT",
    "Azerbaijan": "AZ",
    "Belarus": "BY",
    "Belgium": "BE",
    "Bosnia and Herzegovina": "BA",
    "Bulgaria": "BG",
    "Croatia": "HR",
    "Cyprus": "CY",
    "Czechia": "CZ",
    "Czech Republic": "CZ",
    "Denmark": "DK",
    "Estonia": "EE",
    "Finland": "FI",
    "France": "FR",
    "Georgia": "GE",
    "Germany": "DE",
    "Greece": "GR",
    "Hungary": "HU",
    "Iceland": "IS",
    "Ireland": "IE",
    "Israel": "IL",
    "Italy": "IT",
    "Kosovo": "XK",
    "Latvia": "LV",
    "Liechtenstein": "LI",
    "Lithuania": "LT",
    "Luxembourg": "LU",
    "Malta": "MT",
    "Moldova": "MD",
    "Monaco": "MC",
    "Montenegro": "ME",
    "Netherlands": "NL",
    "North Macedonia": "MK",
    "Norway": "NO",
    "Poland": "PL",
    "Portugal": "PT",
    "Romania": "RO",
    "Serbia": "RS",
    "Slovakia": "SK",
    "Slovenia": "SI",
    "Spain": "ES",
    "Sweden": "SE",
    "Switzerland": "CH",
    "Türkiye": "TR",
    "Turkey": "TR",
    "UK": "GB",
    "United Kingdom": "GB",
    "Ukraine": "UA",
}

COUNTRY_LABEL = {
    "UK": "United Kingdom",
    "United Kingdom": "United Kingdom",
    "Czech Republic": "Czechia",
    "Turkey": "Türkiye",
}

DEBT_STAGES = {"Debt", "Grant"}


def get_json(url: str, retries: int = 6) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    delay = 2.0
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            if err.code == 429:
                wait = int(err.headers.get("retry-after") or delay)
                print(f"rate limited, waiting {wait}s")
                time.sleep(wait)
                delay = min(delay * 2, 60)
                continue
            if err.code >= 500 and attempt < retries - 1:
                time.sleep(delay)
                delay = min(delay * 2, 30)
                continue
            raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == retries - 1:
                raise
            time.sleep(delay)
            delay = min(delay * 2, 30)
    raise RuntimeError(f"failed to fetch {url}")


def fetch_rounds() -> list[dict]:
    WORK.mkdir(exist_ok=True)
    cache = WORK / "rounds.json"
    if cache.exists():
        cached = json.loads(cache.read_text(encoding="utf-8"))
        print(f"loaded {len(cached)} cached rounds")
        return cached

    rounds: list[dict] = []
    after = None
    page = 0
    while True:
        params = {"from": "2026-01-01", "to": "2026-12-31", "limit": "100"}
        if after:
            params["after"] = after
        url = API + "?" + urllib.parse.urlencode(params)
        payload = get_json(url)
        batch = payload.get("data") or []
        rounds.extend(batch)
        page += 1
        print(f"page {page}: +{len(batch)} rounds (total {len(rounds)})")
        after = payload.get("nextCursor")
        if not after or not batch:
            break
        time.sleep(0.55)
    cache.write_text(json.dumps(rounds, ensure_ascii=False), encoding="utf-8")
    return rounds


def clean_city(value: str | None) -> str:
    if not value:
        return ""
    city = " ".join(str(value).replace("\u00a0", " ").split())
    aliases = {
        "Milano": "Milan",
        "München": "Munich",
        "Koeln": "Cologne",
        "Köln": "Cologne",
        "Wien": "Vienna",
        "Praha": "Prague",
        "Bruxelles": "Brussels",
        "Brussel": "Brussels",
        "Lisboa": "Lisbon",
        "Warszawa": "Warsaw",
        "Genève": "Geneva",
        "Geneve": "Geneva",
        "Zürich": "Zurich",
        "Malmo": "Malmö",
        "Malmoe": "Malmö",
        "Copenhagen K": "Copenhagen",
        "London, UK": "London",
        "Aargau": "Aarau",
        "Bollène Cedex": "Bollene",
        "East Yorkshire": "Kingston upon Hull",
        "Garching Bei München": "Garching",
        "Halle an der Saale": "Halle",
        "Harju County": "Tallinn",
        "Hertfordshire": "St Albans",
        "Hovedstaden": "Copenhagen",
        "Leamington Spa": "Royal Leamington Spa",
        "Ljubljiana": "Ljubljana",
        "Montepellier": "Montpellier",
        "North Brabant": "Eindhoven",
        "North Tyneside": "Newcastle upon Tyne",
        "Obwalden": "Sarnen",
        "Pays de la Loire": "Nantes",
        "Podkarpackie": "Rzeszow",
        "South Tyrolean": "Bolzano",
        "Twente": "Enschede",
        "Vorarlberg": "Bregenz",
        "West Midlands": "Birmingham",
    }
    return aliases.get(city, city)


def country_name(raw: str | None) -> str:
    if not raw:
        return ""
    return COUNTRY_LABEL.get(raw, raw)


def geocode_cities(pairs: list[tuple[str, str]]) -> dict[str, dict]:
    WORK.mkdir(exist_ok=True)
    cache_path = WORK / "geocode.json"
    cache: dict[str, dict] = {}
    if cache_path.exists():
        cache = json.loads(cache_path.read_text(encoding="utf-8"))

    missing = []
    for city, country in pairs:
        key = f"{city}|{country}"
        if key in cache and cache[key].get("lat") is not None:
            continue
        iso = COUNTRY_ISO.get(country, "")
        query = {
            "name": city,
            "count": "8",
            "language": "en",
            "format": "json",
        }
        if iso:
            query["country"] = iso
        url = GEO + "?" + urllib.parse.urlencode(query)
        try:
            payload = get_json(url)
        except Exception as exc:  # noqa: BLE001
            print(f"geocode fail {city}, {country}: {exc}")
            cache[key] = {"lat": None, "lon": None}
            missing.append(key)
            continue
        results = payload.get("results") or []
        pick = None
        for row in results:
            if iso and row.get("country_code") and row["country_code"].upper() != iso:
                continue
            pick = row
            break
        if not pick and results:
            pick = results[0]
        if pick:
            cache[key] = {
                "lat": pick.get("latitude"),
                "lon": pick.get("longitude"),
                "name": pick.get("name"),
                "country": pick.get("country"),
            }
        else:
            cache[key] = {"lat": None, "lon": None}
            missing.append(key)
            print(f"no geocode: {city}, {country}")
        time.sleep(0.12)
        if len(cache) % 25 == 0:
            cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")

    cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"geocoded {len(pairs)} city/country pairs, unmatched {len(missing)}")
    return cache


def slug_from_page(url: str) -> str:
    return url.rstrip("/").rsplit("/", 1)[-1]


def build(rounds: list[dict]) -> tuple[list[dict], dict]:
    companies: dict[str, dict] = {}
    latest_date = "2026-01-01"
    for rnd in rounds:
        company = rnd.get("company") or {}
        cid = company.get("id")
        if not cid:
            continue
        date = rnd.get("date") or ""
        if date > latest_date:
            latest_date = date
        rec = companies.get(cid)
        if rec is None:
            rec = {
                "id": cid,
                "name": company.get("name") or "Unknown",
                "city": clean_city(company.get("city")),
                "country": country_name(company.get("country")),
                "page": company.get("pageUrl") or "",
                "sectors": list(company.get("sectors") or []),
                "amount": 0.0,
                "disclosed": False,
                "debtish": True,
                "latest": date,
                "rounds": 0,
            }
            companies[cid] = rec
        rec["rounds"] += 1
        rec["latest"] = max(rec["latest"], date)
        amount = rnd.get("amountEur")
        if isinstance(amount, (int, float)):
            rec["amount"] += float(amount)
            rec["disclosed"] = True
        stage = rnd.get("stage") or ""
        if stage not in DEBT_STAGES:
            rec["debtish"] = False
        for sector in company.get("sectors") or []:
            if sector not in rec["sectors"]:
                rec["sectors"].append(sector)
        if not rec["city"]:
            rec["city"] = clean_city(company.get("city"))
        if not rec["country"]:
            rec["country"] = country_name(company.get("country"))

    pairs = sorted({(c["city"], c["country"]) for c in companies.values() if c["city"] and c["country"]})
    geo = geocode_cities(pairs)

    placed = []
    skipped_no_city = 0
    skipped_no_geo = 0
    for rec in companies.values():
        if not rec["city"] or not rec["country"]:
            skipped_no_city += 1
            continue
        hit = geo.get(f"{rec['city']}|{rec['country']}") or {}
        lat, lon = hit.get("lat"), hit.get("lon")
        if lat is None or lon is None:
            skipped_no_geo += 1
            continue
        # Europe bounding box, including Türkiye, Israel, Iceland, Canaries fringe
        if not (-25.5 <= lon <= 45.5 and 27.4 <= lat <= 71.6):
            skipped_no_geo += 1
            continue
        placed.append(
            {
                "n": rec["name"],
                "c": rec["city"],
                "k": rec["country"],
                "s": rec["sectors"][0] if rec["sectors"] else "",
                "e": round(rec["amount"]) if rec["disclosed"] else 0,
                "d": rec["latest"],
                "b": rec["debtish"],
                "u": slug_from_page(rec["page"]) if rec["page"] else rec["id"],
                "lo": round(float(lon), 4),
                "la": round(float(lat), 4),
            }
        )

    placed.sort(key=lambda row: (-row["e"], row["n"]))
    meta = {
        "source": "Tech.eu Funding Explorer",
        "sourceUrl": "https://funding.tech.eu/",
        "apiUrl": "https://funding.tech.eu/api/v1/rounds?from=2026-01-01",
        "license": "CC BY 4.0",
        "asOf": latest_date,
        "year": 2026,
        "rounds": len(rounds),
        "companies": len(companies),
        "placed": len(placed),
        "skippedNoCity": skipped_no_city,
        "skippedNoGeo": skipped_no_geo,
    }
    return placed, meta


def main() -> None:
    rounds = fetch_rounds()
    placed, meta = build(rounds)
    OUT.write_text(json.dumps(placed, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    META.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
