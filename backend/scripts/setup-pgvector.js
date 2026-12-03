require('dotenv').config();
const { Pool } = require('pg');

async function enableExtension() {
  const pool = new Pool({
    connectionString: process.env.POSTGRES_URL || process.env.DATABASE_URL,
  });
  try {
    await pool.query('CREATE EXTENSION IF NOT EXISTS vector;');
    const ext = await pool.query(
      "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';"
    );
    console.log('pgvector extension:', ext.rows);

    if (process.argv.includes('--indexes')) {
      await pool.query(`
        CREATE INDEX IF NOT EXISTS ai_documents_embedding_hnsw_idx
        ON ai_documents USING hnsw (embedding vector_cosine_ops);
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS ai_documents_search_tsv_gin_idx
        ON ai_documents USING gin (search_tsv);
      `);
      console.log('Created HNSW vector index and GIN tsvector index on ai_documents.');
    }
  } finally {
    await pool.end();
  }
}

enableExtension().catch((err) => {
  console.error('pgvector setup failed:', err);
  process.exit(1);
});
