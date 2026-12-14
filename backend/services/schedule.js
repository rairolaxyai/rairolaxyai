// "8 baje mummy ko good morning bhejna" / "10 minute baad ..." / "kal subah 7 baje ..."
// Returns { atMs, rest } where rest is the command without the time words, or null.
// Works in the user's UTC offset (default India, +330 minutes) so the server clock zone does not matter.

const NUMW = { ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, saat: 7, aath: 8, das: 10, "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5, "सात": 7, "आठ": 8, "दस": 10, "बीस": 20, "पंद्रह": 15, "तीस": 30 };

const REL = /(\d+|ek|do|teen|char|paanch|panch|saat|aath|das|एक|दो|तीन|चार|पाँच|पांच|सात|आठ|दस|बीस|पंद्रह|तीस)\s*(minute|min|mins|minutes|मिनट|ghante|ghanta|ghantay|घंटे|घंटा|hour|hours|hr|hrs)\s*(baad|बाद|me|में|mein|later|ke baad|के बाद)/i;
const ABS = /(?:(kal|कल|aaj|आज|parso|परसों|परसो)\s*)?(?:(subah|सुबह|savere|morning|dopahar|दोपहर|shaam|शाम|evening|raat|रात|night)\s*)?(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(baje|बजे|am|pm|a\.m\.|p\.m\.|o'clock)(?:\s*(subah|सुबह|savere|morning|dopahar|दोपहर|shaam|शाम|evening|raat|रात|night))?/i;

// "mummy ko message karo ki mai 7:50am par aaunga": the time is part of the message, not a schedule.
const CONTENT_MARK = /(?:^|\s)(ki|kii|ke|कि|के|ki\s+main|bolo|bol\s*do|likho|likh\s*do|लिखो|बोलो|लिख\s*दो|बोल\s*दो)(?=\s)/i;
function timeIsMessageContent(t, idx) { return idx > 0 && CONTENT_MARK.test(t.slice(0, idx)); }

function parseWhen(text, now = new Date(), tzOffsetMin = 330) {
  const t = String(text || "");
  const nowMs = now.getTime();
  let m = t.match(REL);
  if (m && timeIsMessageContent(t, m.index)) return null;
  if (m) {
    const v = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMW[m[1].toLowerCase()] || 0;
    if (!v) return null;
    const hours = /^(ghant|घंट|hour|hr)/i.test(m[2]);
    return { atMs: nowMs + v * (hours ? 3600000 : 60000), rest: t.replace(m[0], " ").replace(/\s+/g, " ").trim() };
  }
  m = t.match(ABS);
  if (!m || timeIsMessageContent(t, m.index)) return null;
  const day = (m[1] || "").toLowerCase();
  const per = (m[2] || m[6] || "").toLowerCase();
  const h = Number(m[3]);
  const mi = Number(m[4] || 0);
  const u = (m[5] || "").toLowerCase();
  if (h > 24 || mi > 59) return null;
  const dOff = /kal|कल/.test(day) ? 1 : /parso|परस/.test(day) ? 2 : 0;
  let pm = null;
  if (/^p/.test(u)) pm = true;
  else if (/^a/.test(u)) pm = false;
  else if (/subah|सुबह|savere|morning/.test(per)) pm = false;
  else if (/dopahar|दोपहर|shaam|शाम|evening/.test(per)) pm = true;
  else if (/raat|रात|night/.test(per)) pm = h >= 6 && h <= 11;
  // local "wall clock" = UTC shifted by the user's offset; build the target in that frame, then shift back
  const local = new Date(nowMs + tzOffsetMin * 60000);
  const dayStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dOff);
  const mk = (hh) => dayStart + (hh * 60 + mi) * 60000 - tzOffsetMin * 60000;
  let at;
  if (h >= 13 || h === 0) at = mk(h % 24);
  else if (pm !== null) at = mk((h % 12) + (pm ? 12 : 0));
  else if (dOff > 0) at = mk(h >= 5 && h <= 11 ? h : h === 12 ? 12 : h + 12);
  else {
    const a1 = mk(h % 12), a2 = mk((h % 12) + 12);
    at = a1 > nowMs + 20000 ? a1 : a2;
    if (at <= nowMs + 20000) at = a1 + 86400000;
  }
  if (at <= nowMs + 20000 && dOff === 0) at += 86400000;
  return { atMs: at, rest: t.replace(m[0], " ").replace(/\s+/g, " ").trim() };
}

module.exports = { parseWhen };
