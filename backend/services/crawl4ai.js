const { fetchJson } = require("./http");

const CRAWL4AI_URL = (process.env.CRAWL4AI_URL || "http://localhost:11235").replace(/\/+$/, "");

function isConfigured() {
  return Boolean(process.env.CRAWL4AI_URL);
}

function headers() {
  const h = { "Content-Type": "application/json" };
  if (process.env.CRAWL4AI_TOKEN) h.Authorization = `Bearer ${process.env.CRAWL4AI_TOKEN}`;
  return h;
}

function assertHttpUrl(u) {
  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    throw new Error(`Invalid URL: ${u}`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http/https URLs are allowed");
  }
  // Block internal targets so the public endpoint cannot be used to reach
  // localhost, private networks or cloud metadata services (SSRF).
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const privateHost =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    host === "::1" ||
    /^(fc|fd|fe80)/.test(host) ||
    /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  if (privateHost) {
    throw new Error("Internal addresses are not allowed");
  }
  return parsed.href;
}

// Crawl one or more pages and return clean markdown for each.
async function crawl(urls, opts = {}) {
  const list = (Array.isArray(urls) ? urls : [urls]).map(assertHttpUrl).slice(0, 10);
  if (!list.length) throw new Error("urls is required");

  const data = await fetchJson(
    `${CRAWL4AI_URL}/crawl`,
    {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        urls: list,
        browser_config: { type: "BrowserConfig", params: { headless: true } },
        crawler_config: {
          type: "CrawlerRunConfig",
          params: { cache_mode: opts.bypassCache ? "bypass" : "enabled" },
        },
      }),
    },
    opts.timeoutMs || 90000
  );

  const maxChars = Number(opts.maxChars) || 20000;
  return (data.results || []).map((r) => {
    const md = r.markdown;
    const text =
      typeof md === "string"
        ? md
        : md?.fit_markdown || md?.raw_markdown || "";
    return {
      url: r.url,
      success: r.success !== false,
      title: r.metadata?.title || "",
      markdown: text.slice(0, maxChars),
      error: r.error_message || null,
    };
  });
}

module.exports = { crawl, isConfigured };
