const { fetchJson } = require("./http");

const SEARXNG_URL = (process.env.SEARXNG_URL || "http://localhost:8080").replace(/\/+$/, "");

function isConfigured() {
  return Boolean(process.env.SEARXNG_URL);
}

// Calls SearXNG's JSON API (the "json" format must be enabled in settings.yml).
async function search(query, opts = {}) {
  const q = String(query || "").trim();
  if (!q) throw new Error("query is required");

  const params = new URLSearchParams({ q, format: "json" });
  if (opts.categories) params.set("categories", opts.categories);
  if (opts.language) params.set("language", opts.language);
  if (opts.timeRange) params.set("time_range", opts.timeRange);
  if (opts.page) params.set("pageno", String(opts.page));

  const data = await fetchJson(`${SEARXNG_URL}/search?${params}`, {
    headers: { Accept: "application/json" },
  });

  const limit = Math.min(Math.max(Number(opts.limit) || 10, 1), 30);
  return {
    query: q,
    results: (data.results || []).slice(0, limit).map((r) => ({
      title: r.title,
      url: r.url,
      snippet: r.content || "",
      engine: r.engine,
      published: r.publishedDate || r.pubdate || "",
    })),
    suggestions: data.suggestions || [],
  };
}

module.exports = { search, isConfigured };
