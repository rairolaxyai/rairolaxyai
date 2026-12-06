// "Remember this" memory for logged-in users, stored in PostgreSQL.
// Facts are only saved when the user asks ("remember that...", "yaad rakhna...").
const REMEMBER = /^\s*(?:please\s+|plz\s+)?(?:remember|yaad\s*rakh(?:na|o|ana)?|याद\s*रख(?:ना|ो|ना)?)\s*(?:that|ki|कि|:)?\s+(.{3,300})$/is;
const FORGET_ALL = /^\s*(?:forget everything|forget all|clear (?:my )?memory|sab bhool ja(?:o|na)?|सब भूल जा(?:ओ|ना)?)\s*[.!]?\s*$/i;

function extractRemember(text) {
  const m = String(text || "").match(REMEMBER);
  return m ? m[1].trim().replace(/\s+/g, " ").slice(0, 300) : null;
}
function isForgetAll(text) {
  return FORGET_ALL.test(String(text || ""));
}

let ready = false;
async function ensureTables(pool) {
  if (ready) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_memories (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      fact TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_user_memories_user ON user_memories(user_id);
    CREATE TABLE IF NOT EXISTS feedback (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT,
      conversation_id TEXT,
      rating SMALLINT NOT NULL,
      comment TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`);
  ready = true;
}

async function listMemories(pool, userId, limit = 30) {
  await ensureTables(pool);
  const r = await pool.query(
    `SELECT id, fact, created_at FROM user_memories WHERE user_id=$1 ORDER BY id DESC LIMIT $2`,
    [userId, limit]
  );
  return r.rows;
}

async function addMemory(pool, userId, fact) {
  await ensureTables(pool);
  const count = await pool.query(`SELECT COUNT(*)::int AS n FROM user_memories WHERE user_id=$1`, [userId]);
  if (count.rows[0].n >= 50) {
    // Keep the newest 49 so one new fact always fits.
    await pool.query(
      `DELETE FROM user_memories WHERE id IN (
         SELECT id FROM user_memories WHERE user_id=$1 ORDER BY id ASC LIMIT $2)`,
      [userId, count.rows[0].n - 49]
    );
  }
  const r = await pool.query(
    `INSERT INTO user_memories (user_id, fact) VALUES ($1,$2) RETURNING id, fact, created_at`,
    [userId, fact]
  );
  return r.rows[0];
}

async function deleteMemory(pool, userId, id) {
  await ensureTables(pool);
  const r = await pool.query(`DELETE FROM user_memories WHERE id=$1 AND user_id=$2`, [id, userId]);
  return r.rowCount > 0;
}

async function clearMemories(pool, userId) {
  await ensureTables(pool);
  await pool.query(`DELETE FROM user_memories WHERE user_id=$1`, [userId]);
}

module.exports = {
  extractRemember, isForgetAll, ensureTables, listMemories, addMemory, deleteMemory, clearMemories,
};
