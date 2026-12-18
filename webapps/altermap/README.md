# Хувирлын зураглал (Alteration mapping)

Static web app: Sentinel-2 alteration indices on a map, with masks, auto
stretch, swipe and licence / admin / cadastre / fault overlays. No backend and
no build step; libraries come from cdnjs like the other apps.

The full task description is in `docs/altermap-spec.md`; the plan in
`docs/altermap-plan.md`. This is **phase 1** (index layers via Sentinel Hub
evalscripts). Phases 2 (quantitative analysis, GeoTIFF, statistics, PDF) and
3 (GeoTIFF upload, ASTER A1–A9) are not started.

## Files

| file | what it does |
|---|---|
| `index.html`, `style.css` | page, layout (side panel on desktop, map on top on phones) |
| `i18n-en.js` | English strings for `../i18n.js` (the UI is written in Mongolian) |
| `js/indices.js` | **the one config**: S1–S6, the RGB composites, colour ramps |
| `js/evalscript.js` | builds every evalscript from the config: masks, leastCC / median, sample packing |
| `js/sh-client.js` | Sentinel Hub OGC: key, GetCapabilities, GetMap with retry, errors, PNG reader, auto stretch, harmonize check, PU estimate |
| `js/map.js` | basemaps, the Sentinel Hub tile layer, swipe, AOI → WKT |
| `js/overlays.js` | MRPAM / admin / cadastre / fault layers, AOI drawing and import |
| `js/app.js` | page wiring |
| `data/` | optional `faults.geojson` (format in `data/README.md`) |
| `tests/*.test.mjs` | unit tests |
| `../shared/geo-*.js` | ellipsoidal area, UTM, coordinate formats, KML/GPX/GeoJSON reading — shared with the Area calculator |

## Adding or changing an index

Edit `js/indices.js` only. `expr` may use band names (`B02` … `B12`, `B8A`),
numbers, `+ - * /` and brackets; anything else is refused. The formula shown
in the app, the help table and the evalscript all come from that entry, and the
unit tests check every entry.

## Key and data

- The Sentinel Hub **Instance ID** is entered in the app and kept in the
  browser (`localStorage.iid`, shared with the Wildfire and Flood apps).
  No key is in the repository.
- Licence, admin and cadastre files are not in the repository either; see
  `data/README.md` for where the app looks for them.

## Tests

```
node --test webapps/altermap/tests/*.test.mjs
```

They run the generated evalscripts on hand-made pixels (every index formula,
each mask reason, the median composite, the value packing), the PNG reader on
PNGs made with every filter type, capabilities parsing, error messages,
retries on 429/5xx with a mocked `fetch`, and the shared geo functions against
closed-form references.

Browser checks (Playwright, Sentinel Hub mocked by running the requested
evalscript over a synthetic scene) covered: tiles, auto stretch, mask view,
swipe, AOI drawing and clipping, licence popup and «use as AOI» (area equal to
the Area calculator's), harmonize check, key dialog, 401 message, phone layout,
English strings, and that the Area calculator's results are unchanged.

## Testing with a real key

1. Open `webapps/altermap/index.html` on the site, press **Түлхүүр / Key**,
   enter the Instance ID, press **Шалгах / Check** and pick the L2A layer.
2. Go to a known area (e.g. a porphyry or an epithermal prospect), zoom ≥ 10.
3. Turn on S4 and S1, press **Авто / Auto** on each, try the swipe.
4. Press **Harmonize шалгах** over an area with shadows or water; a 2022+
   date range should say «Хэвийн / OK».
5. Try **Маскын харагдац / Mask view** and the median composite (watch the PU
   note) on a small area.
6. Draw an AOI, check that the index is clipped to it.

## Known limits

- Sentinel Hub refuses requests coarser than 200 m/px: indices show from zoom 10.
- The median composite can cost many processing units; the app estimates and
  asks before switching to it on a large view.
- The harmonize check is a heuristic (darkest B02 in view); a bright area with
  no shadow or water gives «unclear».
- The card image on the Apps page was made with mocked data and should be
  replaced with a real screenshot.
