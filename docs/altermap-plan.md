# Хувирлын зураглал (altermap): судалгааны үр дүн ба төлөвлөгөө

Даалгавар: `docs/altermap-spec.md`. Энэ баримт нь кодоо бичихээс өмнө батлуулах төлөвлөгөө юм.

## 1. Repo-г судалсан үр дүн

### 1.1 Сайт ба build
- Сайт бүрэн статик (GitHub Pages, `CNAME` = numan.mn). `package.json`, bundler, build хэрэгсэл байхгүй.
- Апп бүр `webapps/<нэр>/index.html`. Сангуудыг CDN-ээс шууд `<script>`-ээр ачаалдаг (cdnjs, jsdelivr, unpkg), cache-busting `?v=YYYYMMDDNN`.
- Апп-уудын жагсаалт `apps.html` дээр карт хэлбэрээр (зураг `images/app-*.jpeg`). Цэс `site.js`-д байгаа ч апп бүрийг тусад нь жагсаадаггүй.
- Хэлний сэлгэлт: `webapps/i18n.js` + апп бүрийн `i18n-en.js` толь (монгол эх бичвэр, англи орчуулга). Хэрэглэгчийн сонголт `localStorage.appLang`.

### 1.2 areacalc ("Талбай хэмжигч")
- **Газрын зураг:** Leaflet **1.9.4** (cdnjs). Turf.js **6.5.0**, FileSaver **2.0.5**. JSZip 3.10.1, shpjs 6.2.0, shp-write 0.4.3-ийг хэрэгтэй үед нь динамикаар ачаална.
- **Кодын бүтэц:** 10 ширхэг `js-NN-*.js` файл. Бүгд **нэг глобал scope-д** ажилладаг энгийн script (модуль биш), DOM-ийн ID-уудтай нягт холбоотой. Тиймээс файлуудыг шууд өөр апп-д ачаалж ашиглах боломжгүй. Харин цэвэр (DOM-гүй) функцуудыг гаргаж авч болно.
- **MRPAM ТЗ** (`js-02-mrpam.js`): `cmcs_licenses.geojson` (cmcs_scraper.py-ийн гаргасан GeoJSON). Repo-д **байхгүй**. Ачаалах дараалал:
  1. апп-ын хавтас дахь `cmcs_licenses.geojson` (fetch);
  2. IndexedDB `talbaiHemjigchDB` / `kv` дотор хадгалсан File System Access handle (`mrpamGeojsonHandle`);
  3. хэрэглэгч файл сонгоно.

  JSON-ыг Web Worker дотор задалж, feature бүрийн bbox-ыг урьдчилан тооцоод, зөвхөн харагдаж буй хэсгийг зурдаг. Popup талбарууд: `name, code, type, status, holder, area_ha, aimag, soum`.
- **Засаг захиргааны хил** (`js-03`, `administration.geojson`, handle `adminGeojsonHandle`) болон **кадастр** (`js-07`, `egazar_parcels.geojson`, handle `cadastreGeojsonHandle`) яг ижил аргаар ачаалагддаг. Аль аль нь repo-д байхгүй.
- **Импорт** (`js-05-import.js`): KML/KMZ, GPX, SHP (zip, shpjs), GeoJSON → `{name, color, points, holes}`. Холбогдох функцууд: `parseKML`, `parseGPX`, `geojsonToImportedShapes`, `shapeFromGeoJSONGeometry`.
- **Экспорт** (`js-04`): `shapesToGeoJSON`, `generateKML`, `generateGPX`, `exportShpZip`, `downloadTextFile`.
- **Координат** (`js-06`): `latLngToUTM`, `utmToLatLng`, `fmtDD/fmtDM/fmtDMS/fmtUTM`, мөрөөс координат уншигч `parseDegField`, `parseUTMDetailed`.
- **Талбай** (`js-03`): `ringAreaEllipsoid`, `geoAreaM2`, `shapeAreaM2`. WGS84 эллипсоид дээр authalic-latitude, Simpson интеграл, урт ирмэгийг геодезиар нягтруулдаг. ArcGIS/QGIS-тэй тохирно.

### 1.3 Sentinel Hub
- **Endpoint:** `https://sh.dataspace.copernicus.eu/ogc/wms/<instanceId>` (Copernicus Data Space). `services.sentinel-hub.com` ашиглагддаггүй.
- **Түлхүүр:** `localStorage['iid']` (areacalc, firesim, flood бүгд энэ нэг түлхүүрийг хуваалцдаг). Давхаргын нэр `localStorage['lay']`-д (firesim, flood), areacalc өөрийн тохиргоонд (`sentinelLayerId`, анхдагч `TRUE_COLOR`) хадгална.
- **Layer сонголт:** GetCapabilities-ээс `Layer>Layer>Name`-ийг уншаад нэрэнд нь `L2A` орсныг сонгоно, байхгүй бол эхнийхийг авна.
- **Evalscript:** firesim, flood нь `EVALSCRIPT=btoa(script)`-ийг WMS 1.1.1 GetMap-д дамжуулдаг: `FORMAT=image/png`, `MAXCC`, `TIME`, `SHOWLOGO=false`. Evalscript дотор `mosaicking: TILE/ORBIT` ашиглана.
- **L1C үед:** firesim нь SCL байхгүй гэсэн алдааг таньж, SCL-гүй хувилбар руу автоматаар шилждэг.
- **429 үед:** `Retry-After`-ийг хүндэтгэж дахин оролддог.
- **Хязгаар:** 200 м/пикселээс бүдүүн хүсэлтийг Sentinel Hub татгалздаг. Тиймээс areacalc Sentinel-2-ыг zoom ≥ 10-аас л харуулдаг.

### 1.4 Нийтлэг загвар
- **Сайт:** `styles.css` (хөх/ногоон өнгө `--g:#1B4FD8`, `--gd:#0A2A6B`, Golos Text + Oswald фонт).
- **Газрын зургийн апп-ууд** өөрийн загвартай. areacalc нь харанхуй/цайвар theme-тэй, Space Grotesk + JetBrains Mono фонт, доод "sheet" + гар утсанд зохицсон самбартай.

## 2. Санал болгож буй бүтэц

```
webapps/altermap/                Хувирлын зураглал (нэрийг өөрчилж болно)
  index.html                     газрын зураг + хажуугийн/доод самбар (areacalc-ийн загвартай төстэй)
  style.css
  i18n-en.js                     бусад апп шиг EN толь (интерфэйс монгол хэлтэй)
  js/indices.js                  ★ НЭГ config: S1–S6, RGB хослолууд (3-р шатанд A1–A9). Код, нэр, томьёо, band, тайлбар, өнгө, анхдагч stretch
  js/evalscript.js               config-оос evalscript үүсгэнэ: маск (SCL/CLM, NDVI, NDWI, dataMask, 0-д хуваалт), stretch, өнгөт шатлал, FLOAT32 гаралт
  js/sh-client.js                WMS URL, GetCapabilities (L2A/L1C/DEM илрүүлэх), алдааг монголоор тайлбарлах (401/403/429/400), Retry-After
  js/layers.js                   индексийн давхаргууд, тунгалаг байдал, домог, swipe харьцуулалт
  js/aoi.js                      AOI: зурах, файл импорт, MRPAM ТЗ дээр дарж сонгох
  js/overlays.js                 MRPAM ТЗ / засаг захиргаа / кадастр / хагарал (areacalc-ийн эх сурвалжаар)
  js/app.js                      холбогч
  js/analysis-worker.js          (2-р шат) Web Worker: статистик, аномали, векторчлол
  data/                          (дараа) faults.geojson гэх мэт анхдагч давхарга
  tests/*.test.mjs               unit test (node --test, нэмэлт хэрэгсэлгүй)
  README.md
webapps/shared/                  ★ батлуулах санал (2.1)
  geo-area.js                    ringAreaEllipsoid, geoAreaM2 (areacalc-аас)
  geo-coords.js                  latLngToUTM, utmToLatLng, fmtDD/DM/DMS/UTM
  geo-io.js                      parseKML/GPX, GeoJSON→shape, generateKML/GPX
```

### 2.1 Нийтлэг код (батлуулах шийдвэр)
**Санал А (зөвлөж байна).** Цэвэр функцуудыг areacalc-аас `webapps/shared/`-руу зөөнө:
- талбай;
- UTM, координатын формат;
- KML/GPX/GeoJSON унших, бичих.

areacalc эдгээрийг өөрийн script-үүдээс өмнө ачаална. Глобал нэрс нь өөрчлөгдөхгүй тул areacalc-ийн бусад код хэвээр ажиллана. Зөөхөөс өмнө ба дараа нь ижил тестийн өгөгдлөөр areacalc-ийн гаргасан талбай, UTM, импортын үр дүн **бит хүртэл ижил** эсэхийг шалгана.

**Санал Б.** areacalc-д огт хүрэхгүй, функцуудыг altermap руу хуулна. Эрсдэлгүй ч цаашид хоёр хуулбарыг тусад нь засах шаардлагатай болно.

MRPAM, засаг захиргаа, кадастрын давхаргын UI код DOM-той хэт холбоотой. Тиймээс altermap-д хөнгөн хувилбарыг шинээр бичнэ. Гэхдээ өгөгдлийн эх сурвалж нь ижил байна:
- `../areacalc/<файл>.geojson`;
- areacalc-ийн IndexedDB handle (`talbaiHemjigchDB`): нэг домэйн тул хэрэглэгч areacalc-д файлаа нэг удаа сонгосон бол altermap-д нэг товшилтоор нээгдэнэ;
- эсвэл файл сонгох.

### 2.2 Нэмэх сангууд (бүгд CDN, тодорхой хувилбартай, areacalc-тай ижил аргаар)
| Шат | Сан | Зориулалт |
|---|---|---|
| 1 | Leaflet 1.9.4, Turf 6.5.0, FileSaver 2.0.5 | areacalc-тай ижил |
| 1 | JSZip 3.10.1, shpjs 6.2.0 (динамикаар) | KMZ/SHP импорт |
| 2 | geotiff.js 2.1.3 | FLOAT32 GeoTIFF унших, бичих |
| 2 | d3-contour 4.0.2 (+ d3-array) | аномалийг polygon болгох |
| 2 | jsPDF 2.5.1 | PDF тайлан |
| 2 | SheetJS xlsx 0.18.5 (динамикаар, ~900 KB) | XLSX (CSV нь сангүйгээр) |

Шинэ build хэрэгсэл нэмэхгүй. Тест нь Node-ийн суурилуулсан `node --test`, Playwright (хөгжүүлэгчийн машинд) ашиглана.

## 3. Шатны ажил

### Шат 1: индексийн давхарга (evalscript)
1. **Апп-ын суурь:** Leaflet газрын зураг, суурь зургууд (areacalc-ийн жагсаалтаас), хажуугийн самбар (гар утсанд доод sheet), MN/EN.
2. **Sentinel Hub тохиргоо:**
   - `localStorage.iid`-ийг ашиглана (бусад апп-д оруулсан бол дахин асуухгүй).
   - GetCapabilities-ээр L2A, L1C, DEM layer-уудыг илрүүлнэ.
   - Зөвхөн L1C байвал L2A нэмэх зааврыг харуулж, CLM маскаар ажиллана.
   - Алдааг монголоор тайлбарлана: түлхүүр буруу (401/403), хязгаар (429), давхарга таарахгүй.
3. **`js/indices.js` config:** S1–S6 болон 3 RGB. Тайлбарын хувьд нэр нь монгол, эрдсийн нэр хаалтанд англиар.
4. **Evalscript үүсгэгч:**
   - Маск: SCL {0,1,3,6,8,9,10,11}, NDVI > босго (UI-аас), NDWI > 0, dataMask, 0-д хуваалт/NaN → тунгалаг.
   - min/max stretch болон өнгөт шатлал (viridis/turbo маягийн) сервер дээр хийгдэнэ.
   - Mosaicking: `leastCC` (SIMPLE + `PRIORITY=leastCC`).
5. **Хугацааны сонголт:**
   - Огнооны хүрээ (анхдагч сүүлийн 9–10 сар), MAXCC (анхдагч 10%).
   - Нэмэлтээр олон жилийн 8–10 сарын медиан composite (ORBIT mosaicking). Processing Unit их зарцуулдгийг анхааруулна.
6. **Давхаргын самбар:** асаах/унтраах, тунгалаг байдал, домог (өнгөт шатлал + min/max), stretch засах, **swipe** (хоёр давхаргыг шударч харьцуулах, нэмэлт сангүйгээр Leaflet pane-ийн clip-ээр).
7. **"Автомат stretch" (нэмэлт санал):** харагдаж буй хэсгийн 256×256 FLOAT32 зургийг татаж, 2–98 percentile-ээр min/max санал болгоно. Үүнийг хийснээр 0–1 масштаб, harmonize-ийг шалгах хэрэгсэл болно (3.1-ийн шаардлага).
8. **AOI:**
   - зурах;
   - KML/KMZ/GPX/SHP/GeoJSON импорт;
   - MRPAM ТЗ дээр дарж сонгох (popup: дугаар, эзэмшигч, талбай га, `geoAreaM2`-аар).
9. **Давхцуулах давхарга:**
   - MRPAM ТЗ, засаг захиргаа, кадастр;
   - хагарал (хэрэглэгчийн импорт; `data/faults.geojson`-ийн бэлэн хоосон бүтэц);
   - DEM layer байвал hillshade.
10. **Анхааруулга ба тусламж:** анхааруулга үргэлж харагдана, тусламжийн самбар (индекс, томьёо, L2A layer нэмэх заавар).
11. **Шалгалт:**
    - unit test: config, evalscript-ийн маск, томьёог Node дээр JS-ээр үнэлж мэдэгдэж буй утгаар шалгана;
    - Sentinel Hub-ийг mock хийсэн Playwright шалгалт, screenshot;
    - areacalc, firesim, flood өөрчлөгдөөгүйг шалгах;
    - README, `apps.html`-д карт;
    - танд жинхэнэ түлхүүрээр туршуулах алхмууд.

### Шат 2: тоон шинжилгээ (1-р шатыг зөвшөөрсний дараа)
- **Өгөгдөл:** AOI + 500 м захаар WMS GetMap `FORMAT=image/tiff;depth=32f`, `CRS=EPSG:326xx` (AOI-ийн төвийн UTM бүс), 20 м. Олон band: S1–S6 + маск.
- **Хэсэгчлэн татах:** 2500×2500-аас том бол хэсэгчилж татаад нийлүүлнэ.
- **Кэш:** IndexedDB-д AOI + огноо + тохиргооны hash-аар.
- **Worker:** geotiff.js уншина. Statistic, босго (μ+kσ, эсвэл percentile 90–99), d3-contour векторчлол, жижиг хэсэг хасах (N пиксел).
- **Пиксел дээр дарахад:** бүх индекс, маскын төлөв харагдана.
- **ТЗ бүрээр:**
  - талбай (`geoAreaM2`);
  - маскгүй хэсгийн %;
  - индекс бүрийн аномалийн га ба %;
  - хагарлын буфер (250/500/1000 м, Turf) доторх %;
  - жинлэсэн урьдчилсан оноо, "зөвхөн чиглүүлэх зорилготой";
  - хээрийн шалгалтын N цэг (нягт хэсгээс).
- **Экспорт:**
  - GeoTIFF Float32 UTM, PNG;
  - аномали: GeoJSON/KML;
  - хээрийн цэг: KML/GPX/CSV (DD+UTM), areacalc-д импортлогдохыг шалгана;
  - статистик: CSV/XLSX;
  - PDF тайлан.
- **Гүйцэтгэл:** 2500×2500 дээр < 10 с-ийн тест.

### Шат 3: файл оруулах ба ASTER
- **Sentinel-2 L2A GeoTIFF оруулах:**
  - DN → ойлт, baseline 04.00-ийн −1000 offset огноогоор;
  - 10 м band-уудыг 20 м-т дундажлах;
  - 2-р шатны тооцоо ижил.
- **ASTER:**
  - Sentinel Hub-д байгаа эсэхийг шалгана, байхгүй бол AST_07XT/AST_L1T GeoTIFF оруулна;
  - A1–A9 config-д нэмэгдэнэ;
  - 2008-04-01-ээс хойших зурагт SWIR индексийг идэвхгүй болгож анхааруулна;
  - ASTER-ийн NDVI маск.
- **Тусламж:** Copernicus Data Space, NASA Earthdata-аас татах заавар.

## 4. Эрсдэл ба нээлттэй асуудал
1. **Миний орчноос Sentinel Hub руу хүсэлт явуулах боломжгүй байх магадлалтай.** Тиймээс бүх шалгалтыг mock хариугаар хийнэ. Жинхэнэ шалгалтыг та түлхүүрээрээ хийнэ (алхмуудыг бичиж өгнө).
2. **L2A-ийн harmonize.** Sentinel Hub-ийн Processing API-д `harmonizeValues` анхдагчаар асаалттай. OGC (WMS) хүсэлтэд ч мөн адил гэж үзэж байгаа ч баталгаажуулах шаардлагатай. 1-р шатны "автомат stretch" хэрэгсэл ойлтын хүрээ болон 2022-01-25-аас өмнө/хойших зургийн дунджийг харьцуулж шалгах боломж олгоно. Хэрэв offset үлдсэн бол evalscript-д залруулга нэмнэ.
3. **Processing Unit зарцуулалт.** Evalscript-тэй давхарга нь tile бүрт PU зарцуулна. Медиан composite бүр илүү үнэтэй. Иймд zoom ≥ 10 хязгаар, анхааруулга, 2-р шатанд кэш хэрэглэнэ.
4. **WMS-ийн FLOAT32 GeoTIFF + UTM CRS + олон band.** Sentinel Hub OGC үүнийг дэмждэг (`image/tiff;depth=32f`). Гэхдээ таны instance дээр жинхэнэ хүсэлтээр шалгах хэрэгтэй (2-р шатны эхэнд).
5. **MRPAM/кадастр/засаг захиргааны өгөгдөл repo-д байхгүй** тул хэрэглэгчийн файл эсвэл areacalc-д сонгосон handle-аас ачаална. Сервер дээр файл байрлуулбал автоматаар уншина.
6. **Хагарлын өгөгдөл одоогоор байхгүй.** Импорт хийх замыг бэлтгэнэ.
7. **Нийтлэг код гаргах (Санал А)** нь areacalc-ийг эвдэх эрсдэлтэй. Өмнө/дараах автомат харьцуулалтаар хамгаална.
8. **PDF тайланд газрын зургийн дүрс оруулах.** Суурь зургийн tile-ууд CORS-оос болж canvas-т зурагдахгүй байж болно. Тиймээс тайланд индексийн растер, AOI, ТЗ-ийг өөрсдөө canvas дээр зурна.
9. **Branch.** Энэ орчинд би зөвхөн `claude/web-app-analysis-78cjrc` branch руу push хийх эрхтэй. Энэ нь main-аас тусдаа branch тул шат бүрийг тусад нь PR болгоно. Өөр нэртэй branch хэрэгтэй бол зөвшөөрлийг тань авна.

## 5. Батлуулах асуултууд
1. Нэр, зам: `webapps/altermap/`, "Хувирлын зураглал". Тохирох уу?
2. Нийтлэг код: Санал А (`webapps/shared/` руу цэвэр функцуудыг зөөх, areacalc-ийг тестээр хамгаалах) уу, Санал Б (хуулах, areacalc-д хүрэхгүй) уу?
3. Нэмэлт "автомат stretch / harmonize шалгах" хэрэгслийг 1-р шатанд оруулах уу?
4. Branch: `claude/web-app-analysis-78cjrc` дээр шат бүрийг тусад нь PR болгох нь тохирох уу?
