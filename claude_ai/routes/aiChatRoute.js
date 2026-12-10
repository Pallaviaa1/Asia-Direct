const router = require('express').Router();
const aiChat = require('../controllers/aiChatController');

router.get('/claude-ai/status', aiChat.getStatus);
router.get('/claude-ai/context', aiChat.getContext);
router.get('/claude-ai/history', aiChat.getHistory);
router.post('/claude-ai/new-session', aiChat.newSession);
router.post('/claude-ai/message', aiChat.sendMessage);
router.post('/claude-ai/pricing-compare', aiChat.pricingCompare);

module.exports = router;
