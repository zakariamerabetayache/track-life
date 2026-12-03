import { fetchAPI } from '@/lib/api';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api').replace(/\/$/, '');

export const aiCoachApi = {
  listConversations: () => fetchAPI('/ai/conversations'),
  createConversation: (title) =>
    fetchAPI('/ai/conversations', {
      method: 'POST',
      body: JSON.stringify(title ? { title } : {}),
    }),
  getConversation: (id) => fetchAPI(`/ai/conversations/${id}`),
  deleteConversation: (id) => fetchAPI(`/ai/conversations/${id}`, { method: 'DELETE' }),

  confirmAction: (data) =>
    fetchAPI('/ai/actions/confirm', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getMemory: () => fetchAPI('/ai/memory'),
  addMemoryFact: (data) =>
    fetchAPI('/ai/memory', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteMemoryFact: (id) => fetchAPI(`/ai/memory/${id}`, { method: 'DELETE' }),

  getDiagnostics: (days = 30) => fetchAPI(`/ai/diagnostics?days=${days}`),
  getDailyBriefing: () => fetchAPI('/ai/briefing/today'),
  listWeeklyReviews: () => fetchAPI('/ai/weekly-reviews'),
  generateWeeklyReview: (year, week) =>
    fetchAPI(`/ai/weekly-review/${year}/${week}`, { method: 'POST' }),

  /** Streams SSE events from POST /api/ai/chat */
  async streamChat({ conversationId, message, onEvent, signal }) {
    const res = await fetch(`${API_BASE}/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(conversationId ? { conversation_id: conversationId } : {}),
        message,
      }),
      signal,
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.message || `Chat request failed (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const chunk of parts) {
        const line = chunk
          .split('\n')
          .find((l) => l.startsWith('data: '));
        if (!line) continue;
        try {
          const parsed = JSON.parse(line.slice(6));
          onEvent?.(parsed);
        } catch {
          // ignore malformed partial frames
        }
      }
    }
  },
};
