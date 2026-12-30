const express = require("express");
const controller = require("../controllers/rideController");

const router = express.Router();
router.patch("/rider/online", controller.setOnline);
router.patch("/rider/offline", controller.setOffline);
router.patch("/rider/location", controller.updateRiderLocation);
router.get("/rider/status", controller.getRiderStatus);
router.get("/rider/requests", controller.getRiderRequests);
router.get("/history/passenger", controller.getPassengerHistory);
router.get("/history/rider", controller.getRiderHistory);
router.post("/request", controller.requestRide);
router.patch("/:rideId/accept", controller.acceptRide);
router.patch("/:rideId/reject", controller.rejectRide);
router.patch("/:rideId/arriving", controller.markArriving);
router.patch("/:rideId/arrived", controller.markArrived);
router.patch("/:rideId/start", controller.startRide);
router.patch("/:rideId/end", controller.endRide);
router.patch("/:rideId/cancel", controller.cancelRide);
router.get("/:rideId", controller.getRide);
router.get("/:rideId/location", controller.getOtherLocation);
router.get("/:rideId/payment", controller.getPayment);
router.patch("/:rideId/payment", controller.confirmCashPayment);
router.post("/:rideId/rating", controller.addRating);
router.get("/:rideId/ratings", controller.getRatings);

module.exports = router;
