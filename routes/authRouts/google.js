const express = require("express");
const googleAuthController = require("../../controllers/authController/googleAuthController");

const router = express.Router();
router.post("/google", googleAuthController);

module.exports = router;
