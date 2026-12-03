const prisma = require('../db/prisma');
const asyncHandler = require('../utils/asyncHandler');
const { NotFoundError } = require('../utils/errors');
const { getISOWeekInfo, getOrCreateWeek } = require('../utils/weekHelpers');
const agent = require('../services/ai/agent.service');
const rag = require('../services/ai/rag.service');
const analytics = require('../services/analytics.service');

// ── GET /api/ai/conversations ─────────────────────────────────────────────────
const listConversations = asyncHandler(async (_req, res) => {
  const conversations = await prisma.aiConversation.findMany({
    where: { is_archived: false },
    orderBy: { last_message_at: 'desc' },
    take: 50,
    include: {
      _count: { select: { messages: true } },
    },
  });
  res.json({ success: true, data: conversations });
});

// ── POST /api/ai/conversations ────────────────────────────────────────────────
const createConversation = asyncHandler(async (req, res) => {
  const { title } = req.validatedBody || req.body || {};
  const conv = await prisma.aiConversation.create({
    data: { title: title || 'New Conversation' },
  });
  res.status(201).json({ success: true, data: conv });
});

// ── GET /api/ai/conversations/:id ─────────────────────────────────────────────
const getConversation = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const conv = await prisma.aiConversation.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { created_at: 'asc' } },
    },
  });
  if (!conv) throw new NotFoundError(`Conversation ${id} not found.`);
  res.json({ success: true, data: conv });
});

// ── DELETE /api/ai/conversations/:id ──────────────────────────────────────────
const deleteConversation = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.aiConversation.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError(`Conversation ${id} not found.`);

  await prisma.aiConversation.delete({ where: { id } });
  await rag.deleteAiDocument('conversation_memory', id).catch(() => {});
  res.json({ success: true, message: 'Conversation deleted.' });
});

// ── POST /api/ai/chat (SSE Streaming) ─────────────────────────────────────────
const chat = async (req, res) => {
  const { conversation_id, message } = req.validatedBody || req.body;

  // Ensure a conversation exists (create on demand if omitted)
  let convId = conversation_id;
  if (!convId) {
    const conv = await prisma.aiConversation.create({
      data: { title: 'New Conversation' },
    });
    convId = conv.id;
  } else {
    const existing = await prisma.aiConversation.findUnique({ where: { id: convId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: `Conversation ${convId} not found.` });
    }
  }

  // Switch response to Server-Sent Events
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (payload) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent({ type: 'conversation', conversationId: convId });

  try {
    await agent.streamChatTurn({
      conversationId: convId,
      userMessage: message,
      onEvent: sendEvent,
    });
  } catch (err) {
    console.error('[AI chat error]', err);
    sendEvent({
      type: 'error',
      message: err.message || 'AI request failed. Please verify GEMINI_API_KEY and try again.',
    });
  } finally {
    if (!res.writableEnded) res.end();
  }
};

// ── POST /api/ai/actions/confirm ──────────────────────────────────────────────
const confirmAction = asyncHandler(async (req, res) => {
  const { message_id, action_id, type, payload, decision } = req.validatedBody || req.body;
  let result = null;

  if (decision === 'confirm') {
    if (type === 'create_reminder') {
      const reminder = await prisma.reminders.create({
        data: {
          title: String(payload.title || 'AI Coaching Reminder').slice(0, 255),
          content: String(payload.content || ''),
          is_active: payload.is_active !== false,
        },
      });
      rag.syncReminderAsync(reminder.id);
      result = { reminder };
    } else if (type === 'log_daily_insight') {
      const today = new Date();
      const { year, week } = getISOWeekInfo(today);
      const currentWeek = await getOrCreateWeek(year, week);
      const dayOfWeek = today.getDay();

      const d = new Date(currentWeek.start_date);
      d.setDate(d.getDate() + dayOfWeek);
      const insightDate = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

      const allowedKeys = [
        'sleep_time',
        'wake_up_time',
        'energy',
        'focus',
        'satisfaction',
        'work_hours',
        'evaluation',
        'lesson',
      ];
      const fields = {};
      for (const k of allowedKeys) {
        if (payload[k] !== undefined && payload[k] !== null) {
          fields[k] = payload[k];
        }
      }

      const insight = await prisma.dailyInsight.upsert({
        where: { week_id_day_of_week: { week_id: currentWeek.id, day_of_week: dayOfWeek } },
        create: {
          week_id: currentWeek.id,
          day_of_week: dayOfWeek,
          insight_date: insightDate,
          ...fields,
        },
        update: fields,
      });
      rag.syncDailyInsightAsync(insight.id);
      result = { insight };
    }
  }

  // Update action status inside saved message if message_id provided
  if (message_id) {
    const msg = await prisma.aiMessage.findUnique({ where: { id: Number(message_id) } });
    if (msg && Array.isArray(msg.proposed_actions_json)) {
      const updatedActions = msg.proposed_actions_json.map((a) =>
        a.id === action_id ? { ...a, status: decision === 'confirm' ? 'confirmed' : 'dismissed' } : a
      );
      await prisma.aiMessage.update({
        where: { id: msg.id },
        data: { proposed_actions_json: updatedActions },
      });
    }
  }

  res.json({
    success: true,
    status: decision === 'confirm' ? 'confirmed' : 'dismissed',
    data: result,
  });
});

// ── GET /api/ai/memory ────────────────────────────────────────────────────────
const listMemory = asyncHandler(async (_req, res) => {
  const [facts, docCounts, recentTraces] = await Promise.all([
    prisma.aiMemoryFact.findMany({
      where: { is_active: true },
      orderBy: [{ updated_at: 'desc' }],
    }),
    prisma.aiDocument.groupBy({
      by: ['source_type'],
      _count: { id: true },
    }),
    prisma.aiTrace.findMany({
      orderBy: { created_at: 'desc' },
      take: 15,
    }),
  ]);

  res.json({
    success: true,
    data: {
      facts,
      indexed_documents: docCounts.map((g) => ({ source_type: g.source_type, count: g._count.id })),
      recent_traces: recentTraces,
    },
  });
});

// ── POST /api/ai/memory ───────────────────────────────────────────────────────
const addMemoryFact = asyncHandler(async (req, res) => {
  const { category, fact } = req.validatedBody || req.body;
  const created = await prisma.aiMemoryFact.create({
    data: { category, fact, confidence: 1.0 },
  });
  res.status(201).json({ success: true, data: created });
});

// ── DELETE /api/ai/memory/:id ─────────────────────────────────────────────────
const deleteMemoryFact = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.aiMemoryFact.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError(`Memory fact ${id} not found.`);
  await prisma.aiMemoryFact.delete({ where: { id } });
  res.json({ success: true, message: 'Memory fact removed.' });
});

// ── GET /api/ai/briefing/today ────────────────────────────────────────────────
const getDailyBriefing = asyncHandler(async (_req, res) => {
  const briefing = await agent.getDailyBriefing();
  res.json({ success: true, data: briefing });
});

// ── GET /api/ai/diagnostics ───────────────────────────────────────────────────
const getDiagnostics = asyncHandler(async (req, res) => {
  const days = Number(req.query.days) || 30;
  const diagnostics = await analytics.getImprovementDiagnostics({ days });
  res.json({ success: true, data: diagnostics });
});

// ── POST /api/ai/weekly-review/:year/:week ────────────────────────────────────
const generateWeeklyReview = asyncHandler(async (req, res) => {
  const { year, week } = req.validatedParams || req.params;
  const summary = await agent.generateWeeklyReview({ year, week });
  res.json({ success: true, data: summary });
});

// ── GET /api/ai/weekly-reviews ────────────────────────────────────────────────
const listWeeklyReviews = asyncHandler(async (_req, res) => {
  const reviews = await prisma.weeklySummary.findMany({
    include: { week: { select: { year: true, week_number: true, start_date: true, end_date: true } } },
    orderBy: [{ week: { year: 'desc' } }, { week: { week_number: 'desc' } }],
    take: 12,
  });
  res.json({ success: true, data: reviews });
});

module.exports = {
  listConversations,
  createConversation,
  getConversation,
  deleteConversation,
  chat,
  confirmAction,
  listMemory,
  addMemoryFact,
  deleteMemoryFact,
  getDailyBriefing,
  getDiagnostics,
  generateWeeklyReview,
  listWeeklyReviews,
};
