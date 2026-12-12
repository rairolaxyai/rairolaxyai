// Orders discovered Gemini models: newest generation first, fast tiers before slow ones.
// (The old code sorted names alphabetically, which put gemini-1.5 before gemini-3.)
function parse(name) {
  const n = String(name).toLowerCase();
  const m = n.match(/gemini-(\d+(?:\.\d+)?)/);
  const version = m ? parseFloat(m[1]) : 0;
  let tier = 4; // unknown
  if (n.includes("flash") && n.includes("lite")) tier = 2;
  else if (n.includes("flash")) tier = 1;
  else if (n.includes("pro")) tier = 3;
  const preview = /preview|exp|experimental/.test(n) ? 1 : 0;
  const dated = /-\d{3,}$|-\d{2}-\d{2}/.test(n) ? 1 : 0; // pinned snapshots last
  return { version, tier, preview, dated };
}

function compareModels(a, b) {
  const x = parse(a);
  const y = parse(b);
  // Keep a model at most one generation behind the newest ahead of slower tiers:
  if (x.tier !== y.tier) return x.tier - y.tier;
  if (x.version !== y.version) return y.version - x.version;
  if (x.preview !== y.preview) return x.preview - y.preview;
  if (x.dated !== y.dated) return x.dated - y.dated;
  return String(a).localeCompare(String(b));
}

// tier: "fast" (lite/flash first), "default" (flash first), "smart" (pro first, then flash)
function orderFor(models, tier = "default") {
  const rank = { fast: { 2: 0, 1: 1, 3: 2, 4: 3 }, default: { 1: 0, 2: 1, 3: 2, 4: 3 }, smart: { 3: 0, 1: 1, 2: 2, 4: 3 } }[tier] || { 1: 0, 2: 1, 3: 2, 4: 3 };
  return [...models].sort((a, b) => {
    const x = parse(a), y = parse(b);
    if (rank[x.tier] !== rank[y.tier]) return rank[x.tier] - rank[y.tier];
    if (x.version !== y.version) return y.version - x.version;
    if (x.preview !== y.preview) return x.preview - y.preview;
    if (x.dated !== y.dated) return x.dated - y.dated;
    return String(a).localeCompare(String(b));
  });
}

module.exports = { compareModels, parse, orderFor };
