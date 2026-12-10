// Makes searches "present-day": works out which year the user means, adds it to the queries,
// and ranks results so the right year comes first and older years are marked, not served as new.

const now0 = () => new Date();
const yearOf = (now) => new Date(now).getUTCFullYear();

const THIS_YEAR = /\b(this year|current|latest|newest|new|recent(ly)?|just (out|released)|released|announced|upcoming|today|now|abhi|naya|nayi|naye|is (saal|sal)|is varsh)\b|इस (साल|वर्ष)|ताज़ा|ताजा|नया|नई|नये|हाल ही|जारी|अभी|आज/i;
const LAST_YEAR = /\b(last year|previous year|pichle (saal|sal))\b|पिछले (साल|वर्ष)/i;
const ACADEMIC = /\b(sample|paper|papers|exam|exams|board|syllabus|admit card|result|results|admission|cutoff|cut-off|date ?sheet|datesheet|timetable|time table|scholarship|vacancy|recruitment|notification|counselling|answer key|marking scheme)\b|सैंपल|पेपर|परीक्षा|बोर्ड|सिलेबस|एडमिट|रिजल्ट|परिणाम|प्रवेश|भर्ती|डेटशीट|कटऑफ/i;

function explicitYears(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/\b(20\d\d)\b/g)) out.add(Number(m[1]));
  // academic years: 2026-27, 2026–27, 2026/27, 2026-2027
  for (const m of String(text).matchAll(/\b(20\d\d)\s*[-–—/]\s*(?:20)?(\d\d)\b/g)) {
    out.add(Number(m[1]));
    out.add(Number(m[1]) + 1);
  }
  return out;
}

// Which year does the user mean? null = no preference.
function wantedYear(text, now = now0()) {
  const t = String(text || "");
  const y = yearOf(now);
  const ex = [...explicitYears(t)];
  if (ex.length) return Math.min(...ex);
  if (LAST_YEAR.test(t)) return y - 1;
  if (THIS_YEAR.test(t)) return y;
  return null;
}

function expandQueries(text, now = now0()) {
  const base = String(text || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!base) return [];
  const y = yearOf(now);
  const want = wantedYear(base, now);
  const queries = [base];
  if (want && !explicitYears(base).size) queries.push(`${base} ${want}`);
  if (want === y && ACADEMIC.test(base)) {
    const yy = String((y + 1) % 100).padStart(2, "0");
    queries.push(`${base.replace(/\b20\d\d\b/g, "").trim()} ${y}-${yy}`);
  }
  return [...new Set(queries)].slice(0, 3);
}

function yearsIn(text) {
  return explicitYears(text);
}

// Higher = better fit for the wanted year.
function score(item, want, now = now0()) {
  if (!want) return 0;
  const blob = `${item.title || ""} ${item.url || ""} ${item.snippet || ""}`;
  const years = yearsIn(blob);
  let s = 0;
  if (years.has(want)) s += 3;
  else if (years.has(want + 1)) s += 2; // "Board Exams 2027" belongs to the 2026-27 session
  if (years.size && [...years].every((y) => y < want)) s -= 4;

  if (item.published) {
    const t = Date.parse(item.published);
    if (Number.isFinite(t)) {
      const ageDays = (new Date(now).getTime() - t) / 86400000;
      if (ageDays < 0) s += 0;
      else if (ageDays <= 45) s += 2;
      else if (ageDays > 400) s -= 2;
    }
  }
  return s;
}

function rerank(items, want, now = now0()) {
  return items
    .map((it, i) => ({ it, i, s: score(it, want, now) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.it);
}

// Label shown to the model when a result looks older than what was asked.
function ageNote(item, want) {
  if (!want) return "";
  const years = yearsIn(`${item.title || ""} ${item.url || ""} ${item.snippet || ""}`);
  if (years.size && [...years].every((y) => y < want)) return ` (OLD: mentions ${Math.max(...years)})`;
  return "";
}

module.exports = { wantedYear, expandQueries, score, rerank, ageNote, explicitYears, ACADEMIC };
