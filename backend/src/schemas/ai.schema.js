const { z } = require('zod');

const idParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'ID must be a positive integer').transform(Number).pipe(z.number().int().positive()),
});

const createConversationSchema = z.object({
  title: z.string().trim().max(255).optional(),
});

const chatSchema = z.object({
  conversation_id: z.coerce.number().int().positive().optional(),
  message: z.string().trim().min(1, 'Message is required').max(4000, 'Message is too long'),
});

const confirmActionSchema = z.object({
  message_id: z.coerce.number().int().positive().optional(),
  action_id: z.string().min(1),
  type: z.enum(['create_reminder', 'log_daily_insight']),
  payload: z.record(z.string(), z.any()),
  decision: z.enum(['confirm', 'dismiss']).default('confirm'),
});

const weeklyReviewParamsSchema = z.object({
  year: z.string().regex(/^\d{4}$/).transform(Number).pipe(z.number().int().min(2020).max(2100)),
  week: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(1).max(53)),
});

const createMemoryFactSchema = z.object({
  category: z.enum(['goal', 'pattern', 'preference', 'constraint']).default('pattern'),
  fact: z.string().trim().min(4).max(500),
});

module.exports = {
  idParamSchema,
  createConversationSchema,
  chatSchema,
  confirmActionSchema,
  weeklyReviewParamsSchema,
  createMemoryFactSchema,
};
