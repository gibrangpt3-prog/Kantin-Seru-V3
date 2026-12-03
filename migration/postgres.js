'use strict';

const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diatur. Isi melalui environment variable lokal atau Vercel.');
}

// Supabase Transaction Pooler: gunakan prepared statements=false agar kompatibel
// dengan PgBouncer transaction mode.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production'
    ? { rejectUnauthorized: false }
    : undefined,
  max: Number(process.env.PG_POOL_MAX || 5),
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000,
  allowExitOnIdle: true,
  options: '-c search_path=public',
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error);
});

async function query(text, values = []) {
  return pool.query(text, values);
}

async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('PostgreSQL rollback failed:', rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function checkConnection() {
  const result = await query('SELECT current_database() AS database, NOW() AS server_time');
  return result.rows[0];
}

module.exports = { pool, query, withTransaction, checkConnection };
