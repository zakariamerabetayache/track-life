const express = require('express');
const router = express.Router();

const controller = require('../controllers/ai.controller');
const { validate, validateParams } = require('../middleware/validate');
const {
  idParamSchema,
  createConversationSchema,
  chatSchema,
  confirmActionSchema,
  weeklyReviewParamsSchema,
  createMemoryFactSchema,
} = require('../schemas/ai.schema');

router.get('/conversations', controller.listConversations);
router.post('/conversations', validate(createConversationSchema), controller.createConversation);
router.get('/conversations/:id', validateParams(idParamSchema), controller.getConversation);
router.delete('/conversations/:id', validateParams(idParamSchema), controller.deleteConversation);

router.post('/chat', validate(chatSchema), controller.chat);
router.post('/actions/confirm', validate(confirmActionSchema), controller.confirmAction);

router.get('/memory', controller.listMemory);
router.post('/memory', validate(createMemoryFactSchema), controller.addMemoryFact);
router.delete('/memory/:id', validateParams(idParamSchema), controller.deleteMemoryFact);

router.get('/briefing/today', controller.getDailyBriefing);
router.get('/diagnostics', controller.getDiagnostics);
router.get('/weekly-reviews', controller.listWeeklyReviews);
router.post('/weekly-review/:year/:week', validateParams(weeklyReviewParamsSchema), controller.generateWeeklyReview);

module.exports = router;
