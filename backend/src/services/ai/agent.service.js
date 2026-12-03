const prisma = require('../../db/prisma');
const {
  Type,
  CHAT_MODEL,
  generateContent,
  generateContentStream,
  extractText,
} = require('./aiProvider');
const analytics = require('../analytics.service');
const rag = require('./rag.service');
const memory = require('./memory.service');

const MAX_TOOL_STEPS = 5;

// ── Gemini Tool Declarations ──────────────────────────────────────────────────
const TOOL_DECLARATIONS = [
  {
    name: 'get_improvement_diagnostics',
    description:
      'Runs deterministic statistical diagnostics over the user\'s Track Life data: 7d vs 30d momentum, sleep-to-next-day performance & Fajr correlation, weakest days of week, prayer/habit drops, streaks at risk today, work/satisfaction balance, and open weekly goals. Use this whenever the user asks how they are doing, why productivity/energy dropped, or how to improve their situation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        days: { type: Type.INTEGER, description: 'Lookback window in days (7 to 90, default 30).' },
      },
    },
  },
  {
    name: 'get_range_summary',
    description:
      'Returns exact aggregated metrics (avg sleep, avg bedtime/wake time, avg & total work hours, avg energy/focus/satisfaction, goal completion %, prayer completion %, week goals done) for a date range or last N days.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD' },
        days: { type: Type.INTEGER, description: 'Number of days if fromDate omitted (default 14)' },
      },
    },
  },
  {
    name: 'get_habit_streaks',
    description:
      'Returns exact clean streaks, best streaks, missed streaks, relapse counts, 7d/30d clean rates, and weak days for tracked habits.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goalId: { type: Type.INTEGER, description: 'Optional specific goal ID' },
        includeAllCategories: {
          type: Type.BOOLEAN,
          description: 'Set true to include non-Habits goals as well (default false)',
        },
      },
    },
  },
  {
    name: 'get_prayer_consistency',
    description:
      'Returns completion % and recent missed dates for each of the 5 daily prayers (Fajr, Dhuhr, Asr, Maghrib, Isha).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        days: { type: Type.INTEGER, description: 'Lookback window in days (default 30)' },
      },
    },
  },
  {
    name: 'get_sleep_work_trends',
    description:
      'Returns day-by-day sleep duration, bedtime, wake-up time, work hours, energy, focus, satisfaction, and goal completion %.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        days: { type: Type.INTEGER, description: 'Lookback window in days (default 14)' },
      },
    },
  },
  {
    name: 'get_day_breakdown',
    description:
      'Returns full details for a single date (YYYY-MM-DD, defaults to today): every DayGoal, completion count, DailyInsight check-in scores/notes, and WeekGoals.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'Date in YYYY-MM-DD format (defaults to today)' },
      },
    },
  },
  {
    name: 'search_personal_memory',
    description:
      'Hybrid RAG search (vector similarity + keyword search) across DailyInsight evaluations/lessons, personal Reminders, Week_Goals, WeeklySummaries, and past AI conversations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Semantic search query describing the topic, feeling, lesson, or past discussion' },
        sourceTypes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional filter: daily_insight, reminder, weekly_summary, week_goal, conversation_memory',
        },
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD' },
        limit: { type: Type.INTEGER, description: 'Max results to return (default 6, max 12)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_past_conversations',
    description:
      'Lists previous AI Coach conversations with their titles, dates, and summaries so you can recall prior chats.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.INTEGER, description: 'Number of recent conversations to return (default 8)' },
      },
    },
  },
  {
    name: 'propose_create_reminder',
    description:
      'Proposes creating a new personal Reminder in Track Life (e.g. turning a lesson or coaching takeaway into an active reminder). Does NOT write immediately; asks the user to confirm.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short reminder title' },
        content: { type: Type.STRING, description: 'Full reminder content/principle' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'propose_log_daily_insight',
    description:
      'Proposes updating today\'s DailyInsight check-in (sleep_time, wake_up_time, energy, focus, satisfaction, work_hours, evaluation, lesson). Requires user confirmation before saving.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sleep_time: { type: Type.STRING, description: '24h HH:MM bedtime' },
        wake_up_time: { type: Type.STRING, description: '24h HH:MM wake-up time' },
        energy: { type: Type.INTEGER, description: '1-10 energy score' },
        focus: { type: Type.INTEGER, description: '1-10 focus score' },
        satisfaction: { type: Type.INTEGER, description: '1-10 satisfaction score' },
        work_hours: { type: Type.NUMBER, description: 'Hours worked (0-24)' },
        evaluation: { type: Type.STRING, description: 'Day evaluation note' },
        lesson: { type: Type.STRING, description: 'Lesson learned' },
      },
    },
  },
];

async function executeTool(name, args = {}, { conversationId, citations, proposedActions }) {
  switch (name) {
    case 'get_improvement_diagnostics':
      return analytics.getImprovementDiagnostics({ days: args.days });

    case 'get_range_summary':
      return analytics.getRangeSummary({
        fromDate: args.fromDate,
        toDate: args.toDate,
        days: args.days,
      });

    case 'get_habit_streaks':
      return analytics.getHabitStreaks({
        goalId: args.goalId,
        includeAllCategories: args.includeAllCategories,
      });

    case 'get_prayer_consistency':
      return analytics.getPrayerConsistency({ days: args.days });

    case 'get_sleep_work_trends':
      return analytics.getSleepWorkTrends({ days: args.days });

    case 'get_day_breakdown':
      return analytics.getDayBreakdown({ date: args.date });

    case 'search_personal_memory': {
      const res = await rag.searchPersonalMemory({
        query: args.query,
        sourceTypes: args.sourceTypes,
        fromDate: args.fromDate,
        toDate: args.toDate,
        limit: args.limit,
      });
      for (const item of res.results) {
        citations.push({
          source_type: item.source_type,
          source_id: item.source_id,
          date: item.metadata?.date || null,
          title: item.metadata?.title || null,
          preview: item.content.slice(0, 140),
          score: Number(item.rrf_score?.toFixed(4) ?? 0),
        });
      }
      return res;
    }

    case 'list_past_conversations': {
      const limit = Math.min(Math.max(1, Number(args.limit) || 8), 20);
      const convs = await prisma.aiConversation.findMany({
        where: { id: { not: Number(conversationId) }, is_archived: false },
        orderBy: { last_message_at: 'desc' },
        take: limit,
        select: {
          id: true,
          title: true,
          rolling_summary: true,
          last_message_at: true,
          _count: { select: { messages: true } },
        },
      });
      return { conversations: convs };
    }

    case 'propose_create_reminder': {
      const action = {
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'create_reminder',
        label: `Create Reminder: "${args.title}"`,
        payload: { title: args.title, content: args.content, is_active: true },
        status: 'pending',
      };
      proposedActions.push(action);
      return { status: 'proposed_to_user', action };
    }

    case 'propose_log_daily_insight': {
      const action = {
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'log_daily_insight',
        label: 'Update Today\'s Daily Check-In',
        payload: args,
        status: 'pending',
      };
      proposedActions.push(action);
      return { status: 'proposed_to_user', action };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

function buildSystemPrompt({ todayStr, facts, conversation, recentConversations }) {
  const factsBlock =
    facts.length > 0
      ? facts.map((f) => `- [${f.category}] ${f.fact}`).join('\n')
      : '- (No long-term facts stored yet)';

  const summaryBlock = conversation?.rolling_summary
    ? `\n### Summary of Earlier Turns in This Conversation\n${conversation.rolling_summary}\n`
    : '';

  const pastChatsBlock =
    recentConversations.length > 0
      ? recentConversations
          .map(
            (c) =>
              `- #${c.id} "${c.title}" (${new Date(c.last_message_at).toISOString().slice(0, 10)})${
                c.rolling_summary ? `: ${c.rolling_summary.slice(0, 140)}` : ''
              }`
          )
          .join('\n')
      : '- (None yet)';

  return `You are Track Life's AI Engineer & Personal Performance Coach.
Today's UTC date is ${todayStr}.

### Your Core Mission
1. Ground every number, streak, sleep/work average, and reflection in **real tool outputs** from the user's Track Life database. NEVER invent or guess statistics. If a date or metric has no logged data, state that clearly.
2. When the user asks how they are doing, what is wrong, or how to improve their situation:
   - Call \`get_improvement_diagnostics\` AND \`search_personal_memory\` (for their own past evaluations, lessons, and reminders).
   - Explain: (a) what the numbers prove, (b) root-cause correlations (e.g. late sleep hurting next-day completion or Fajr), (c) relevant past lessons/reminders they wrote, and (d) 2–3 concrete, realistic changes for the next 7 days.
3. When the user refers to past conversations (*"what did we discuss before"*, *"remember last time"*), use \`list_past_conversations\` and/or \`search_personal_memory\` with \`sourceTypes: ["conversation_memory"]\`.
4. Match the user's language (English or Arabic) naturally. Keep formatting crisp with markdown bullets, bold metrics, and dates.
5. Never promise you saved a reminder or check-in without calling a \`propose_*\` tool and telling the user to click Confirm.

### Remembered Long-Term User Profile (Tier 3 Memory)
${factsBlock}
${summaryBlock}
### Recent Past Conversations (Use tools for full details)
${pastChatsBlock}`;
}

/** Runs a full agentic streaming turn and persists messages + trace + async memory updates. */
async function streamChatTurn({ conversationId, userMessage, onEvent }) {
  const startedAt = Date.now();
  const convId = Number(conversationId);

  // 1. Load 3-tier memory context BEFORE saving the new user message so it isn't duplicated
  const ctx = await memory.buildConversationContext(convId);
  if (!ctx.conversation) {
    throw new Error(`Conversation ${convId} not found`);
  }

  // 2. Persist user message
  const savedUserMsg = await prisma.aiMessage.create({
    data: {
      conversation_id: convId,
      role: 'user',
      content: userMessage,
    },
  });

  await prisma.aiConversation.update({
    where: { id: convId },
    data: { last_message_at: new Date() },
  });

  const systemInstruction = buildSystemPrompt({
    todayStr: analytics.todayUtcStr(),
    facts: ctx.facts,
    conversation: ctx.conversation,
    recentConversations: ctx.recentConversations,
  });

  const contents = [
    ...ctx.recentMessages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: userMessage }] },
  ];

  const toolsUsed = [];
  const citations = [];
  const proposedActions = [];
  let finalText = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let status = 'ok';
  let errorMessage = null;

  try {
    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      const stream = await generateContentStream({
        model: CHAT_MODEL,
        systemInstruction,
        contents,
        functionDeclarations: TOOL_DECLARATIONS,
        temperature: 0.35,
        maxOutputTokens: 2048,
      });

      const collectedParts = [];
      const collectedFunctionCalls = [];
      let turnText = '';

      for await (const chunk of stream) {
        if (chunk.usageMetadata) {
          promptTokens += chunk.usageMetadata.promptTokenCount || 0;
          completionTokens += chunk.usageMetadata.candidatesTokenCount || 0;
        }

        const chunkParts = chunk?.candidates?.[0]?.content?.parts || [];
        for (const part of chunkParts) {
          if (part.functionCall) {
            collectedFunctionCalls.push(part.functionCall);
            collectedParts.push(part);
          } else if (typeof part.text === 'string' && part.text.length > 0 && !part.thought) {
            turnText += part.text;
            collectedParts.push(part);
            onEvent({ type: 'token', text: part.text });
          } else if (part.thought) {
            // Preserve thought parts if present for tool-call continuation
            collectedParts.push(part);
          }
        }
      }

      if (collectedFunctionCalls.length === 0) {
        finalText = turnText;
        break;
      }

      // Execute all requested tools in parallel
      const toolResults = await Promise.all(
        collectedFunctionCalls.map(async (fc) => {
          onEvent({ type: 'tool_start', name: fc.name, args: fc.args || {} });
          let output;
          try {
            output = await executeTool(fc.name, fc.args || {}, {
              conversationId: convId,
              citations,
              proposedActions,
            });
          } catch (toolErr) {
            output = { error: toolErr.message };
          }
          toolsUsed.push({ name: fc.name, args: fc.args || {} });
          onEvent({ type: 'tool_result', name: fc.name, ok: !output?.error });
          return {
            name: fc.name,
            id: fc.id,
            output,
          };
        })
      );

      // Append model tool-call turn + function responses for the next iteration
      contents.push({ role: 'model', parts: collectedParts });
      contents.push({
        role: 'user',
        parts: toolResults.map((r) => ({
          functionResponse: {
            name: r.name,
            id: r.id,
            response: { result: r.output },
          },
        })),
      });

      // Fallback synthesis if max steps reached
      if (step === MAX_TOOL_STEPS - 1) {
        const fallbackRes = await generateContent({
          model: CHAT_MODEL,
          systemInstruction,
          contents,
          temperature: 0.35,
          maxOutputTokens: 2048,
        });
        finalText = extractText(fallbackRes);
        if (finalText) onEvent({ type: 'token', text: finalText });
      }
    }

    if (!finalText) {
      finalText = 'I checked your data, but could not generate a response. Please try asking again.';
      onEvent({ type: 'token', text: finalText });
    }

    // Deduplicate citations
    const uniqueCitations = [];
    const seenCite = new Set();
    for (const c of citations) {
      const k = `${c.source_type}:${c.source_id}`;
      if (!seenCite.has(k)) {
        seenCite.add(k);
        uniqueCitations.push(c);
      }
    }

    if (uniqueCitations.length > 0) {
      onEvent({ type: 'citations', citations: uniqueCitations });
    }
    if (proposedActions.length > 0) {
      onEvent({ type: 'proposed_actions', actions: proposedActions });
    }

    const savedAssistantMsg = await prisma.aiMessage.create({
      data: {
        conversation_id: convId,
        role: 'assistant',
        content: finalText,
        tool_calls_json: toolsUsed.length > 0 ? toolsUsed : null,
        citations_json: uniqueCitations.length > 0 ? uniqueCitations : null,
        proposed_actions_json: proposedActions.length > 0 ? proposedActions : null,
      },
    });

    await prisma.aiConversation.update({
      where: { id: convId },
      data: { last_message_at: new Date() },
    });

    // Trigger Tier 1/2/3 async memory jobs
    memory.runPostTurnMemoryJobs(convId, userMessage, finalText);

    onEvent({
      type: 'done',
      userMessageId: savedUserMsg.id,
      assistantMessageId: savedAssistantMsg.id,
      toolsUsed,
      citations: uniqueCitations,
      proposedActions,
    });
  } catch (err) {
    status = 'error';
    errorMessage = err.message;
    throw err;
  } finally {
    await prisma.aiTrace
      .create({
        data: {
          conversation_id: convId,
          model: CHAT_MODEL,
          prompt_tokens: promptTokens || null,
          completion_tokens: completionTokens || null,
          latency_ms: Date.now() - startedAt,
          tools_used: toolsUsed.length > 0 ? toolsUsed : null,
          status,
          error_message: errorMessage,
        },
      })
      .catch(() => {});
  }
}

/** Generates (or refreshes) an AI Weekly Review stored in WeeklySummary + AiDocument. */
async function generateWeeklyReview({ year, week }) {
  const weekRecord = await prisma.week.findUnique({
    where: { year_week_number: { year: Number(year), week_number: Number(week) } },
    include: {
      week_goals: { orderBy: { order: 'asc' } },
      daily_insights: { orderBy: { day_of_week: 'asc' } },
    },
  });
  if (!weekRecord) {
    throw new Error(`Week ${year}-W${week} not found`);
  }

  const fromDate = new Date(weekRecord.start_date).toISOString().slice(0, 10);
  const toDate = new Date(weekRecord.end_date).toISOString().slice(0, 10);

  const [summaryStats, prayerStats, habitStats] = await Promise.all([
    analytics.getRangeSummary({ fromDate, toDate }),
    analytics.getPrayerConsistency({ days: 7 }),
    analytics.getHabitStreaks({}),
  ]);

  const reflections = weekRecord.daily_insights
    .filter((i) => i.evaluation || i.lesson)
    .map((i) => ({
      date: new Date(i.insight_date).toISOString().slice(0, 10),
      energy: i.energy,
      focus: i.focus,
      satisfaction: i.satisfaction,
      evaluation: i.evaluation,
      lesson: i.lesson,
    }));

  const prompt = `Write a sharp, grounded Weekly Performance Review for Track Life Week ${weekRecord.week_number}, ${weekRecord.year} (${fromDate} to ${toDate}).
Use ONLY the verified JSON data below. Highlight:
1. Key Wins & Momentum
2. Sleep, Work, Energy & Prayer Patterns
3. Main Bottleneck & Root Cause
4. 3 Concrete Adjustments for Next Week

Data:
${JSON.stringify({ summaryStats, prayerStats, weekGoals: weekRecord.week_goals, reflections, topHabits: habitStats.habits.slice(0, 6) }, null, 2)}`;

  const res = await generateContent({
    model: CHAT_MODEL,
    systemInstruction: 'You are an honest, analytical personal performance coach. Cite exact numbers from the provided JSON.',
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    temperature: 0.35,
    maxOutputTokens: 1200,
  });

  const summaryText = extractText(res).trim();
  const saved = await prisma.weeklySummary.upsert({
    where: { week_id: weekRecord.id },
    create: {
      week_id: weekRecord.id,
      stats_json: summaryStats,
      summary_text: summaryText,
    },
    update: {
      stats_json: summaryStats,
      summary_text: summaryText,
    },
  });

  const doc = rag.formatWeeklySummaryDoc(saved, weekRecord);
  await rag.upsertAiDocument({
    sourceType: 'weekly_summary',
    sourceId: saved.id,
    content: doc.content,
    metadata: doc.metadata,
  });

  return saved;
}

/** Returns deterministic today briefing + top coaching signals (fast, zero-hallucination). */
async function getDailyBriefing() {
  const [today, diagnostics, reminders] = await Promise.all([
    analytics.getDayBreakdown({}),
    analytics.getImprovementDiagnostics({ days: 14 }),
    prisma.reminders.findMany({
      where: { is_active: true },
      orderBy: { updated_at: 'desc' },
      take: 3,
      select: { id: true, title: true, content: true },
    }),
  ]);

  return {
    date: today.date,
    today,
    streaks_at_risk_today: diagnostics.streaks_at_risk_today,
    momentum_7d: diagnostics.momentum.last_7_days,
    sleep_impact: diagnostics.sleep_impact_correlation,
    weakest_prayer: diagnostics.weakest_prayer,
    open_week_goals: diagnostics.open_week_goals,
    reminders,
  };
}

module.exports = {
  streamChatTurn,
  generateWeeklyReview,
  getDailyBriefing,
};
