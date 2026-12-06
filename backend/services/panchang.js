// Hindu calendar (panchang) maths: tithi, lunar month, Ekadashi, Purnima, Amavasya.
// Pure JavaScript, no packages. Moon: Meeus ch.47 (main terms), Sun: Meeus ch.25.
// Accuracy: tithi boundaries within a few minutes. The civil day of a vrat can still differ
// by one day between cities and traditions (Smarta / Vaishnava), so answers must say so.

const RAD = Math.PI / 180;
const norm = (d) => ((d % 360) + 360) % 360;
const DELTA_T = 69; // seconds, TT - UT (about 2026)

// [D, M, M', F, coefficient (1e-6 degree), eccentricity power]
const MOON_L = [
  [0,0,1,0,6288774,0],[2,0,-1,0,1274027,0],[2,0,0,0,658314,0],[0,0,2,0,213618,0],[0,1,0,0,-185116,1],
  [0,0,0,2,-114332,0],[2,0,-2,0,58793,0],[2,-1,-1,0,57066,1],[2,0,1,0,53322,0],[2,-1,0,0,45758,1],
  [0,1,-1,0,-40923,1],[1,0,0,0,-34720,0],[0,1,1,0,-30383,1],[2,0,0,-2,15327,0],[0,0,1,2,-12528,0],
  [0,0,1,-2,10980,0],[4,0,-1,0,10675,0],[0,0,3,0,10034,0],[4,0,-2,0,8548,0],[2,1,-1,0,-7888,1],
  [2,1,0,0,-6766,1],[1,0,-1,0,-5163,0],[1,1,0,0,4987,1],[2,-1,1,0,4036,1],[2,0,2,0,3994,0],
  [4,0,0,0,3861,0],[2,0,-3,0,3665,0],[0,1,-2,0,-2689,1],[2,0,-1,2,-2602,0],[2,-1,-2,0,2390,1],
  [1,0,1,0,-2348,0],[2,-2,0,0,2236,2],[0,1,2,0,-2120,1],[0,2,0,0,-2069,2],[2,-2,-1,0,2048,2],
  [2,0,1,-2,-1773,0],[2,0,0,2,-1595,0],[4,-1,-1,0,1215,1],[0,0,2,2,-1110,0],[3,0,-1,0,-892,0],
  [2,1,1,0,-810,1],[4,-1,-2,0,759,1],[0,2,-1,0,-713,2],[2,2,-1,0,-700,2],[2,1,-2,0,691,1],
  [2,-1,0,-2,596,1],[4,0,1,0,549,0],[0,0,4,0,537,0],[4,-1,0,0,520,1],[1,0,-2,0,-487,0],
  [2,1,0,-2,-399,1],[0,0,2,-2,-381,0],[1,1,1,0,351,1],[3,0,-2,0,-340,0],[4,0,-3,0,330,0],
  [2,-1,2,0,327,1],[0,2,1,0,-323,2],[1,1,-1,0,299,1],[2,0,3,0,294,0],
];

const jdOf = (ms) => ms / 86400000 + 2440587.5;
const centuries = (ms) => (jdOf(ms) + DELTA_T / 86400 - 2451545) / 36525;

function sunLongitude(T) {
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * RAD;
  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * M) +
    0.000289 * Math.sin(3 * M);
  return norm(L0 + C); // true longitude, mean equinox of date
}

function moonLongitude(T) {
  const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
  const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000;
  const D = (297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000) * RAD;
  const M = (357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000) * RAD;
  const Mp = (134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000) * RAD;
  const F = (93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000) * RAD;
  const A1 = (119.75 + 131.849 * T) * RAD;
  const A2 = (53.09 + 479264.29 * T) * RAD;
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  let sum = 0;
  for (const [d, m, mp, f, c, e] of MOON_L) {
    sum += c * Math.pow(E, e) * Math.sin(d * D + m * M + mp * Mp + f * F);
  }
  sum += 3958 * Math.sin(A1) + 1962 * Math.sin(Lp * RAD - F) + 318 * Math.sin(A2);
  return norm(Lp + sum / 1e6);
}

const elongation = (ms) => {
  const T = centuries(ms);
  return norm(moonLongitude(T) - sunLongitude(T));
};

// Time (ms) when the elongation reaches `target` degrees, searching within +-2 days of `near`.
function findElongation(target, near) {
  const f = (ms) => ((elongation(ms) - target + 540) % 360) - 180; // crosses 0 going up
  let lo = near - 2 * 86400000;
  let hi = near + 2 * 86400000;
  // make sure the bracket has f(lo) < 0 <= f(hi)
  for (let i = 0; i < 6 && !(f(lo) < 0 && f(hi) >= 0); i++) {
    if (f(lo) >= 0) lo -= 86400000;
    if (f(hi) < 0) hi += 86400000;
  }
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const ayanamsa = (T) => 23.85306 + 1.39712 * T; // Lahiri

// ---- sunrise (NOAA method) ----
function sunrise(y, m, d, lat, lon) {
  const noonUtc0 = Date.UTC(y, m - 1, d, 12) - (lon / 15) * 3600000;
  let t = noonUtc0 - 6 * 3600000;
  for (let i = 0; i < 3; i++) {
    const T = centuries(t);
    const L0 = norm(280.46646 + 36000.76983 * T);
    const M = norm(357.52911 + 35999.05029 * T) * RAD;
    const e = 0.016708634 - 0.000042037 * T;
    const eps = (23.439291 - 0.0130042 * T) * RAD;
    const yv = Math.tan(eps / 2) ** 2;
    const eqt =
      4 / RAD *
      (yv * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M) + 4 * e * yv * Math.sin(M) * Math.cos(2 * L0 * RAD) -
        0.5 * yv * yv * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M));
    const C = (1.914602 - 0.004817 * T) * Math.sin(M) + 0.019993 * Math.sin(2 * M);
    const lam = (L0 + C - 0.00569) * RAD;
    const decl = Math.asin(Math.sin(eps) * Math.sin(lam));
    const cosH =
      (Math.cos(90.833 * RAD) - Math.sin(lat * RAD) * Math.sin(decl)) / (Math.cos(lat * RAD) * Math.cos(decl));
    const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / RAD; // degrees
    const noon = noonUtc0 - eqt * 60000 + 0; // local apparent noon (eqt in minutes)
    t = noon - H * 4 * 60000;
  }
  return t;
}

// ---- names ----
const TITHI_HI = ["प्रतिपदा","द्वितीया","तृतीया","चतुर्थी","पंचमी","षष्ठी","सप्तमी","अष्टमी","नवमी","दशमी","एकादशी","द्वादशी","त्रयोदशी","चतुर्दशी"];
const MONTHS = ["Chaitra","Vaishakha","Jyeshtha","Ashadha","Shravana","Bhadrapada","Ashwin","Kartika","Margashirsha","Pausha","Magha","Phalguna"];
const MONTHS_HI = ["चैत्र","वैशाख","ज्येष्ठ","आषाढ़","श्रावण","भाद्रपद","आश्विन","कार्तिक","मार्गशीर्ष","पौष","माघ","फाल्गुन"];
// Ekadashi names by amanta month: [Shukla, Krishna]
const EKADASHI = [
  ["Kamada","Varuthini"],["Mohini","Apara"],["Nirjala","Yogini"],["Devshayani (Ashadhi)","Kamika"],
  ["Shravana Putrada","Aja"],["Parivartini","Indira"],["Papankusha","Rama"],["Devutthana (Prabodhini)","Utpanna"],
  ["Mokshada","Saphala"],["Pausha Putrada","Shattila"],["Jaya","Vijaya"],["Amalaki","Papmochani"],
];

function tithiNumberAt(ms) {
  return Math.floor(elongation(ms) / 12) + 1; // 1..30
}
function tithiLabel(n) {
  if (n === 15) return { paksha: "Shukla", name: "Purnima", hi: "पूर्णिमा", num: 15 };
  if (n === 30) return { paksha: "Krishna", name: "Amavasya", hi: "अमावस्या", num: 15 };
  const k = n <= 15 ? n : n - 15;
  return { paksha: n <= 15 ? "Shukla" : "Krishna", name: String(k), hi: TITHI_HI[k - 1], num: k };
}

// Lunar month (amanta) of the lunation that contains `ms`.
function lunarMonthAt(ms) {
  const prevNew = findElongation(0, ms - 14.8 * 86400000 * (elongation(ms) / 360) * 0 - (elongation(ms) / 12.19) * 86400000);
  const nextNew = findElongation(0, prevNew + 29.53 * 86400000);
  const rashi = (t) => Math.floor(norm(sunLongitude(centuries(t)) - ayanamsa(centuries(t))) / 30);
  const r1 = rashi(prevNew);
  const r2 = rashi(nextNew);
  return { index: (r1 + 1) % 12, adhik: r1 === r2, start: prevNew, end: nextNew };
}

function zoneParts(ms, tz) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    hour12: false, weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === "24" ? "00" : p.hour}:${p.minute}`, weekday: p.weekday };
}

const DEFAULT_LOC = () => ({
  lat: Number(process.env.DEFAULT_LAT) || 28.6139,
  lon: Number(process.env.DEFAULT_LON) || 77.209,
  timezone: process.env.DEFAULT_TIMEZONE || "Asia/Kolkata",
  name: process.env.DEFAULT_PLACE || "New Delhi",
});

function addDays(y, m, d, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
}

// Day-by-day sunrise tithis for [from, to] (local civil dates).
function dayTable(from, to, loc) {
  const rows = [];
  let [y, m, d] = from;
  const end = Date.UTC(...to.map((v, i) => (i === 1 ? v - 1 : v)));
  for (let i = 0; i < 900; i++) {
    const sr = sunrise(y, m, d, loc.lat, loc.lon);
    rows.push({ y, m, d, sr, tithi: tithiNumberAt(sr), key: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` });
    if (Date.UTC(y, m - 1, d) >= end) break;
    [y, m, d] = addDays(y, m, d, 1);
  }
  return rows;
}

// Upcoming Ekadashi vrat days between two local dates.
function ekadashis(from, to, loc = DEFAULT_LOC()) {
  const table = dayTable(addDays(...from, -2), addDays(...to, 2), loc);
  const out = [];
  const used = new Set();

  for (let i = 1; i < table.length - 1; i++) {
    const day = table[i];
    const prev = table[i - 1];
    let eka = null;
    let kshaya = false;

    if ((day.tithi === 11 || day.tithi === 26) && !(prev.tithi === day.tithi)) {
      eka = day.tithi; // first day with Ekadashi at sunrise
    } else if (prev.tithi === 10 && day.tithi === 12) {
      eka = 11; kshaya = true;
    } else if (prev.tithi === 25 && day.tithi === 27) {
      eka = 26; kshaya = true;
    }
    if (!eka || used.has(day.key)) continue;
    used.add(day.key);

    const event = { date: day.key, tithi: eka, uncertain: false, notes: [] };
    const nextDay = table[i + 1];
    if (!kshaya && nextDay.tithi === eka) {
      event.vaishnavaDate = nextDay.key;
      used.add(nextDay.key);
    }
    // Ekadashi starts after sunrise on the day before and is over a short while after the next
    // sunrise: panchangs differ on whether the vrat is kept on the earlier day (Dwadashi may end
    // before the following sunrise, so the parana would be missed). Report both honestly.
    if (!kshaya && !event.vaishnavaDate && prev.tithi === eka - 1) {
      const endMs0 = findElongation(eka * 12, day.sr);
      if (endMs0 - day.sr < 3 * 3600000) {
        event.altDate = prev.key;
        event.uncertain = true;
        event.notes.push(
          `Ekadashi is present at sunrise only briefly; some panchangs keep the vrat on ${prev.key} instead`
        );
      }
    }
    if (kshaya) {
      event.uncertain = true;
      event.notes.push("Ekadashi tithi does not touch sunrise on any day; local panchangs may differ");
      event.date = prev.key;
    }

    // exact tithi start/end
    const startMs = findElongation((eka - 1) * 12, day.sr);
    const endMs = findElongation(eka * 12, day.sr);
    event.starts = zoneParts(startMs, loc.timezone);
    event.ends = zoneParts(endMs, loc.timezone);

    // borderline check: a tithi edge within 20 min of this or the next sunrise
    const edges = [startMs, endMs];
    for (const sr of [day.sr, nextDay.sr, prev.sr]) {
      if (edges.some((e) => Math.abs(e - sr) < 20 * 60000)) event.uncertain = true;
    }
    if (event.uncertain && !kshaya) event.notes.push("tithi changes within ~20 minutes of sunrise; city panchangs may differ by a day");

    // month + name
    const mon = lunarMonthAt(day.sr);
    const names = EKADASHI[mon.index];
    event.paksha = eka === 11 ? "Shukla" : "Krishna";
    event.month = MONTHS[mon.index];
    event.monthHi = MONTHS_HI[mon.index];
    event.adhik = mon.adhik;
    event.name = mon.adhik ? (eka === 11 ? "Padmini (Adhik)" : "Parama (Adhik)") : eka === 11 ? names[0] : names[1];
    out.push(event);
  }

  const fromKey = `${from[0]}-${String(from[1]).padStart(2, "0")}-${String(from[2]).padStart(2, "0")}`;
  const toKey = `${to[0]}-${String(to[1]).padStart(2, "0")}-${String(to[2]).padStart(2, "0")}`;
  return out.filter((e) => e.date >= fromKey && e.date <= toKey);
}

// Purnima (tithi 15) or Amavasya (tithi 30) days: the day the tithi is present at sunrise,
// otherwise the day it mostly falls on.
function fullAndNewMoons(from, to, loc = DEFAULT_LOC()) {
  const table = dayTable(addDays(...from, -2), addDays(...to, 2), loc);
  const out = [];
  for (let i = 1; i < table.length; i++) {
    const day = table[i];
    const prev = table[i - 1];
    for (const t of [15, 30]) {
      const atSunrise = day.tithi === t && prev.tithi !== t;
      const skipped = prev.tithi === t - 1 && day.tithi === (t % 30) + 1 && day.tithi !== t;
      if (atSunrise || skipped) {
        const startMs = findElongation((t - 1) * 12, day.sr);
        const endMs = findElongation(t * 12 % 360, day.sr);
        out.push({
          date: skipped ? prev.key : day.key,
          kind: t === 15 ? "Purnima" : "Amavasya",
          starts: zoneParts(startMs, loc.timezone),
          ends: zoneParts(endMs, loc.timezone),
        });
      }
    }
  }
  const fromKey = `${from[0]}-${String(from[1]).padStart(2, "0")}-${String(from[2]).padStart(2, "0")}`;
  const toKey = `${to[0]}-${String(to[1]).padStart(2, "0")}-${String(to[2]).padStart(2, "0")}`;
  return out.filter((e) => e.date >= fromKey && e.date <= toKey);
}

// Today's panchang basics.
function panchangFor(ms, loc = DEFAULT_LOC()) {
  const local = zoneParts(ms, loc.timezone);
  const [y, m, d] = local.date.split("-").map(Number);
  const sr = sunrise(y, m, d, loc.lat, loc.lon);
  const n = tithiNumberAt(sr);
  const lab = tithiLabel(n);
  const mon = lunarMonthAt(sr);
  const endMs = findElongation((n % 30) * 12, sr);
  return {
    date: local.date,
    weekday: local.weekday,
    place: loc.name,
    sunrise: zoneParts(sr, loc.timezone).time,
    tithiAtSunrise: `${lab.paksha} ${lab.name} (${lab.hi})`,
    tithiEnds: zoneParts(endMs, loc.timezone),
    amantaMonth: `${mon.adhik ? "Adhik " : ""}${MONTHS[mon.index]} (${MONTHS_HI[mon.index]})`,
  };
}

function parseLocalDate(ms, tz) {
  return zoneParts(ms, tz).date.split("-").map(Number);
}

module.exports = {
  ekadashis, fullAndNewMoons, panchangFor, parseLocalDate, zoneParts, DEFAULT_LOC,
  // exported for tests
  elongation, findElongation, sunLongitude, moonLongitude, centuries, sunrise, tithiNumberAt, lunarMonthAt,
};
