const express =require("express");
const authRoute = require("./authRouts/index");
const tecnicianRoutes = require("./tecnicianRoutes/index")
const serviceRoute = require("./serviceRoutes/index")
const requestRoute = require("./requestRoutes/index")
const pumpAdmin = require("./pumpAdmin/index")
const adminRoute = require("./adminRoutes/index")
const protect = require("../middlewares/protect");
const publicRoutes = require("./publicRoutes");
const driverInformationRoutes = require("./driverInformationRoutes");
const vehicleCaseRoutes = require("./vehicleCaseRoutes");
const notificationRoutes = require("./notificationRoutes");
const rideRoutes = require("./rideRoutes");
const router = express.Router()
const base_url = process.env.BASE_URL
if (!base_url || !base_url.startsWith("/")) {
  throw new Error("BASE_URL must be configured as an absolute API path, for example /api/v1.");
}
const normalizedBaseUrl = base_url.replace(/\/+$/, "");
const ridesBaseUrl = `${normalizedBaseUrl}/rides`;

router.use(base_url,authRoute)
router.use(base_url,publicRoutes.router)
//technician Route
router.use(base_url,protect,tecnicianRoutes)
router.use(base_url,protect,serviceRoute)

//User Route
router.use(base_url,protect,requestRoute)
router.use(base_url, protect, driverInformationRoutes)
router.use(base_url, protect, vehicleCaseRoutes)
router.use(base_url, protect, notificationRoutes)
router.use(ridesBaseUrl, protect, rideRoutes)

const mountedRideRoutes = rideRoutes.stack
  .filter((layer) => layer.route)
  .flatMap((layer) => Object.keys(layer.route.methods).map((method) => `${method.toUpperCase()} ${ridesBaseUrl}${layer.route.path}`));
console.info(`[routes] Ride Sharing mounted: ${mountedRideRoutes.join(", ")}`);

//Pump Admin Route
router.use(base_url,protect,pumpAdmin)


//Pothseba Admin route
router.use(base_url,protect,adminRoute)

module.exports = router
