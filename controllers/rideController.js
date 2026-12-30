const mongoose = require("mongoose");
const User = require("../models/authSchema/userSchema");
const DriverInformation = require("../models/driverInformationSchema/driverInformationSchema");
const Ride = require("../models/rideSchema/rideSchema");
const { getIO } = require("../config/socket");
const { getRideFareConfig } = require("../config/rideFare");
const { ACTIVE_RIDE_STATUSES, validCoordinate, toGeoPoint, fromGeoPoint, distanceKm, estimateRide } = require("../helpers/rideUtils");

const searchingRadiusMeters = 2000;
const participant = (ride, userId) => String(ride.passenger) === String(userId) || String(ride.rider) === String(userId);
const publicRide = (ride) => {
  const data = ride.toObject ? ride.toObject() : { ...ride };
  delete data.notifiedRiders;
  delete data.rejectedRiders;
  return data;
};
const publicRideSummary = (ride) => {
  const data = ride.toObject ? ride.toObject() : ride;
  return {
    _id: data._id,
    passenger: data.passenger,
    rider: data.rider,
    status: data.status,
    pickupLocation: data.pickupLocation,
    destinationLocation: data.destinationLocation,
    pickupAddress: data.pickupAddress,
    destinationAddress: data.destinationAddress,
    estimatedDistance: data.estimatedDistance,
    estimatedDuration: data.estimatedDuration,
    estimatedFare: data.estimatedFare,
    finalDistance: data.finalDistance,
    finalDuration: data.finalDuration,
    finalFare: data.finalFare,
    paymentMethod: data.paymentMethod,
    paymentStatus: data.paymentStatus,
    requestedAt: data.requestedAt,
    completedAt: data.completedAt,
    cancelledAt: data.cancelledAt,
  };
};
const emitAccount = (userId, event, payload) => getIO()?.to(`ride:account:${userId}`).emit(event, payload);
const emitRideStatus = (ride) => {
  const payload = { rideId: String(ride._id), status: ride.status, updatedAt: new Date() };
  getIO()?.to(`ride:${ride._id}`).emit("ride:status:changed", payload);
  emitAccount(ride.passenger, "ride:status:changed", payload);
  if (ride.rider) emitAccount(ride.rider, "ride:status:changed", payload);
};
const isApprovedRider = async (userId) => Boolean(await DriverInformation.exists({ userId, verificationStatus: "approved" }));
const riderGuard = async (req, res) => {
  if (req.user?.role !== "Rider") {
    res.status(403).json({ success: false, message: "Rider account required." });
    return false;
  }
  if (!(await isApprovedRider(req.user._id))) {
    res.status(403).json({ success: false, message: "Approved Driver Information is required." });
    return false;
  }
  return true;
};
const validRideId = (id) => mongoose.isValidObjectId(id);
const passengerGuard = (req, res) => {
  if (["User", "Rider"].includes(req.user?.role)) return true;
  res.status(403).json({ success: false, message: "Ride passenger account required." });
  return false;
};
const findNearbyEligibleRiders = async (pickup) => {
  const nearby = await User.find({
    role: "Rider",
    rideOnline: true,
    rideAvailable: true,
    rideLocation: { $near: { $geometry: toGeoPoint(pickup), $maxDistance: searchingRadiusMeters } },
    rideLocationUpdatedAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) },
  }).select("_id");
  if (!nearby.length) return [];
  const ids = nearby.map((user) => user._id);
  const [approved, busy] = await Promise.all([
    DriverInformation.find({ userId: { $in: ids }, verificationStatus: "approved" }).select("userId"),
    Ride.find({ rider: { $in: ids }, status: { $in: ACTIVE_RIDE_STATUSES } }).select("rider"),
  ]);
  const approvedIds = new Set(approved.map((record) => String(record.userId)));
  const busyIds = new Set(busy.map((ride) => String(ride.rider)));
  return nearby.map((user) => user._id).filter((id) => approvedIds.has(String(id)) && !busyIds.has(String(id)));
};

exports.setOnline = async (req, res) => {
  try {
    if (!(await riderGuard(req, res))) return;
    const busyRide = await Ride.exists({ rider: req.user._id, status: { $in: ACTIVE_RIDE_STATUSES } });
    if (busyRide) return res.status(409).json({ success: false, message: "Finish the active ride before going online." });
    const rider = await User.findOneAndUpdate(
      { _id: req.user._id, role: "Rider" },
      { $set: { rideOnline: true, rideAvailable: true } },
      { new: true },
    ).select("rideOnline rideAvailable rideLocation");
    if (!rider) return res.status(404).json({ success: false, message: "Rider account not found." });
    return res.status(200).json({ success: true, data: rider });
  } catch (error) {
    console.error("RIDE RIDER ONLINE ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to update Rider status." });
  }
};

exports.setOffline = async (req, res) => {
  try {
    if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Rider account required." });
    const updated = await User.findOneAndUpdate(
      { _id: req.user._id, role: "Rider" },
      { $set: { rideOnline: false, rideAvailable: false } },
      { new: true },
    ).select("rideOnline rideAvailable rideLocation");
    if (!updated) return res.status(404).json({ success: false, message: "Rider account not found." });
    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    console.error("RIDE RIDER OFFLINE ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to update Rider status." });
  }
};

exports.updateRiderLocation = async (req, res) => {
  try {
    if (!(await riderGuard(req, res))) return;
    const { latitude, longitude } = req.body || {};
    if (!validCoordinate({ latitude, longitude })) return res.status(400).json({ success: false, message: "Invalid latitude or longitude." });
    const rider = await User.findOneAndUpdate(
      { _id: req.user._id, role: "Rider", rideOnline: true },
      { $set: { rideLocation: toGeoPoint({ latitude, longitude }), rideLocationUpdatedAt: new Date() } },
      { new: true },
    ).select("rideOnline rideAvailable rideLocation rideLocationUpdatedAt");
    if (!rider) return res.status(409).json({ success: false, message: "Go online before updating Rider location." });
    return res.status(200).json({ success: true, data: rider });
  } catch (error) {
    console.error("RIDE RIDER LOCATION ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to update Rider location." });
  }
};

exports.getRiderStatus = async (req, res) => {
  try {
    if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Rider account required." });
    const rider = await User.findById(req.user._id).select("rideOnline rideAvailable rideLocation rideLocationUpdatedAt");
    if (!rider) return res.status(404).json({ success: false, message: "Rider account not found." });
    const approved = await isApprovedRider(req.user._id);
    return res.status(200).json({ success: true, data: { ...rider.toObject(), driverInformationApproved: approved } });
  } catch (error) {
    console.error("RIDE RIDER STATUS ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to get Rider status." });
  }
};

exports.requestRide = async (req, res) => {
  try {
    if (!passengerGuard(req, res)) return;
    const { pickupLocation, destinationLocation, pickupAddress, destinationAddress, paymentMethod = "cash" } = req.body || {};
    if (!validCoordinate(pickupLocation) || !validCoordinate(destinationLocation)) {
      return res.status(400).json({ success: false, message: "Pickup and destination latitude/longitude are required and must be valid." });
    }
    if (typeof pickupAddress !== "string" || !pickupAddress.trim() || pickupAddress.trim().length > 500 ||
        typeof destinationAddress !== "string" || !destinationAddress.trim() || destinationAddress.trim().length > 500) {
      return res.status(400).json({ success: false, message: "Valid pickupAddress and destinationAddress are required (max 500 characters)." });
    }
    if (!["cash", "bkash"].includes(paymentMethod)) return res.status(400).json({ success: false, message: "paymentMethod must be cash or bkash." });

    const notifiedRiders = await findNearbyEligibleRiders(pickupLocation);
    if (!notifiedRiders.length) return res.status(409).json({ success: false, message: "No approved, online and available Rider found within 2 km." });

    const estimate = estimateRide(pickupLocation, destinationLocation, getRideFareConfig());
    const ride = await Ride.create({
      passenger: req.user._id,
      pickupLocation: toGeoPoint(pickupLocation),
      destinationLocation: toGeoPoint(destinationLocation),
      pickupAddress: pickupAddress.trim(),
      destinationAddress: destinationAddress.trim(),
      ...estimate,
      paymentMethod,
      paymentStatus: "unpaid",
      notifiedRiders,
      status: "searching",
    });
    const payload = {
      rideId: String(ride._id),
      pickupLocation,
      destinationLocation,
      pickupAddress: ride.pickupAddress,
      destinationAddress: ride.destinationAddress,
      estimatedDistance: ride.estimatedDistance,
      estimatedDuration: ride.estimatedDuration,
      estimatedFare: ride.estimatedFare,
      estimateType: ride.estimateType,
      requestedAt: ride.requestedAt,
    };
    for (const riderId of notifiedRiders) emitAccount(riderId, "ride:request:new", payload);
    return res.status(201).json({ success: true, data: { rideId: String(ride._id), status: ride.status, ...estimate, paymentMethod } });
  } catch (error) {
    console.error("RIDE REQUEST ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to request a ride." });
  }
};

exports.getRiderRequests = async (req, res) => {
  try {
    if (!(await riderGuard(req, res))) return;
    const rider = await User.findOne({ _id: req.user._id, role: "Rider", rideOnline: true, rideAvailable: true }).select("_id");
    if (!rider) return res.status(200).json({ success: true, data: [] });
    const rides = await Ride.find({
      status: "searching",
      notifiedRiders: req.user._id,
      rejectedRiders: { $ne: req.user._id },
    }).sort({ requestedAt: 1 }).limit(50);
    return res.status(200).json({ success: true, data: rides.map(publicRide) });
  } catch (error) {
    console.error("RIDE REQUEST LIST ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve ride requests." });
  }
};

exports.rejectRide = async (req, res) => {
  try {
    if (!(await riderGuard(req, res))) return;
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const ride = await Ride.findOneAndUpdate(
      { _id: req.params.rideId, status: "searching", notifiedRiders: req.user._id, rejectedRiders: { $ne: req.user._id } },
      { $addToSet: { rejectedRiders: req.user._id } },
      { new: true },
    );
    if (!ride) return res.status(409).json({ success: false, message: "Ride is unavailable or was not offered to this Rider." });
    return res.status(200).json({ success: true, message: "Ride request rejected." });
  } catch (error) {
    console.error("RIDE REJECT ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to reject ride request." });
  }
};

exports.acceptRide = async (req, res) => {
  try {
    if (!(await riderGuard(req, res))) return;
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const hasActiveRide = await Ride.exists({ rider: req.user._id, status: { $in: ACTIVE_RIDE_STATUSES } });
    if (hasActiveRide) return res.status(409).json({ success: false, message: "Rider already has an active ride." });
    const reserved = await User.findOneAndUpdate(
      { _id: req.user._id, role: "Rider", rideOnline: true, rideAvailable: true },
      { $set: { rideAvailable: false } },
      { new: true },
    ).select("_id");
    if (!reserved) return res.status(409).json({ success: false, message: "Rider is offline or unavailable." });
    const ride = await Ride.findOneAndUpdate(
      { _id: req.params.rideId, status: "searching", notifiedRiders: req.user._id, rejectedRiders: { $ne: req.user._id } },
      { $set: { rider: req.user._id, status: "accepted", acceptedAt: new Date() } },
      { new: true },
    );
    if (!ride) {
      await User.updateOne({ _id: req.user._id, rideOnline: true }, { $set: { rideAvailable: true } });
      return res.status(409).json({ success: false, message: "Ride is no longer available." });
    }
    emitAccount(ride.passenger, "ride:request:accepted", { rideId: String(ride._id), riderId: String(req.user._id), status: ride.status });
    const unavailable = { rideId: String(ride._id), status: "accepted", riderId: String(req.user._id) };
    for (const riderId of ride.notifiedRiders) {
      if (String(riderId) !== String(req.user._id)) emitAccount(riderId, "ride:request:unavailable", unavailable);
    }
    emitRideStatus(ride);
    return res.status(200).json({ success: true, data: publicRide(ride) });
  } catch (error) {
    console.error("RIDE ACCEPT ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to accept ride." });
  }
};

const assignedRiderTransition = async (req, res, nextStatus, timestampField) => {
  try {
    if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Assigned Rider account required." });
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const allowedCurrent = { arriving: ["accepted"], arrived: ["arriving"], started: ["arrived"] }[nextStatus];
    const ride = await Ride.findOneAndUpdate(
      { _id: req.params.rideId, rider: req.user._id, status: { $in: allowedCurrent } },
      { $set: { status: nextStatus, [timestampField]: new Date() } },
      { new: true },
    );
    if (!ride) return res.status(409).json({ success: false, message: `Ride cannot transition to ${nextStatus}.` });
    emitRideStatus(ride);
    return res.status(200).json({ success: true, data: publicRide(ride) });
  } catch (error) {
    console.error(`RIDE ${nextStatus.toUpperCase()} ERROR:`, error);
    return res.status(500).json({ success: false, message: `Unable to update ride to ${nextStatus}.` });
  }
};
exports.markArriving = (req, res) => assignedRiderTransition(req, res, "arriving", "arrivingAt");
exports.markArrived = (req, res) => assignedRiderTransition(req, res, "arrived", "arrivedAt");
exports.startRide = (req, res) => assignedRiderTransition(req, res, "started", "startedAt");

exports.endRide = async (req, res) => {
  try {
    if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Assigned Rider account required." });
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const current = await Ride.findOne({ _id: req.params.rideId, rider: req.user._id, status: "started" });
    if (!current) return res.status(409).json({ success: false, message: "Only an assigned started ride can be ended." });
    const finalDistance = Number(distanceKm(fromGeoPoint(current.pickupLocation), fromGeoPoint(current.destinationLocation)).toFixed(2));
    const finalDuration = Math.max(1, Math.ceil((Date.now() - new Date(current.startedAt).getTime()) / 60000));
    const config = getRideFareConfig();
    const finalFare = Math.ceil(config.baseFare + finalDistance * config.perKm);
    const ride = await Ride.findOneAndUpdate(
      { _id: current._id, rider: req.user._id, status: "started" },
      { $set: {
        status: "completed", completedAt: new Date(), finalDistance, finalDuration, finalFare,
        paymentStatus: current.paymentMethod === "bkash" ? "pending" : "unpaid",
      } },
      { new: true },
    );
    if (!ride) return res.status(409).json({ success: false, message: "Ride was already ended." });
    if (await isApprovedRider(req.user._id)) {
      await User.updateOne({ _id: req.user._id, role: "Rider", rideOnline: true }, { $set: { rideAvailable: true } });
    }
    emitRideStatus(ride);
    return res.status(200).json({ success: true, data: publicRide(ride) });
  } catch (error) {
    console.error("RIDE END ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to end ride." });
  }
};

exports.cancelRide = async (req, res) => {
  try {
    if (!req.user || !["User", "Rider"].includes(req.user.role)) return res.status(403).json({ success: false, message: "Ride participant account required." });
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const current = await Ride.findById(req.params.rideId);
    if (!current || !participant(current, req.user._id)) return res.status(404).json({ success: false, message: "Ride not found." });
    const passengerCanCancel = ["User", "Rider"].includes(req.user.role) && String(current.passenger) === String(req.user._id) && ["searching", "accepted", "arriving", "arrived"].includes(current.status);
    const riderCanCancel = req.user.role === "Rider" && String(current.rider) === String(req.user._id) && ["accepted", "arriving", "arrived"].includes(current.status);
    if (!passengerCanCancel && !riderCanCancel) return res.status(409).json({ success: false, message: "This ride cannot be cancelled in its current status." });
    const cancellationReason = typeof req.body?.cancellationReason === "string" ? req.body.cancellationReason.trim().slice(0, 500) : "";
    const ride = await Ride.findOneAndUpdate(
      { _id: current._id, status: current.status },
      { $set: { status: "cancelled", cancelledAt: new Date(), cancellationReason: cancellationReason || null } },
      { new: true },
    );
    if (!ride) return res.status(409).json({ success: false, message: "Ride changed before cancellation." });
    if (ride.rider && await isApprovedRider(ride.rider)) {
      await User.updateOne({ _id: ride.rider, role: "Rider", rideOnline: true }, { $set: { rideAvailable: true } });
    }
    emitRideStatus(ride);
    return res.status(200).json({ success: true, data: publicRide(ride) });
  } catch (error) {
    console.error("RIDE CANCEL ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to cancel ride." });
  }
};

exports.getOtherLocation = async (req, res) => {
  try {
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const ride = await Ride.findById(req.params.rideId).select("passenger rider status");
    if (!ride || !participant(ride, req.user._id)) return res.status(404).json({ success: false, message: "Ride not found." });
    if (!ACTIVE_RIDE_STATUSES.includes(ride.status)) return res.status(409).json({ success: false, message: "Live location is unavailable for this ride." });
    const redis = await require("../config/redis").connectRedis();
    if (!redis) return res.status(503).json({ success: false, message: "Live location is temporarily unavailable." });
    const otherRole = String(ride.passenger) === String(req.user._id) ? "rider" : "user";
    const location = await redis.hGetAll(`ride:location:${ride._id}:${otherRole}`);
    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !validCoordinate({ latitude, longitude })) {
      return res.status(404).json({ success: false, message: "No live location available yet." });
    }
    return res.status(200).json({ success: true, data: { rideId: String(ride._id), role: otherRole, latitude, longitude } });
  } catch (error) {
    console.error("RIDE LOCATION READ ERROR:", error);
    return res.status(503).json({ success: false, message: "Live location is temporarily unavailable." });
  }
};

exports.getRide = async (req, res) => {
  try {
    if (!passengerGuard(req, res)) return;
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const ride = await Ride.findById(req.params.rideId);
    if (!ride || !participant(ride, req.user._id)) return res.status(404).json({ success: false, message: "Ride not found." });
    let riderInformation = null;
    if (ride.rider) {
      const information = await DriverInformation.findOne({ userId: ride.rider, verificationStatus: "approved" })
        .select("fullName profilePhoto vehicleType registrationNumber");
      if (information) {
        riderInformation = {
          fullName: information.fullName,
          profilePhoto: information.profilePhoto,
          vehicleType: information.vehicleType,
          registrationNumber: information.registrationNumber,
        };
      }
    }
    return res.status(200).json({ success: true, data: { ...publicRide(ride), riderInformation } });
  } catch (error) {
    console.error("RIDE READ ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve ride." });
  }
};

const rideHistory = async (req, res, ownerField) => {
  try {
    if (ownerField === "passenger" && !passengerGuard(req, res)) return;
    if (ownerField === "rider" && req.user?.role !== "Rider") {
      return res.status(403).json({ success: false, message: "Rider account required." });
    }
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ success: false, message: "Page must be positive and limit must be from 1 to 100." });
    }
    const filter = { [ownerField]: req.user._id };
    const [rides, total] = await Promise.all([
      Ride.find(filter)
        .select("passenger rider status pickupLocation destinationLocation pickupAddress destinationAddress estimatedDistance estimatedDuration estimatedFare finalDistance finalDuration finalFare paymentMethod paymentStatus requestedAt completedAt cancelledAt")
        .sort({ requestedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Ride.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        rides: rides.map(publicRideSummary),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    console.error(`RIDE ${ownerField.toUpperCase()} HISTORY ERROR:`, error);
    return res.status(500).json({ success: false, message: "Unable to retrieve ride history." });
  }
};

exports.getPassengerHistory = (req, res) => rideHistory(req, res, "passenger");
exports.getRiderHistory = (req, res) => rideHistory(req, res, "rider");

exports.getPayment = async (req, res) => {
  try {
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const ride = await Ride.findById(req.params.rideId).select("passenger rider status paymentMethod paymentStatus estimatedFare finalFare");
    if (!ride || !participant(ride, req.user._id)) return res.status(404).json({ success: false, message: "Ride not found." });
    return res.status(200).json({ success: true, data: {
      rideId: String(ride._id), paymentMethod: ride.paymentMethod, paymentStatus: ride.paymentStatus,
      amount: ride.finalFare ?? ride.estimatedFare,
    } });
  } catch (error) {
    console.error("RIDE PAYMENT READ ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve payment information." });
  }
};

exports.confirmCashPayment = async (req, res) => {
  try {
    if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Assigned Rider account required." });
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const ride = await Ride.findOneAndUpdate(
      { _id: req.params.rideId, rider: req.user._id, status: "completed", paymentMethod: "cash", paymentStatus: "unpaid" },
      { $set: { paymentStatus: "paid" } },
      { new: true },
    );
    if (!ride) return res.status(409).json({ success: false, message: "Cash payment cannot be confirmed for this ride." });
    emitAccount(ride.passenger, "ride:payment:updated", { rideId: String(ride._id), paymentMethod: ride.paymentMethod, paymentStatus: ride.paymentStatus });
    emitAccount(ride.rider, "ride:payment:updated", { rideId: String(ride._id), paymentMethod: ride.paymentMethod, paymentStatus: ride.paymentStatus });
    return res.status(200).json({ success: true, data: { rideId: String(ride._id), paymentStatus: ride.paymentStatus } });
  } catch (error) {
    console.error("RIDE PAYMENT UPDATE ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to update payment." });
  }
};

exports.addRating = async (req, res) => {
  try {
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const rating = Number(req.body?.rating);
    const review = typeof req.body?.review === "string" ? req.body.review.trim() : "";
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ success: false, message: "Rating must be an integer from 1 to 5." });
    if (review.length > 1000) return res.status(400).json({ success: false, message: "Review cannot exceed 1000 characters." });
    const current = await Ride.findById(req.params.rideId).select("passenger rider status ratings");
    if (!current || !participant(current, req.user._id)) return res.status(404).json({ success: false, message: "Ride not found." });
    if (current.status !== "completed") return res.status(409).json({ success: false, message: "Only completed rides can be rated." });
    const to = String(current.passenger) === String(req.user._id) ? current.rider : current.passenger;
    const ride = await Ride.findOneAndUpdate(
      { _id: current._id, status: "completed", "ratings.from": { $ne: req.user._id } },
      { $push: { ratings: { from: req.user._id, to, rating, review } } },
      { new: true },
    ).select("ratings");
    if (!ride) return res.status(409).json({ success: false, message: "You have already rated this ride." });
    return res.status(201).json({ success: true, data: ride.ratings });
  } catch (error) {
    console.error("RIDE RATING ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to submit rating." });
  }
};

exports.getRatings = async (req, res) => {
  try {
    if (!validRideId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID." });
    const ride = await Ride.findById(req.params.rideId).select("passenger rider status ratings");
    if (!ride || !participant(ride, req.user._id)) return res.status(404).json({ success: false, message: "Ride not found." });
    if (ride.status !== "completed") return res.status(409).json({ success: false, message: "Ratings are available after ride completion." });
    return res.status(200).json({ success: true, data: ride.ratings });
  } catch (error) {
    console.error("RIDE RATINGS READ ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve ratings." });
  }
};
