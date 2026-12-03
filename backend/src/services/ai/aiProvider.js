const { GoogleGenAI, Type } = require('@google/genai');

const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-2.5-flash';
const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001';
const EMBED_DIMENSIONS = 768;

let clientInstance = null;

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in backend/.env');
  }
  if (!clientInstance) {
    clientInstance = new GoogleGenAI({ apiKey });
  }
  return clientInstance;
}

function isRetryableError(err) {
  const status = err?.status || err?.code;
  const msg = String(err?.message || '').toLowerCase();
  return status === 429 || status === 503 || msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('unavailable');
}

async function withRetry(fn, retries = 3, baseDelayMs = 800) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !isRetryableError(err)) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

/**
 * Generates a 768-dimensional embedding vector via Gemini Embedding API.
 * taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' | 'SEMANTIC_SIMILARITY'
 */
async function embedText(text, taskType = 'RETRIEVAL_DOCUMENT') {
  const cleaned = String(text || '').trim();
  if (!cleaned) return null;

  const ai = getClient();
  const res = await withRetry(() =>
    ai.models.embedContent({
      model: EMBED_MODEL,
      contents: cleaned,
      config: {
        taskType,
        outputDimensionality: EMBED_DIMENSIONS,
      },
    })
  );

  const values = res?.embeddings?.[0]?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('Failed to generate embedding values from Gemini');
  }
  return values;
}

/**
 * Calls Gemini generateContent with optional tool declarations and structured JSON output.
 */
async function generateContent({
  model = CHAT_MODEL,
  systemInstruction,
  contents,
  functionDeclarations,
  temperature = 0.4,
  maxOutputTokens = 2048,
  responseMimeType,
}) {
  const ai = getClient();
  const config = {
    temperature,
    maxOutputTokens,
  };

  if (systemInstruction) config.systemInstruction = systemInstruction;
  if (functionDeclarations && functionDeclarations.length > 0) {
    config.tools = [{ functionDeclarations }];
  }
  if (responseMimeType) {
    config.responseMimeType = responseMimeType;
  }

  return withRetry(() =>
    ai.models.generateContent({
      model,
      contents,
      config,
    })
  );
}

/**
 * Streams Gemini response chunks for final synthesis.
 */
async function generateContentStream({
  model = CHAT_MODEL,
  systemInstruction,
  contents,
  functionDeclarations,
  temperature = 0.4,
  maxOutputTokens = 2048,
}) {
  const ai = getClient();
  const config = {
    temperature,
    maxOutputTokens,
  };
  if (systemInstruction) config.systemInstruction = systemInstruction;
  if (functionDeclarations && functionDeclarations.length > 0) {
    config.tools = [{ functionDeclarations }];
  }

  return withRetry(() =>
    ai.models.generateContentStream({
      model,
      contents,
      config,
    })
  );
}

function extractFunctionCalls(response) {
  if (Array.isArray(response?.functionCalls) && response.functionCalls.length > 0) {
    return response.functionCalls;
  }
  const parts = response?.candidates?.[0]?.content?.parts || [];
  return parts.filter((p) => p.functionCall).map((p) => p.functionCall);
}

function extractText(response) {
  if (typeof response?.text === 'string' && response.text.length > 0) {
    return response.text;
  }
  const parts = response?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
}

module.exports = {
  Type,
  CHAT_MODEL,
  EMBED_MODEL,
  EMBED_DIMENSIONS,
  embedText,
  generateContent,
  generateContentStream,
  extractFunctionCalls,
  extractText,
};
