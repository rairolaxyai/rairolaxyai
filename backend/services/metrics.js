// In-process monitoring: counters + latency percentiles. Client-reported telemetry (battery, interruptions) is bounded.
class Metrics {
  constructor() { this.c = {}; this.lat = {}; this.client = { reports: 0, interruptions: 0, batteryDrops: [] }; this.started = Date.now(); }
  inc(name, n = 1) { this.c[name] = (this.c[name] || 0) + n; }
  time(name, ms) { const a = this.lat[name] || (this.lat[name] = []); a.push(Math.round(ms)); if (a.length > 500) a.shift(); }
  pct(a, p) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
  clientReport(r = {}) {
    const n = v => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(1e6, Number(v))) : 0);
    this.client.reports++; this.client.interruptions += n(r.interruptions);
    const d = Number(r.batteryPercentPerHour); if (Number.isFinite(d) && d >= 0 && d <= 100) { this.client.batteryDrops.push(d); if (this.client.batteryDrops.length > 200) this.client.batteryDrops.shift(); }
  }
  snapshot() {
    const lat = {}; for (const [k, a] of Object.entries(this.lat)) lat[k] = { n: a.length, p50: this.pct(a, .5), p95: this.pct(a, .95), max: Math.max(...a) };
    const b = this.client.batteryDrops; return { uptimeSec: Math.round((Date.now() - this.started) / 1000), counters: this.c, latencyMs: lat, client: { reports: this.client.reports, interruptions: this.client.interruptions, batteryPercentPerHourAvg: b.length ? +(b.reduce((x, y) => x + y, 0) / b.length).toFixed(2) : null } };
  }
}
module.exports = { Metrics };
