const express = require("express");
const adminPass = require("../middlewares/adminpass");
const uploadSignature = require("../middlewares/vehicleCaseSignatureUpload");
const controller = require("../controllers/vehicleCaseController");

const router = express.Router();
const adminCases = express.Router();
adminCases.use(adminPass);
adminCases.get("/search", controller.searchVehicle);
adminCases.post("/", uploadSignature, controller.createCase);
adminCases.get("/", controller.listCases);
adminCases.get("/:caseId", controller.getCase);

router.use("/admin/vehicle-cases", adminCases);
router.get("/vehicle-cases/me", (req, res, next) => {
  if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Rider account required." });
  return controller.listMyCases(req, res, next);
});
router.get("/vehicle-cases/:caseId/signature", controller.getSignature);

module.exports = router;
