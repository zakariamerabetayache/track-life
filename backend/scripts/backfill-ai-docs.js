require('dotenv').config();
const prisma = require('../src/db/prisma');
const rag = require('../src/services/ai/rag.service');

async function backfill() {
  let indexed = 0;
  let skipped = 0;

  const [insights, reminders, weekGoals, summaries] = await Promise.all([
    prisma.dailyInsight.findMany({ include: { week: true }, orderBy: { insight_date: 'asc' } }),
    prisma.reminders.findMany({ orderBy: { id: 'asc' } }),
    prisma.week_Goal.findMany({ include: { week: true }, orderBy: { id: 'asc' } }),
    prisma.weeklySummary.findMany({ include: { week: true }, orderBy: { id: 'asc' } }),
  ]);

  console.log(
    `Found ${insights.length} daily_insights, ${reminders.length} reminders, ${weekGoals.length} week_goals, ${summaries.length} weekly_summaries.`
  );

  for (const ins of insights) {
    const doc = rag.formatDailyInsightDoc(ins, ins.week);
    if (!doc) continue;
    const res = await rag.upsertAiDocument({
      sourceType: 'daily_insight',
      sourceId: ins.id,
      content: doc.content,
      metadata: doc.metadata,
    });
    if (res?.skipped) skipped++;
    else if (res) indexed++;
  }

  for (const r of reminders) {
    const doc = rag.formatReminderDoc(r);
    const res = await rag.upsertAiDocument({
      sourceType: 'reminder',
      sourceId: r.id,
      content: doc.content,
      metadata: doc.metadata,
    });
    if (res?.skipped) skipped++;
    else if (res) indexed++;
  }

  for (const wg of weekGoals) {
    const doc = rag.formatWeekGoalDoc(wg, wg.week);
    const res = await rag.upsertAiDocument({
      sourceType: 'week_goal',
      sourceId: wg.id,
      content: doc.content,
      metadata: doc.metadata,
    });
    if (res?.skipped) skipped++;
    else if (res) indexed++;
  }

  for (const ws of summaries) {
    const doc = rag.formatWeeklySummaryDoc(ws, ws.week);
    const res = await rag.upsertAiDocument({
      sourceType: 'weekly_summary',
      sourceId: ws.id,
      content: doc.content,
      metadata: doc.metadata,
    });
    if (res?.skipped) skipped++;
    else if (res) indexed++;
  }

  console.log(`Backfill complete: ${indexed} embedded, ${skipped} unchanged/skipped.`);
}

backfill()
  .catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
