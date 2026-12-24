const express =require("express");
const getMyPumpsController = require("../../controllers/PumpAdmin/getMyPumpsController");
const requireRole = require("../../middlewares/requireRole");
const router = express.Router()

 router.get("/my_pumps",requireRole("PumpOwner"),getMyPumpsController)

module.exports = router
