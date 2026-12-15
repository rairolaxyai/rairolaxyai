// Optional Postgres persistence for the assistant stores. Each store keeps its records in RAM and, when a pool is
// attached, mirrors them to one jsonb row (table rx_state). On start the row is loaded, so restarts and redeploys on hosts
// with an ephemeral disk (Render free) no longer lose tasks, memory or devices.
async function attach(store, pool, key) {
  await pool.query("CREATE TABLE IF NOT EXISTS rx_state (key TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  const r = await pool.query("SELECT data FROM rx_state WHERE key=$1", [key]);
  if (r.rows[0] && Array.isArray(r.rows[0].data)) store.restore(r.rows[0].data);
  let pending = false, busy = false;
  const flush = async () => {
    if (busy) { pending = true; return; }
    busy = true;
    try { do { pending = false; await pool.query("INSERT INTO rx_state(key,data,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT (key) DO UPDATE SET data=EXCLUDED.data, updated_at=NOW()", [key, JSON.stringify(store.snapshot())]); } while (pending); }
    catch (e) { console.error("pg state save failed (" + key + "):", e.message); }
    finally { busy = false; }
  };
  store.onSave = flush;
  return { flush };
}
module.exports = { attach };
