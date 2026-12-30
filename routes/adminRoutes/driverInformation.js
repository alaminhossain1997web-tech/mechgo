const express = require("express");
const controller = require("../../controllers/driverInformationController");

const router = express.Router();
router.get("/driver-information", controller.adminList);
router.get("/driver-information/:id", controller.adminGetById);
router.patch("/driver-information/:id/approve", controller.adminApprove);
router.patch("/driver-information/:id/reject", controller.adminReject);

module.exports = router;
