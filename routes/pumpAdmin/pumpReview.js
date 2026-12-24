const express = require("express");
const upsertPumpReviewController = require("../../controllers/PumpAdmin/upsertPumpReviewController");
const deletePumpReviewController = require("../../controllers/PumpAdmin/deletePumpReviewController");
const requireRole = require("../../middlewares/requireRole");

const router = express.Router();
router.post("/:pumpId/review", requireRole("Rider"), upsertPumpReviewController);
router.patch("/:pumpId/review", requireRole("Rider"), upsertPumpReviewController);
router.delete("/:pumpId/review", requireRole("Rider"), deletePumpReviewController);

module.exports = router;
