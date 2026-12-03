require('dotenv').config();
const prisma = require('../src/db/prisma');
const analytics = require('../src/services/analytics.service');
const rag = require('../src/services/ai/rag.service');
const agent = require('../src/services/ai/agent.service');
const memory = require('../src/services/ai/memory.service');

async function runTurn(conversationId, message) {
  let text = '';
  const tools = [];
  const citations = [];
  await agent.streamChatTurn({
    conversationId,
    userMessage: message,
    onEvent: (ev) => {
      if (ev.type === 'token') text += ev.text;
      if (ev.type === 'tool_start') tools.push(ev.name);
      if (ev.type === 'citations') citations.push(...(ev.citations || []));
    },
  });
  return { text, tools, citations };
}

async function main() {
  console.log('1) Testing deterministic analytics & diagnostics...');
  const diag = await analytics.getImprovementDiagnostics({ days: 30 });
  console.log('   Diagnostics window:', diag.window, '| 7d goals_pct:', diag.momentum.last_7_days.goals_pct);

  console.log('2) Testing Hybrid RAG search...');
  const ragRes = await rag.searchPersonalMemory({ query: 'sleep energy focus lesson', limit: 3 });
  console.log('   RAG candidates:', ragRes.total_candidates, '| returned:', ragRes.results.length);

  console.log('3) Creating Eval Conversation #1 (Data Coaching)...');
  const conv1 = await prisma.aiConversation.create({ data: { title: 'Eval Coaching Test' } });
  const t1 = await runTurn(
    conv1.id,
    'Analyze my current Track Life data and give me the top 2 concrete ways to improve my situation.'
  );
  console.log('   Turn 1 tools:', t1.tools);
  console.log('   Turn 1 response preview:', t1.text.slice(0, 180).replace(/\s+/g, ' '));
  if (!t1.tools.includes('get_improvement_diagnostics')) {
    throw new Error('Expected get_improvement_diagnostics tool to be called on coaching question');
  }

  // Wait briefly for post-turn memory indexing, and force synchronous index for deterministic test
  await memory.indexConversationMemory(conv1.id);

  console.log('4) Creating Eval Conversation #2 (Cross-Conversation Memory + Guardrail)...');
  const conv2 = await prisma.aiConversation.create({ data: { title: 'Eval Cross-Chat Memory' } });
  const t2 = await runTurn(
    conv2.id,
    'What did we discuss in our previous conversation about improving my situation? Also tell me my stats for 2099-01-01.'
  );
  console.log('   Turn 2 tools:', t2.tools);
  console.log('   Turn 2 citations:', t2.citations.map((c) => `${c.source_type}:${c.source_id}`));
  console.log('   Turn 2 response preview:', t2.text.slice(0, 220).replace(/\s+/g, ' '));

  // Cleanup test conversations & traces so user starts clean
  await prisma.aiConversation.deleteMany({ where: { id: { in: [conv1.id, conv2.id] } } });
  await rag.deleteAiDocument('conversation_memory', conv1.id).catch(() => {});
  await rag.deleteAiDocument('conversation_memory', conv2.id).catch(() => {});

  console.log('ALL EVAL CHECKS PASSED.');
}

main()
  .catch((err) => {
    console.error('Eval failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
