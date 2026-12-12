// "Explain question 3 of this year's CBSE Class 10 Maths Basic sample paper":
// find the OFFICIAL PDF, download it safely, and hand the PDF itself to the model.
const SUBJECTS = [
  { re: /maths?\s*basic|basic\s*maths?|(गणित|मैथ्स?|मैथ)\s*(बेसिक|basic)|math\s*basic|बेसिक\s*(गणित|मैथ्स?|मैथ)/i, file: "MathsBasic", name: "Mathematics Basic" },
  { re: /maths?\s*standard|standard\s*maths?|math\s*standard|(गणित|मैथ्स?|मैथ)\s*स्टैंडर्ड/i, file: "MathsStandard", name: "Mathematics Standard" },
  { re: /\bscience\b|विज्ञान/i, file: "Science", name: "Science" },
  { re: /social\s*science|\bsst\b|सामाजिक/i, file: "SocialScience", name: "Social Science" },
  { re: /english\s*(language\s*(and|&)\s*literature|lang)?|अंग्रेज़ी|अंग्रेजी/i, file: "English", name: "English" },
  { re: /hindi\s*[ab]?\b|हिंदी|हिन्दी/i, file: "HindiA", name: "Hindi" },
  { re: /\bmaths?\b|mathematics|गणित|मैथ्स?|मैथ/i, file: "MathsStandard", name: "Mathematics", ambiguous: true }
];

const NUMBER_WORDS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const { browse } = require("./browse");
const MAX_PDF_BYTES = 18 * 1024 * 1024;
const OFFICIAL_HOSTS = /(^|\.)(nic\.in|gov\.in|cbse\.gov\.in)$/i;

function sessionStart(now = new Date()) {
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1; // session begins in April
}

// Returns null when the text is not asking about a numbered question of a CBSE paper.
function detect(text, now = new Date()) {
  const t = String(text || "");
  if (!/cbse|सीबीएसई|board/i.test(t)) return null;
  if (!/sample\s*(question\s*)?paper|sqp|सैंपल|सैम्पल|नमूना|previous\s*year|pyq|marking\s*scheme/i.test(t)) return null;
  const q =
    t.match(/(?:question|ques|q|प्रश्न|क्वेश्चन|सवाल)\.?\s*(?:no\.?|number|नंबर|संख्या|num)?\s*[:#-]?\s*(\d{1,2})/i) ||
    t.match(/(\d{1,2})\s*(?:st|nd|rd|th)?\s*(?:question|ques|प्रश्न|सवाल)/i);
  let number = q ? Number(q[1]) : null;
  if (!number) {
    const w = t.toLowerCase().match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+question/);
    if (w) number = NUMBER_WORDS[w[1]];
  }
  if (!number || number > 60) return null;

  const classMatch = t.match(/(?:class|क्लास)\s*(10|12|x|xii)|(10|12)\s*(?:th|वीं|वी)|कक्षा\s*(10|12)|\bx\b|\bxii\b/i);
  const rawClass = classMatch ? (classMatch[1] || classMatch[2] || classMatch[3] || classMatch[0]).toString().toLowerCase() : "10";
  const klass = /12|xii/.test(rawClass) ? 12 : 10;

  const subject = SUBJECTS.find(s => s.re.test(t)) || null;
  const explicit = t.match(/\b(20\d{2})\s*[-–/]\s*(\d{2,4})\b/);
  const start = explicit ? Number(explicit[1]) : sessionStart(now);
  return { number, klass, subject, start, ambiguousSubject: !subject || Boolean(subject.ambiguous) };
}

function candidateUrls(req) {
  const folderFor = (s) => `Class${req.klass === 12 ? "XII" : "X"}_${s}_${String(s + 1).slice(2)}`;
  const names = req.subject ? [req.subject.file] : [];
  const urls = [];
  for (const s of [req.start, req.start - 1]) {
    for (const n of names) {
      urls.push(`https://cbseacademic.nic.in/web_material/SQP/${folderFor(s)}/${n}-SQP.pdf`);
    }
  }
  return urls;
}

function isPrivateHost(host) {
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(host) || host.endsWith(".internal") || host.endsWith(".local") || host.includes(":");
}

async function downloadPdf(url, { timeoutMs = 25000, fetchImpl = fetch } = {}) {
  const u = new URL(url);
  if (u.protocol !== "https:" || isPrivateHost(u.hostname)) throw new Error("blocked url");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 RairolaxyAI" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (res.url) {
      const finalHost = new URL(res.url).hostname;
      if (isPrivateHost(finalHost)) throw new Error("blocked redirect");
    }
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_PDF_BYTES) throw new Error("pdf too large");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_PDF_BYTES) throw new Error("pdf too large");
    if (buf.slice(0, 5).toString("latin1") !== "%PDF-") throw new Error("not a pdf");
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

// searchFn(query) -> [{url,title}] (optional; used when the direct file names miss).
async function findPaper(req, { searchFn, fetchImpl } = {}) {
  const tried = [];
  for (const url of candidateUrls(req)) {
    try {
      const buf = await downloadPdf(url, { fetchImpl });
      return { url, buf, official: true };
    } catch (e) {
      tried.push(`${url}: ${e.message}`);
    }
  }
  // Read the board's own listing pages like a browser would and pick the newest matching PDF link.
  try {
    const pages = ["https://cbseacademic.nic.in/sqp.html", `https://cbseacademic.nic.in/SQP_CLASS${req.klass === 12 ? "XII" : "X"}_${req.start}-${String(req.start + 1).slice(2)}.html`];
    const links = [];
    for (const page of pages) {
      try { links.push(...(await browse(page, { wantLinks: true, maxChars: 1000 })).links); } catch (e) { tried.push(`${page}: ${e.message}`); }
    }
    const pdfs = links
      .filter(l => /\.pdf($|\?)/i.test(l.url) && OFFICIAL_HOSTS.test(new URL(l.url).hostname))
      .map(l => ({ ...l, sc: score(l.url, req) + (req.subject && new RegExp(req.subject.name.replace(/Mathematics\s*/i, "math"), "i").test(l.text) ? 2 : 0) }))
      .filter(l => l.sc >= 6) // must match the wanted session AND subject, never an older year
      .sort((a, b) => b.sc - a.sc);
    for (const l of pdfs.slice(0, 3)) {
      try { return { url: l.url, buf: await downloadPdf(l.url, { fetchImpl }), official: true }; } catch (e) { tried.push(`${l.url}: ${e.message}`); }
    }
  } catch (e) { tried.push(`index: ${e.message}`); }
  if (searchFn) {
    const label = req.subject ? req.subject.name : "";
    const results = (await searchFn(`CBSE Class ${req.klass} ${label} sample question paper ${req.start}-${String(req.start + 1).slice(2)} cbseacademic.nic.in pdf`).catch(() => [])) || [];
    const pdfs = results
      .filter(r => { try { return OFFICIAL_HOSTS.test(new URL(r.url).hostname) && /\.pdf($|\?)/i.test(r.url); } catch { return false; } })
      .sort((a, b) => score(b.url, req) - score(a.url, req));
    for (const r of pdfs.slice(0, 3)) {
      try { return { url: r.url, buf: await downloadPdf(r.url, { fetchImpl }), official: true }; } catch (e) { tried.push(`${r.url}: ${e.message}`); }
    }
  }
  const err = new Error("official paper not found");
  err.tried = tried;
  throw err;
}

function score(url, req) {
  let s = 0;
  const yr = `${req.start}_${String(req.start + 1).slice(2)}`;
  if (url.includes(yr) || url.includes(`${req.start}-${String(req.start + 1).slice(2)}`)) s += 5;
  if (req.subject && url.toLowerCase().includes(req.subject.file.toLowerCase())) s += 3;
  if (/sqp|sample/i.test(url)) s += 1;
  return s;
}

function instructionFor(req, language = "hinglish") {
  const subj = req.subject ? req.subject.name : "the subject asked";
  return [
    `The attached PDF is the OFFICIAL CBSE Class ${req.klass} ${subj} sample question paper.`,
    `The student asks about QUESTION NUMBER ${req.number}.`,
    `1) Copy Question ${req.number} EXACTLY as printed in the PDF (all parts, options, marks). Do not paraphrase, do not take it from memory.`,
    `   If the paper has more than one section with a question numbered ${req.number}, give the one in Section A first and say which section it is.`,
    `2) Then explain it in very simple ${language === "hindi" ? "Hindi" : "Hinglish (Hindi in Roman script) unless the student wrote in Hindi script or English"}, step by step, like teaching a class 6 child: one idea per line, small numbers, verify every calculation.`,
    `3) If you cannot find question ${req.number} in the PDF, say so plainly. Never invent a question.`
  ].join("\n");
}

module.exports = { detect, candidateUrls, findPaper, downloadPdf, instructionFor, sessionStart };
