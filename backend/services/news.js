// Latest headlines from Google News RSS (free, no key). Used for "aaj ki news" and as an
// extra, dated source for any current-events question.
const { fetchText } = require("./http");

const CACHE = new Map(); // url -> { at, items }
const TTL_MS = 5 * 60 * 1000;

function decode(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
}

function parseRss(xml, limit = 10) {
  const items = [];
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    let title = tag(block, "title");
    const link = tag(block, "link");
    const pub = tag(block, "pubDate");
    let source = tag(block, "source");
    if (!source) {
      const i = title.lastIndexOf(" - ");
      if (i > 0) source = title.slice(i + 3);
    }
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    if (!title || !link) continue;
    const t = Date.parse(pub);
    items.push({
      title,
      url: link,
      source,
      published: Number.isFinite(t) ? new Date(t).toISOString() : "",
      snippet: "",
    });
    if (items.length >= limit) break;
  }
  return items;
}

const hasDevanagari = (s) => /[ऀ-ॿ]/.test(s);

// query empty => top stories. when: "1d" | "7d" | "30d" | "1y"
async function fetchNews(query, { when = "7d", limit = 8, lang } = {}) {
  const q = String(query || "").trim();
  const language = lang || (hasDevanagari(q) ? "hi" : "en");
  const hl = language === "hi" ? "hi" : "en-IN";
  const ceid = language === "hi" ? "IN:hi" : "IN:en";
  const url = q
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:${when}`)}&hl=${hl}&gl=IN&ceid=${ceid}`
    : `https://news.google.com/rss?hl=${hl}&gl=IN&ceid=${ceid}`;

  const hit = CACHE.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.items.slice(0, limit);

  const items = parseRss(await fetchText(url, 8000), limit);
  CACHE.set(url, { at: Date.now(), items });
  if (CACHE.size > 200) CACHE.delete(CACHE.keys().next().value);
  return items;
}

// Words that only say "give me the news", so the feed query keeps just the topic.
function topicOf(text) {
  return String(text || "")
    .replace(/\b(aaj|abhi|ki|ka|ke|kya|hai|hain|batao|bataiye|bata|do|de|dikhao|latest|today'?s?|todays|top|breaking|headlines?|news|khabar|khabren|samachar|please|tell|me|what|is|are|the|about|on|of|in)\b/gi, " ")
    .replace(/आज|अभी|की|का|के|क्या|है|हैं|बताओ|बताइए|दो|ताज़ा|ताजा|खबर|खबरें|समाचार|न्यूज़|न्यूज|ताजा/g, " ")
    .replace(/[?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

module.exports = { fetchNews, parseRss, topicOf };
