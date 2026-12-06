// Turns panchang questions ("ekadashi kab hai", "agle saal ki purnima", "aaj ki tithi") into a data block
// the model can answer from. Dates are computed on the server, not guessed from memory.
const panchang = require("./panchang");

const EKADASHI = /ekadashi|ekadasi|एकादशी/i;
const PURNIMA = /purnima|poornima|full moon|पूर्णिमा|पूनम/i;
const AMAVASYA = /amavasya|amavas|new moon|अमावस्या|अमावस/i;
const GENERAL = /\b(tithi|panchang|panchangam|panchag|hindu calendar|vrat)\b|तिथि|पंचांग|व्रत/i;

function wantsPanchang(text) {
  const t = String(text || "").slice(0, 600);
  return EKADASHI.test(t) || PURNIMA.test(t) || AMAVASYA.test(t) || GENERAL.test(t);
}

function validLocation(loc) {
  const lat = Number(loc?.lat);
  const lon = Number(loc?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 66 || Math.abs(lon) > 180) return null;
  const base = panchang.DEFAULT_LOC();
  let timezone = base.timezone;
  try {
    if (loc.timezone) {
      new Intl.DateTimeFormat("en", { timeZone: loc.timezone });
      timezone = loc.timezone;
    }
  } catch {}
  return { lat, lon, timezone, name: String(loc.name || "your location").slice(0, 60) };
}

const pad = (n) => String(n).padStart(2, "0");
const key = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// Chooses the date range from the wording: an explicit year, "next year", "this year", or the next ~4 months.
function rangeFor(text, today) {
  const [y, m, d] = today;
  const t = String(text || "").slice(0, 600);
  const explicit = t.match(/\b(20[2-4]\d)\b/);
  if (explicit) {
    const yr = Number(explicit[1]);
    const from = yr === y ? [y, m, d] : [yr, 1, 1];
    return { from, to: [yr, 12, 31], label: String(yr) };
  }
  if (/next year|agle (saal|sal|varsh)|अगले (साल|वर्ष)|आने वाले साल/i.test(t)) {
    return { from: [y + 1, 1, 1], to: [y + 1, 12, 31], label: String(y + 1) };
  }
  if (/this year|is (saal|sal)|इस (साल|वर्ष)|पूरे साल|whole year|full year/i.test(t)) {
    return { from: [y, m, d], to: [y, 12, 31], label: `rest of ${y}` };
  }
  const end = new Date(Date.UTC(y, m - 1, d + 130));
  return { from: [y, m, d], to: [end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate()], label: "next few months" };
}

function line(e, tz) {
  const parts = [`${e.date} (${weekday(e.date)}) ${e.name}${e.paksha ? ` Ekadashi, ${e.paksha} paksha, ${e.month}` : ""}`];
  if (e.starts) parts.push(`tithi ${e.starts.date} ${e.starts.time} to ${e.ends.date} ${e.ends.time}`);
  if (e.vaishnavaDate) parts.push(`Vaishnava/Iskcon day: ${e.vaishnavaDate}`);
  if (e.altDate) parts.push(`some panchangs: ${e.altDate}`);
  if (e.uncertain && e.notes.length) parts.push(`NOTE: ${e.notes[0]}`);
  return "- " + parts.join(" | ");
}

function weekday(dateKey) {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(dateKey + "T12:00:00Z").getUTCDay()];
}

function moonLine(e) {
  return `- ${e.date} (${weekday(e.date)}) ${e.kind} | tithi ${e.starts.date} ${e.starts.time} to ${e.ends.date} ${e.ends.time}`;
}

function buildPanchangContext(text, { location, timezone, now = Date.now() } = {}) {
  if (!wantsPanchang(text)) return null;

  const loc = validLocation(location) || panchang.DEFAULT_LOC();
  const tz = loc.timezone;
  const today = panchang.parseLocalDate(now, tz);
  const range = rangeFor(text, today);
  const lines = [];

  try {
    const pf = panchang.panchangFor(now, loc);
    lines.push(
      `Today (${pf.date}, ${pf.weekday}) at ${pf.place}: tithi at sunrise = ${pf.tithiAtSunrise}, ends ${pf.tithiEnds.date} ${pf.tithiEnds.time}; ` +
        `lunar month (amanta) = ${pf.amantaMonth}; sunrise ${pf.sunrise}.`
    );

    const t = String(text);
    const wantE = EKADASHI.test(t);
    const wantP = PURNIMA.test(t);
    const wantA = AMAVASYA.test(t);

    if (wantE || (!wantP && !wantA)) {
      const list = panchang.ekadashis(range.from, range.to, loc);
      lines.push(`\nEkadashi vrat days (${range.label}), all times ${tz}:`);
      lines.push(...(list.length ? list.map((e) => line(e, tz)) : ["- none found in this range"]));
    }
    if (wantP || wantA) {
      const list = panchang.fullAndNewMoons(range.from, range.to, loc).filter(
        (e) => (wantP && e.kind === "Purnima") || (wantA && e.kind === "Amavasya")
      );
      lines.push(`\n${[wantP && "Purnima", wantA && "Amavasya"].filter(Boolean).join(" and ")} days (${range.label}), all times ${tz}:`);
      lines.push(...(list.length ? list.map(moonLine) : ["- none found in this range"]));
    }
  } catch (error) {
    console.error("Panchang context failed:", String(error?.message || error).slice(0, 200));
    return null;
  }

  const block =
    "\n\n--- PANCHANG DATA (computed by our server for " + loc.name +
    ", Lahiri ayanamsa; tithi times are accurate to a few minutes) ---\n" +
    lines.join("\n") +
    "\n(Month names are amanta. North India's purnimanta calendar calls the Krishna paksha by the next month's name.)" +
    "\n--- END PANCHANG DATA ---\n" +
    "Answer from this data. State dates with weekday and the tithi timing. Always add one short line: the vrat day can differ by a day " +
    "between cities and traditions (Smarta / Vaishnava), so confirm with a local panchang or temple before observing; mention any 'some panchangs' alternative dates listed. " +
    "Do not invent dates that are not in the data.";

  return { block, place: loc.name };
}

module.exports = { buildPanchangContext, wantsPanchang, validLocation };
