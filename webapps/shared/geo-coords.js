/* Shared by the web apps (Area calculator, Alteration mapping).
   UTM (WGS84) conversion and DD / DM / DMS / UTM text formats.
   Plain script: the functions are globals, so pages load this before their own scripts.
   Moved here unchanged from webapps/areacalc. */

function fmt(n, d){ return Number(n).toFixed(d===undefined?6:d); }

var UTM_BAND_LETTERS = 'CDEFGHJKLMNPQRSTUVWX'; // C..X, skipping I and O

// Standard UTM (WGS84) inverse projection -> {lat, lng} in decimal degrees.
function utmToLatLng(zone, hemisphere, easting, northing){
  var a = 6378137.0;
  var eccSq = 0.00669438;
  var e1 = (1 - Math.sqrt(1 - eccSq)) / (1 + Math.sqrt(1 - eccSq));
  var x = easting - 500000.0;
  var y = northing;
  if(hemisphere === 'S'){ y -= 10000000.0; }

  var longOrigin = (zone - 1) * 6 - 180 + 3;
  var eccPrimeSq = eccSq / (1 - eccSq);

  var M = y / 0.9996;
  var mu = M / (a * (1 - eccSq/4 - 3*eccSq*eccSq/64 - 5*eccSq*eccSq*eccSq/256));

  var phi1 = mu
    + (3*e1/2 - 27*Math.pow(e1,3)/32) * Math.sin(2*mu)
    + (21*e1*e1/16 - 55*Math.pow(e1,4)/32) * Math.sin(4*mu)
    + (151*Math.pow(e1,3)/96) * Math.sin(6*mu);

  var N1 = a / Math.sqrt(1 - eccSq*Math.sin(phi1)*Math.sin(phi1));
  var T1 = Math.tan(phi1)*Math.tan(phi1);
  var C1 = eccPrimeSq*Math.cos(phi1)*Math.cos(phi1);
  var R1 = a*(1-eccSq) / Math.pow(1 - eccSq*Math.sin(phi1)*Math.sin(phi1), 1.5);
  var D = x / (N1*0.9996);

  var lat = phi1 - (N1*Math.tan(phi1)/R1) * (
    D*D/2
    - (5+3*T1+10*C1-4*C1*C1-9*eccPrimeSq) * Math.pow(D,4)/24
    + (61+90*T1+298*C1+45*T1*T1-252*eccPrimeSq-3*C1*C1) * Math.pow(D,6)/720
  );
  lat = lat * (180/Math.PI);

  var lon = (
    D
    - (1+2*T1+C1) * Math.pow(D,3)/6
    + (5-2*C1+28*T1-3*C1*C1+8*eccPrimeSq+24*T1*T1) * Math.pow(D,5)/120
  ) / Math.cos(phi1);
  lon = longOrigin + lon * (180/Math.PI);

  return { lat: lat, lng: lon };
}

// Standard forward UTM (WGS84) projection: decimal degrees -> {zone, hemi, easting, northing}.
// Uses the standard 6°-wide zone bands (no Norway/Svalbard exceptions),
// matching the simple inverse projection above.
function latLngToUTM(lat, lng){
  var a = 6378137.0;
  var eccSq = 0.00669438;
  var k0 = 0.9996;
  var latRad = lat * Math.PI/180;
  var lngRad = lng * Math.PI/180;

  var zone = Math.floor((lng + 180) / 6) + 1;
  var lngOrigin = (zone - 1) * 6 - 180 + 3;
  var lngOriginRad = lngOrigin * Math.PI/180;

  var eccPrimeSq = eccSq / (1 - eccSq);
  var N = a / Math.sqrt(1 - eccSq*Math.sin(latRad)*Math.sin(latRad));
  var T = Math.tan(latRad)*Math.tan(latRad);
  var C = eccPrimeSq*Math.cos(latRad)*Math.cos(latRad);
  var A = Math.cos(latRad)*(lngRad - lngOriginRad);

  var M = a*(
      (1 - eccSq/4 - 3*eccSq*eccSq/64 - 5*Math.pow(eccSq,3)/256)*latRad
    - (3*eccSq/8 + 3*eccSq*eccSq/32 + 45*Math.pow(eccSq,3)/1024)*Math.sin(2*latRad)
    + (15*eccSq*eccSq/256 + 45*Math.pow(eccSq,3)/1024)*Math.sin(4*latRad)
    - (35*Math.pow(eccSq,3)/3072)*Math.sin(6*latRad)
  );

  var easting = k0*N*(
      A + (1-T+C)*Math.pow(A,3)/6
    + (5-18*T+T*T+72*C-58*eccPrimeSq)*Math.pow(A,5)/120
  ) + 500000.0;

  var northing = k0*(
    M + N*Math.tan(latRad)*(
        A*A/2 + (5-T+9*C+4*C*C)*Math.pow(A,4)/24
      + (61-58*T+T*T+600*C-330*eccPrimeSq)*Math.pow(A,6)/720
    )
  );
  if(lat < 0) northing += 10000000.0; // southern hemisphere false northing

  return { zone: zone, hemi: (lat < 0 ? 'S' : 'N'), band: utmLatToBandLetter(lat), easting: easting, northing: northing };
}

// MGRS latitude band letter for a given decimal-degree latitude (C..X,
// skipping I/O; each band is 8° except X which is 12°, covering -80..84).
function utmLatToBandLetter(lat){
  if(lat < -80 || lat > 84) return null;
  if(lat === 84) return 'X';
  var idx = Math.floor((lat + 80) / 8);
  idx = Math.max(0, Math.min(UTM_BAND_LETTERS.length - 1, idx));
  return UTM_BAND_LETTERS[idx];
}

// ---------- Coordinate format helpers (for the Солбицол / Coordinates tab) ----------
// Decimal places are chosen per format; these are the defaults and limits.
var COORD_DEC = { dd:{def:6, max:10}, dm:{def:3, max:8}, dms:{def:1, max:6}, utm:{def:2, max:6} };
function fmtDD(lat, lng, dp){
  if(dp === undefined) dp = 6;
  return fmt(lat,dp) + ', ' + fmt(lng,dp);
}
// DM and DMS round the whole value in integer units of the last digit, so
// 59.99… minutes or seconds carry into the next minute/degree instead of
// being shown as 60.
// Whole parts of degrees, minutes and seconds get at least two digits
// (49°09′02.41″, 05°…), as surveyors write them.
function pad2(str){ return /^\d(\.|$)/.test(str) ? '0' + str : str; }
function fmtDM(val, isLat, dp){
  if(dp === undefined) dp = 3;
  var neg = val < 0; val = Math.abs(val);
  var f = Math.pow(10, dp), perDeg = 60*f;
  var total = Math.round(val*perDeg);
  var d = Math.floor(total / perDeg);
  var m = (total - d*perDeg) / f;
  var dir = isLat ? (neg?'S':'N') : (neg?'W':'E');
  return pad2(String(d)) + '\u00b0' + pad2(fmt(m,dp)) + '\u2032' + dir;
}
function fmtDMS(val, isLat, dp){
  if(dp === undefined) dp = 1;
  var neg = val < 0; val = Math.abs(val);
  var f = Math.pow(10, dp), perMin = 60*f, perDeg = 3600*f;
  var total = Math.round(val*perDeg);
  var d = Math.floor(total / perDeg);
  var rem = total - d*perDeg;
  var m = Math.floor(rem / perMin);
  var s = (rem - m*perMin) / f;
  var dir = isLat ? (neg?'S':'N') : (neg?'W':'E');
  return pad2(String(d))+'\u00b0'+pad2(String(m))+'\u2032'+pad2(fmt(s,dp))+'\u2033'+dir;
}
function fmtUTM(lat, lng, dp){
  if(dp === undefined) dp = 2;
  var u = latLngToUTM(lat, lng);
  var letter = u.band || u.hemi;
  return u.zone + letter + ' ' + fmt(u.easting,dp) + ', ' + fmt(u.northing,dp);
}
function formatPoint(p, format, dp){
  switch(format){
    case 'dm': return fmtDM(p.lat, true, dp) + ', ' + fmtDM(p.lng, false, dp);
    case 'dms': return fmtDMS(p.lat, true, dp) + ', ' + fmtDMS(p.lng, false, dp);
    case 'utm': return fmtUTM(p.lat, p.lng, dp);
    default: return fmtDD(p.lat, p.lng, dp);
  }
}
