# Alteration map data

## faults.geojson (optional)

If `webapps/altermap/data/faults.geojson` exists, the app loads it on start and
shows it as the **Faults** layer. Faults can also be added from a file in the
app (GeoJSON, KML or zipped SHP); those stay in the browser only.

Format: a GeoJSON `FeatureCollection` in WGS84 (EPSG:4326, lon/lat) with
`LineString` or `MultiLineString` features. All properties are optional and are
shown in the popup; these are used for styling:

| property  | type    | meaning                                                      |
|-----------|---------|--------------------------------------------------------------|
| `name`    | string  | fault name or number                                         |
| `type`    | string  | e.g. `normal`, `thrust`, `strike-slip`, `inferred`           |
| `certain` | boolean | `false` = inferred / covered fault, drawn dashed and orange  |
| `source`  | string  | map or survey the line comes from, with scale and year       |

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": { "name": "F-12", "type": "thrust", "certain": true, "source": "1:200 000 geological map, 1985" },
      "geometry": { "type": "LineString", "coordinates": [[106.90, 46.98], [107.00, 47.03]] }
    }
  ]
}
```

Phase 2 uses this layer for fault buffers in the licence-area statistics.

## Licence, administrative and cadastre files

`cmcs_licenses.geojson`, `administration.geojson` and `egazar_parcels.geojson`
are the same files the Area calculator uses. They are **not** in the repository
(`.gitignore` here keeps them out). The app finds them, in order:

1. next to the Area calculator (`webapps/areacalc/<file>`) or in this folder,
   when the site is served with them;
2. the file already chosen in the Area calculator (Chrome / Edge remember it
   in the browser; both apps share it);
3. the **Choose file** button.
