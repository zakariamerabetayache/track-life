const express = require('express');
const router = express.Router();

const controller = require('../controllers/prayeTimesApi.controller');

router.get('/', controller.getPrayerTimes);

module.exports = router;
