// Small fetch helper with timeout, shared by the integration services.
async function fetchJson(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const err = new Error(`Upstream ${res.status}: ${text.slice(0, 300)}`);
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { fetchJson };

// Plain-text GET (for RSS feeds) with a timeout.
async function fetchText(url, timeoutMs = 8000, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; RairolaxyBot/1.0)", ...headers },
    });
    if (!res.ok) throw new Error(`Upstream ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
module.exports.fetchText = fetchText;
