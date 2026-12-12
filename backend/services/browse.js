// "Browser for the AI": read any page, including JavaScript-heavy ones, and list its links.
// Tiers (first that returns real content wins):
//   1. Crawl4AI  (your own headless Chromium, if CRAWL4AI_URL is set)  -> best, private
//   2. Jina Reader (https://r.jina.ai/<url>, renders JS, returns markdown). Sends the URL to Jina; disable with BROWSE_JINA=false
//   3. Plain HTTP fetch + HTML -> text
const crawl4ai = require("./crawl4ai");

function isPrivateHost(host) {
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(host) || host.endsWith(".internal") || host.endsWith(".local") || host.includes(":");
}

function assertPublic(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) throw new Error("blocked url");
  return u;
}

async function get(url, { timeoutMs = 20000, headers = {}, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) RairolaxyAI", Accept: "text/html,text/markdown,*/*", ...headers } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|tr|h\d|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
}

function extractLinks(source, baseUrl) {
  const out = new Map();
  const add = (href, text) => {
    try {
      const abs = new URL(String(href).trim().replace(/&amp;/g, "&"), baseUrl).toString();
      if (!/^https?:/.test(abs)) return;
      if (!out.has(abs)) out.set(abs, String(text || "").replace(/\s+/g, " ").trim().slice(0, 140));
    } catch { /* ignore bad href */ }
  };
  for (const m of String(source).matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) add(m[1], m[2].replace(/<[^>]+>/g, " "));
  for (const m of String(source).matchAll(/\[([^\]]{0,140})\]\((https?:[^)\s]+)\)/g)) add(m[2], m[1]);
  return [...out].map(([url, text]) => ({ url, text }));
}

async function browse(url, { maxChars = 40000, fetchImpl, wantLinks = true } = {}) {
  const u = assertPublic(url);
  const tried = [];
  const done = (tier, text, links) => ({ url: u.toString(), tier, text: text.slice(0, maxChars), links: wantLinks ? links.slice(0, 300) : [], truncated: text.length > maxChars });

  if (crawl4ai.isConfigured()) {
    try {
      const r = await crawl4ai.crawl([u.toString()], {});
      const first = Array.isArray(r?.results) ? r.results[0] : null;
      const md = first?.markdown?.raw_markdown || first?.markdown || first?.cleaned_html || "";
      if (typeof md === "string" && md.length > 200) return done("crawl4ai", md, extractLinks(first?.html || md, u.toString()));
      tried.push("crawl4ai: empty");
    } catch (e) { tried.push(`crawl4ai: ${e.message}`); }
  }
  if (process.env.BROWSE_JINA !== "false") {
    try {
      const md = await get(`https://r.jina.ai/${u.toString()}`, { fetchImpl, timeoutMs: 30000, headers: { Accept: "text/markdown" } });
      if (md.length > 200) return done("jina", md, extractLinks(md, u.toString()));
      tried.push("jina: empty");
    } catch (e) { tried.push(`jina: ${e.message}`); }
  }
  try {
    const html = await get(u.toString(), { fetchImpl });
    const text = htmlToText(html);
    if (text.length > 100 || /<a\b/i.test(html)) return done("http", text, extractLinks(html, u.toString()));
    tried.push("http: empty");
  } catch (e) { tried.push(`http: ${e.message}`); }
  const err = new Error("page could not be read");
  err.tried = tried;
  throw err;
}

module.exports = { browse, htmlToText, extractLinks, isPrivateHost, assertPublic };
