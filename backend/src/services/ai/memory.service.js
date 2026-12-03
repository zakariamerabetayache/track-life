const prisma = require('../../db/prisma');
const { generateContent, extractText, Type } = require('./aiProvider');
const { upsertAiDocument } = require('./rag.service');

const MAX_RECENT_MESSAGES = 12;
const SUMMARIZE_THRESHOLD = 16;

/** Loads 3-tier memory context for a conversation. */
async function buildConversationContext(conversationId) {
  const [conversation, facts, recentMessages, recentConversations] = await Promise.all([
    prisma.aiConversation.findUnique({
      where: { id: Number(conversationId) },
    }),
    prisma.aiMemoryFact.findMany({
      where: { is_active: true },
      orderBy: [{ confidence: 'desc' }, { updated_at: 'desc' }],
      take: 25,
    }),
    prisma.aiMessage.findMany({
      where: { conversation_id: Number(conversationId) },
      orderBy: { created_at: 'desc' },
      take: MAX_RECENT_MESSAGES,
    }),
    prisma.aiConversation.findMany({
      where: { id: { not: Number(conversationId) }, is_archived: false },
      orderBy: { last_message_at: 'desc' },
      take: 6,
      select: { id: true, title: true, rolling_summary: true, last_message_at: true },
    }),
  ]);

  return {
    conversation,
    facts,
    recentMessages: recentMessages.reverse(),
    recentConversations,
  };
}

/** Summarizes older messages inside a long thread into AiConversation.rolling_summary. */
async function maybeUpdateRollingSummary(conversationId) {
  const convId = Number(conversationId);
  const conv = await prisma.aiConversation.findUnique({ where: { id: convId } });
  if (!conv) return;

  const whereUnsummarized = { conversation_id: convId };
  if (conv.summary_up_to_message_id) {
    whereUnsummarized.id = { gt: conv.summary_up_to_message_id };
  }

  const unsummarized = await prisma.aiMessage.findMany({
    where: whereUnsummarized,
    orderBy: { id: 'asc' },
  });

  if (unsummarized.length < SUMMARIZE_THRESHOLD) return;

  // Keep the newest 8 messages verbatim, summarize the rest
  const toCompress = unsummarized.slice(0, unsummarized.length - 8);
  if (toCompress.length === 0) return;

  const transcript = toCompress
    .map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.content}`)
    .join('\n');

  const prompt = [
    conv.rolling_summary ? `Existing summary:\n${conv.rolling_summary}\n` : '',
    `New conversation turns to merge into the summary:\n${transcript}\n`,
    'Produce a concise, factual summary (max 200 words) preserving specific numbers, goals, problems discussed, decisions made, and advice given.',
  ].join('\n');

  const res = await generateContent({
    systemInstruction: 'You compress conversation transcripts into accurate, dense memory summaries.',
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    temperature: 0.2,
    maxOutputTokens: 400,
  });

  const newSummary = extractText(res).trim();
  if (!newSummary) return;

  const lastCompressedId = toCompress[toCompress.length - 1].id;
  await prisma.aiConversation.update({
    where: { id: convId },
    data: {
      rolling_summary: newSummary,
      summary_up_to_message_id: lastCompressedId,
    },
  });
}

/** Indexes this conversation in AiDocument so future chats can search past chats via Hybrid RAG. */
async function indexConversationMemory(conversationId) {
  const convId = Number(conversationId);
  const conv = await prisma.aiConversation.findUnique({
    where: { id: convId },
    include: {
      messages: {
        orderBy: { created_at: 'desc' },
        take: 10,
      },
    },
  });
  if (!conv || conv.messages.length < 2) return;

  const chronological = [...conv.messages].reverse();
  const snippetLines = chronological.map(
    (m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.slice(0, 400)}`
  );

  const content = [
    `[Past Conversation #${conv.id} | Title: ${conv.title} | Date: ${new Date(conv.last_message_at).toISOString().slice(0, 10)}]`,
    conv.rolling_summary ? `Summary: ${conv.rolling_summary}` : null,
    `Recent Excerpt:\n${snippetLines.join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n');

  await upsertAiDocument({
    sourceType: 'conversation_memory',
    sourceId: conv.id,
    content,
    metadata: {
      conversation_id: conv.id,
      title: conv.title,
      date: new Date(conv.last_message_at).toISOString().slice(0, 10),
    },
  });
}

/** Extracts durable long-term facts/preferences/goals from the latest exchange. */
async function extractAndSaveMemoryFacts(conversationId, userMessage, assistantMessage) {
  if (!userMessage || userMessage.trim().length < 10) return;

  const existingFacts = await prisma.aiMemoryFact.findMany({
    where: { is_active: true },
    select: { id: true, category: true, fact: true },
    take: 30,
  });

  const existingList = existingFacts.map((f) => `- [${f.category}] ${f.fact}`).join('\n');

  const prompt = `Analyze the user's message and assistant reply below.
Extract ONLY durable, long-term personal facts worth remembering across future conversations (examples: target sleep schedule, key life/career goals, recurring obstacles, preferred coaching style/language, personal commitments).
Do NOT extract temporary single-day numbers (like "slept 6 hours today") unless it is a stated recurring target or persistent pattern.
Do NOT duplicate facts already listed below.

Already remembered facts:
${existingList || '(none yet)'}

Latest exchange:
User: ${userMessage}
Coach: ${assistantMessage.slice(0, 1200)}

Return JSON: { "facts": [ { "category": "goal|pattern|preference|constraint", "fact": "...", "confidence": 0.85 } ] }
If there are no new durable facts, return { "facts": [] }.`;

  const res = await generateContent({
    systemInstruction: 'You extract concise, durable user profile facts as strict JSON.',
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    temperature: 0.1,
    maxOutputTokens: 400,
    responseMimeType: 'application/json',
  });

  const raw = extractText(res).trim();
  if (!raw) return;

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }

  const newFacts = Array.isArray(parsed?.facts) ? parsed.facts : [];
  const existingLower = new Set(existingFacts.map((f) => f.fact.toLowerCase().trim()));

  for (const item of newFacts.slice(0, 3)) {
    const factText = String(item?.fact || '').trim();
    const category = ['goal', 'pattern', 'preference', 'constraint'].includes(item?.category)
      ? item.category
      : 'pattern';
    if (!factText || factText.length < 8) continue;
    if (existingLower.has(factText.toLowerCase())) continue;

    await prisma.aiMemoryFact.create({
      data: {
        category,
        fact: factText,
        confidence: Math.min(1, Math.max(0.4, Number(item?.confidence) || 0.8)),
        source_conversation_id: Number(conversationId),
      },
    });
    existingLower.add(factText.toLowerCase());
  }
}

/** Auto-titles a new conversation from its first user message. */
async function autoTitleConversation(conversationId, firstMessage) {
  const convId = Number(conversationId);
  const conv = await prisma.aiConversation.findUnique({ where: { id: convId } });
  if (!conv || (conv.title !== 'New Conversation' && conv.title.trim() !== '')) return;

  try {
    const res = await generateContent({
      systemInstruction: 'Generate a short 3-6 word title (no quotes, no markdown) for this user message.',
      contents: [{ role: 'user', parts: [{ text: firstMessage.slice(0, 300) }] }],
      temperature: 0.3,
      maxOutputTokens: 30,
    });
    const title = extractText(res).replace(/["'*#]/g, '').trim().slice(0, 80);
    if (title) {
      await prisma.aiConversation.update({ where: { id: convId }, data: { title } });
    }
  } catch {
    const fallback = firstMessage.trim().slice(0, 50);
    if (fallback) {
      await prisma.aiConversation.update({ where: { id: convId }, data: { title: fallback } });
    }
  }
}

function runPostTurnMemoryJobs(conversationId, userMessage, assistantMessage) {
  setImmediate(async () => {
    try {
      await autoTitleConversation(conversationId, userMessage);
      await maybeUpdateRollingSummary(conversationId);
      await indexConversationMemory(conversationId);
      await extractAndSaveMemoryFacts(conversationId, userMessage, assistantMessage);
    } catch (err) {
      console.warn('[Memory post-turn job]', err.message);
    }
  });
}

module.exports = {
  buildConversationContext,
  maybeUpdateRollingSummary,
  indexConversationMemory,
  extractAndSaveMemoryFacts,
  autoTitleConversation,
  runPostTurnMemoryJobs,
};
