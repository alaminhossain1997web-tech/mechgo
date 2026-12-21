const express = require("express");
const controller = require("../controllers/driverInformationController");
const upload = require("../middlewares/driverInformationUpload");

const router = express.Router();
router.post("/driver-information", upload, controller.create);
router.get("/driver-information/me", controller.getMe);
router.patch("/driver-information/me", upload, controller.updateMe);
router.delete("/driver-information/me", controller.deleteMe);

module.exports = router;
