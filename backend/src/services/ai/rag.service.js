const crypto = require('crypto');
const { Pool } = require('pg');
const prisma = require('../../db/prisma');
const { embedText } = require('./aiProvider');
const { calcHoursBetween, DAY_NAMES } = require('../analytics.service');

// Dedicated pg pool for raw vector & full-text queries (Prisma Unsupported("vector") requires raw SQL)
let vectorPool = null;
function getPool() {
  if (!vectorPool) {
    vectorPool = new Pool({
      connectionString: process.env.POSTGRES_URL || process.env.DATABASE_URL,
    });
  }
  return vectorPool;
}

function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function toVectorLiteral(vec) {
  return `[${vec.map((n) => Number(n).toFixed(6)).join(',')}]`;
}

// ── Contextual Formatters (Enriched chunks for stronger RAG retrieval) ─────────
function formatDailyInsightDoc(insight, week) {
  const dateStr = new Date(insight.insight_date).toISOString().slice(0, 10);
  const dayName = DAY_NAMES[insight.day_of_week] || '';
  const sleepHours = calcHoursBetween(insight.sleep_time, insight.wake_up_time);

  const headerParts = [
    `Date: ${dateStr} (${dayName})`,
    week ? `Week ${week.week_number}, ${week.year}` : null,
    sleepHours !== null ? `Sleep: ${sleepHours}h (${insight.sleep_time} -> ${insight.wake_up_time})` : null,
    insight.work_hours !== null && insight.work_hours !== undefined ? `Work: ${insight.work_hours}h` : null,
    insight.energy !== null && insight.energy !== undefined ? `Energy: ${insight.energy}/10` : null,
    insight.focus !== null && insight.focus !== undefined ? `Focus: ${insight.focus}/10` : null,
    insight.satisfaction !== null && insight.satisfaction !== undefined ? `Satisfaction: ${insight.satisfaction}/10` : null,
    insight.goals_pct !== null && insight.goals_pct !== undefined ? `Goals: ${insight.goals_pct}% (${insight.goals_achieved ?? 0}/${insight.goals_total ?? 0})` : null,
  ].filter(Boolean);

  const bodyParts = [];
  if (insight.evaluation) bodyParts.push(`Day Evaluation: ${insight.evaluation}`);
  if (insight.lesson) bodyParts.push(`Lesson Learned: ${insight.lesson}`);

  if (bodyParts.length === 0) return null; // skip rows with no qualitative text

  return {
    content: `[Daily Insight | ${headerParts.join(' | ')}]\n${bodyParts.join('\n')}`,
    metadata: {
      date: dateStr,
      day_name: dayName,
      year: week?.year ?? null,
      week_number: week?.week_number ?? null,
      energy: insight.energy ?? null,
      focus: insight.focus ?? null,
      satisfaction: insight.satisfaction ?? null,
      sleep_hours: sleepHours,
      work_hours: insight.work_hours ?? null,
      goals_pct: insight.goals_pct ?? null,
    },
  };
}

function formatReminderDoc(reminder) {
  return {
    content: `[Personal Reminder | Status: ${reminder.is_active ? 'Active' : 'Inactive'} | Title: ${reminder.title}]\n${reminder.content}`,
    metadata: {
      title: reminder.title,
      is_active: reminder.is_active,
      date: new Date(reminder.updated_at || reminder.created_at).toISOString().slice(0, 10),
    },
  };
}

function formatWeekGoalDoc(weekGoal, week) {
  const parts = [
    `[Weekly Goal | ${week ? `Week ${week.week_number}, ${week.year}` : `Week ID ${weekGoal.week_id}`} | Status: ${weekGoal.is_checked ? 'Completed' : 'Pending'}]`,
    `Goal: ${weekGoal.designation}`,
  ];
  if (weekGoal.notes) parts.push(`Notes: ${weekGoal.notes}`);

  return {
    content: parts.join('\n'),
    metadata: {
      year: week?.year ?? null,
      week_number: week?.week_number ?? null,
      is_checked: weekGoal.is_checked,
      date: week?.start_date ? new Date(week.start_date).toISOString().slice(0, 10) : null,
    },
  };
}

function formatWeeklySummaryDoc(summary, week) {
  return {
    content: `[Weekly AI Summary | Week ${week.week_number}, ${week.year} (${new Date(week.start_date).toISOString().slice(0, 10)} to ${new Date(week.end_date).toISOString().slice(0, 10)})]\n${summary.summary_text}`,
    metadata: {
      year: week.year,
      week_number: week.week_number,
      date: new Date(week.start_date).toISOString().slice(0, 10),
    },
  };
}

// ── Upsert & Delete ───────────────────────────────────────────────────────────
async function upsertAiDocument({ sourceType, sourceId, content, metadata = {} }) {
  const cleaned = String(content || '').trim();
  if (!cleaned) return null;

  const hash = sha256(cleaned);
  const pool = getPool();

  // Skip re-embedding if content hash hasn't changed and embedding already exists
  const existing = await pool.query(
    `SELECT id, content_hash, (embedding IS NOT NULL) AS has_embedding
     FROM ai_documents WHERE source_type = $1 AND source_id = $2`,
    [sourceType, Number(sourceId)]
  );

  if (existing.rows[0]?.content_hash === hash && existing.rows[0]?.has_embedding) {
    // Still update metadata if needed
    await pool.query(
      `UPDATE ai_documents SET metadata = $3::jsonb, updated_at = NOW()
       WHERE source_type = $1 AND source_id = $2`,
      [sourceType, Number(sourceId), JSON.stringify(metadata)]
    );
    return { skipped: true, id: existing.rows[0].id };
  }

  const vec = await embedText(cleaned, 'RETRIEVAL_DOCUMENT');
  if (!vec) return null;
  const vecLit = toVectorLiteral(vec);

  const res = await pool.query(
    `INSERT INTO ai_documents (source_type, source_id, content, content_hash, metadata, embedding, search_tsv, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::vector, to_tsvector('simple', $3), NOW(), NOW())
     ON CONFLICT (source_type, source_id) DO UPDATE SET
       content = EXCLUDED.content,
       content_hash = EXCLUDED.content_hash,
       metadata = EXCLUDED.metadata,
       embedding = EXCLUDED.embedding,
       search_tsv = to_tsvector('simple', EXCLUDED.content),
       updated_at = NOW()
     RETURNING id`,
    [sourceType, Number(sourceId), cleaned, hash, JSON.stringify(metadata), vecLit]
  );

  return { skipped: false, id: res.rows[0]?.id };
}

async function deleteAiDocument(sourceType, sourceId) {
  const pool = getPool();
  await pool.query(
    `DELETE FROM ai_documents WHERE source_type = $1 AND source_id = $2`,
    [sourceType, Number(sourceId)]
  );
}

// ── Fire-and-forget Sync Helpers for Existing Controllers ─────────────────────
function syncDailyInsightAsync(insightId) {
  if (!process.env.GEMINI_API_KEY) return;
  setImmediate(async () => {
    try {
      const insight = await prisma.dailyInsight.findUnique({
        where: { id: Number(insightId) },
        include: { week: true },
      });
      if (!insight) return;
      const doc = formatDailyInsightDoc(insight, insight.week);
      if (!doc) {
        await deleteAiDocument('daily_insight', insight.id);
        return;
      }
      await upsertAiDocument({
        sourceType: 'daily_insight',
        sourceId: insight.id,
        content: doc.content,
        metadata: doc.metadata,
      });
    } catch (err) {
      console.warn('[RAG syncDailyInsightAsync]', err.message);
    }
  });
}

function syncReminderAsync(reminderId) {
  if (!process.env.GEMINI_API_KEY) return;
  setImmediate(async () => {
    try {
      const reminder = await prisma.reminders.findUnique({ where: { id: Number(reminderId) } });
      if (!reminder) return;
      const doc = formatReminderDoc(reminder);
      await upsertAiDocument({
        sourceType: 'reminder',
        sourceId: reminder.id,
        content: doc.content,
        metadata: doc.metadata,
      });
    } catch (err) {
      console.warn('[RAG syncReminderAsync]', err.message);
    }
  });
}

function syncWeekGoalAsync(weekGoalId) {
  if (!process.env.GEMINI_API_KEY) return;
  setImmediate(async () => {
    try {
      const wg = await prisma.week_Goal.findUnique({
        where: { id: Number(weekGoalId) },
        include: { week: true },
      });
      if (!wg) return;
      const doc = formatWeekGoalDoc(wg, wg.week);
      await upsertAiDocument({
        sourceType: 'week_goal',
        sourceId: wg.id,
        content: doc.content,
        metadata: doc.metadata,
      });
    } catch (err) {
      console.warn('[RAG syncWeekGoalAsync]', err.message);
    }
  });
}

function deleteAiDocumentAsync(sourceType, sourceId) {
  setImmediate(async () => {
    try {
      await deleteAiDocument(sourceType, sourceId);
    } catch (err) {
      console.warn('[RAG deleteAiDocumentAsync]', err.message);
    }
  });
}

// ── Hybrid Search: Vector Similarity + Postgres FTS + RRF ─────────────────────
async function searchPersonalMemory({
  query,
  sourceTypes = null,
  fromDate = null,
  toDate = null,
  limit = 6,
} = {}) {
  const cleaned = String(query || '').trim();
  if (!cleaned) return { results: [] };

  const safeLimit = Math.min(Math.max(1, Number(limit) || 6), 15);
  const pool = getPool();

  const filters = ['embedding IS NOT NULL'];
  const params = [];

  if (Array.isArray(sourceTypes) && sourceTypes.length > 0) {
    params.push(sourceTypes);
    filters.push(`source_type = ANY($${params.length}::text[])`);
  }
  if (fromDate) {
    params.push(fromDate);
    filters.push(`(metadata->>'date' IS NULL OR metadata->>'date' >= $${params.length})`);
  }
  if (toDate) {
    params.push(toDate);
    filters.push(`(metadata->>'date' IS NULL OR metadata->>'date' <= $${params.length})`);
  }

  const whereSql = filters.join(' AND ');

  // 1. Vector search
  const queryVec = await embedText(cleaned, 'RETRIEVAL_QUERY');
  const vecParamIdx = params.length + 1;
  const vecParams = [...params, toVectorLiteral(queryVec)];

  const vecSql = `
    SELECT id, source_type, source_id, content, metadata,
           1 - (embedding <=> $${vecParamIdx}::vector) AS similarity
    FROM ai_documents
    WHERE ${whereSql}
    ORDER BY embedding <=> $${vecParamIdx}::vector
    LIMIT 15
  `;

  // 2. Full-text search (keyword boost for exact terms like "Fajr", "Week 48", "TikTok")
  const ftsParamIdx = params.length + 1;
  const ftsParams = [...params, cleaned];

  const ftsSql = `
    SELECT id, source_type, source_id, content, metadata,
           ts_rank_cd(search_tsv, plainto_tsquery('simple', $${ftsParamIdx})) AS fts_rank
    FROM ai_documents
    WHERE ${whereSql}
      AND search_tsv @@ plainto_tsquery('simple', $${ftsParamIdx})
    ORDER BY fts_rank DESC
    LIMIT 15
  `;

  const [vecRes, ftsRes] = await Promise.all([
    pool.query(vecSql, vecParams),
    pool.query(ftsSql, ftsParams),
  ]);

  // Reciprocal Rank Fusion (RRF, k = 60)
  const K = 60;
  const fused = new Map();

  vecRes.rows.forEach((row, idx) => {
    const score = 1 / (K + idx + 1);
    fused.set(row.id, {
      id: row.id,
      source_type: row.source_type,
      source_id: row.source_id,
      content: row.content,
      metadata: row.metadata,
      similarity: Number(row.similarity?.toFixed(4) ?? 0),
      fts_rank: 0,
      rrf_score: score,
    });
  });

  ftsRes.rows.forEach((row, idx) => {
    const score = 1 / (K + idx + 1);
    const prev = fused.get(row.id);
    if (prev) {
      prev.fts_rank = Number(row.fts_rank?.toFixed(4) ?? 0);
      prev.rrf_score += score * 1.1; // slight boost when both semantic & exact keyword match
    } else {
      fused.set(row.id, {
        id: row.id,
        source_type: row.source_type,
        source_id: row.source_id,
        content: row.content,
        metadata: row.metadata,
        similarity: 0,
        fts_rank: Number(row.fts_rank?.toFixed(4) ?? 0),
        rrf_score: score,
      });
    }
  });

  const ranked = [...fused.values()]
    .sort((a, b) => b.rrf_score - a.rrf_score)
    .slice(0, safeLimit);

  return {
    query: cleaned,
    total_candidates: fused.size,
    results: ranked,
  };
}

module.exports = {
  formatDailyInsightDoc,
  formatReminderDoc,
  formatWeekGoalDoc,
  formatWeeklySummaryDoc,
  upsertAiDocument,
  deleteAiDocument,
  syncDailyInsightAsync,
  syncReminderAsync,
  syncWeekGoalAsync,
  deleteAiDocumentAsync,
  searchPersonalMemory,
};
