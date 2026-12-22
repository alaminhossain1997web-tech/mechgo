const express = require("express");
const controller = require("../controllers/notificationController");

const router = express.Router();
router.get("/notifications/me", controller.listMine);

module.exports = router;
