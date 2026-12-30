const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Ride = require("../models/rideSchema/rideSchema");
const User = require("../models/authSchema/userSchema");
const DriverInformation = require("../models/driverInformationSchema/driverInformationSchema");
const rideController = require("../controllers/rideController");
const { estimateRide, validCoordinate, locationKey, saveRideLocation, LOCATION_TTL_SECONDS } = require("../helpers/rideUtils");
const { canRideParticipantJoin, canPublishRideRole } = require("../helpers/rideSocketAuth");

const originals = {
  userFind: User.find,
  userFindOneAndUpdate: User.findOneAndUpdate,
  userUpdateOne: User.updateOne,
  driverExists: DriverInformation.exists,
  driverFind: DriverInformation.find,
  rideExists: Ride.exists,
  rideFind: Ride.find,
  rideFindOneAndUpdate: Ride.findOneAndUpdate,
  rideCreate: Ride.create,
};
after(() => {
  User.find = originals.userFind;
  User.findOneAndUpdate = originals.userFindOneAndUpdate;
  User.updateOne = originals.userUpdateOne;
  DriverInformation.exists = originals.driverExists;
  DriverInformation.find = originals.driverFind;
  Ride.exists = originals.rideExists;
  Ride.find = originals.rideFind;
  Ride.findOneAndUpdate = originals.rideFindOneAndUpdate;
  Ride.create = originals.rideCreate;
});

function res() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test("MVP estimate is backend calculated and clearly marked straight-line", () => {
  const estimate = estimateRide({ latitude: 23.8, longitude: 90.3 }, { latitude: 23.81, longitude: 90.31 }, { baseFare: 50, perKm: 20, averageSpeedKmh: 25 });
  assert.equal(estimate.estimateType, "straight_line");
  assert.ok(estimate.estimatedDistance > 0);
  assert.ok(estimate.estimatedDuration > 0);
  assert.equal(estimate.estimatedFare, Math.ceil(50 + estimate.estimatedDistance * 20));
  assert.equal(validCoordinate({ latitude: -90, longitude: 180 }), true);
  assert.equal(validCoordinate({ latitude: 90.1, longitude: 0 }), false);
});

test("Ride model has lifecycle/payment/rating fields without a GPS history field", () => {
  for (const field of ["passenger", "rider", "pickupLocation", "destinationLocation", "status", "paymentMethod", "paymentStatus", "ratings"]) {
    assert.ok(Ride.schema.path(field), `expected Ride.${field}`);
  }
  assert.equal(Ride.schema.path("locations"), undefined);
  assert.equal(Ride.schema.path("locationHistory"), undefined);
});

test("live ride locations use role-specific Redis hashes and refresh a 3 hour TTL", async () => {
  const hashes = new Map();
  const ttls = new Map();
  const redis = {
    async hSet(key, data) { hashes.set(key, data); },
    async expire(key, seconds) { ttls.set(key, seconds); },
  };
  await saveRideLocation(redis, "ride-id", "user", 23.8, 90.3);
  await saveRideLocation(redis, "ride-id", "rider", 23.9, 90.4);
  assert.equal(locationKey("ride-id", "user"), "ride:location:ride-id:user");
  assert.equal(locationKey("ride-id", "rider"), "ride:location:ride-id:rider");
  assert.deepEqual(hashes.get("ride:location:ride-id:user"), { latitude: "23.8", longitude: "90.3" });
  assert.equal(Object.keys(hashes.get("ride:location:ride-id:user")).length, 2);
  assert.equal(ttls.get("ride:location:ride-id:user"), LOCATION_TTL_SECONDS);
  assert.equal(ttls.get("ride:location:ride-id:rider"), 10800);
});

test("ride room and location publisher authorization is limited to ride participants", () => {
  const ride = { passenger: "user-1", rider: "rider-1" };
  assert.equal(canRideParticipantJoin(ride, { id: "user-1", role: "User" }), true);
  assert.equal(canRideParticipantJoin(ride, { id: "rider-1", role: "Rider" }), true);
  assert.equal(canRideParticipantJoin(ride, { id: "rider-2", role: "Rider" }), false);
  assert.equal(canRideParticipantJoin(ride, { id: "tech-1", role: "Technician" }), false);
  assert.equal(canPublishRideRole(ride, { id: "user-1", role: "User" }, "user"), true);
  assert.equal(canPublishRideRole(ride, { id: "rider-1", role: "Rider" }, "rider"), true);
  assert.equal(canPublishRideRole(ride, { id: "user-1", role: "User" }, "rider"), false);
});

test("unapproved Rider cannot go online", async () => {
  DriverInformation.exists = async () => false;
  Ride.exists = async () => false;
  User.findOneAndUpdate = () => assert.fail("unapproved Rider must not update online state");
  const response = res();
  await rideController.setOnline({ user: { _id: new mongoose.Types.ObjectId(), role: "Rider" } }, response);
  assert.equal(response.statusCode, 403);
});

test("approved Rider can go online when no active ride exists", async () => {
  DriverInformation.exists = async () => true;
  Ride.exists = async () => false;
  User.findOneAndUpdate = () => ({ select: async () => ({ rideOnline: true, rideAvailable: true }) });
  const response = res();
  await rideController.setOnline({ user: { _id: new mongoose.Types.ObjectId(), role: "Rider" } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.rideAvailable, true);
});

test("ride request selects only nearby approved online Riders and ignores a client fare", async () => {
  const riderId = new mongoose.Types.ObjectId();
  let nearbyFilter;
  let approvalFilter;
  let created;
  User.find = (filter) => {
    nearbyFilter = filter;
    return { select: async () => [{ _id: riderId }] };
  };
  DriverInformation.find = (filter) => {
    approvalFilter = filter;
    return { select: async () => [{ userId: riderId }] };
  };
  Ride.find = () => ({ select: async () => [] });
  Ride.create = async (data) => {
    created = data;
    return { _id: new mongoose.Types.ObjectId(), ...data };
  };
  const response = res();
  await rideController.requestRide({
    user: { _id: new mongoose.Types.ObjectId(), role: "User" },
    body: {
      pickupLocation: { latitude: 23.8, longitude: 90.3 },
      destinationLocation: { latitude: 23.81, longitude: 90.31 },
      pickupAddress: "Pickup", destinationAddress: "Destination", estimatedFare: 1,
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(nearbyFilter.role, "Rider");
  assert.equal(nearbyFilter.rideOnline, true);
  assert.equal(nearbyFilter.rideAvailable, true);
  assert.equal(nearbyFilter.rideLocation.$near.$maxDistance, 2000);
  assert.equal(approvalFilter.verificationStatus, "approved");
  assert.notEqual(created.estimatedFare, 1);
  assert.equal(created.status, "searching");
});

test("Rider acceptance is conditional on a notified searching ride", async () => {
  const riderId = new mongoose.Types.ObjectId();
  const rideId = new mongoose.Types.ObjectId();
  let capturedFilter;
  DriverInformation.exists = async () => true;
  Ride.exists = async () => false;
  User.findOneAndUpdate = () => ({ select: async () => ({ _id: riderId }) });
  Ride.findOneAndUpdate = async (filter) => { capturedFilter = filter; return null; };
  User.updateOne = async () => {};
  const response = res();
  await rideController.acceptRide({ params: { rideId: String(rideId) }, user: { _id: riderId, role: "Rider" } }, response);
  assert.equal(response.statusCode, 409);
  assert.equal(capturedFilter.status, "searching");
  assert.equal(capturedFilter.notifiedRiders, riderId);
  assert.deepEqual(capturedFilter.rejectedRiders, { $ne: riderId });
});

test("Technician is rejected from passenger ride requests", async () => {
  const response = res();
  await rideController.requestRide({ user: { _id: new mongoose.Types.ObjectId(), role: "Technician" }, body: {} }, response);
  assert.equal(response.statusCode, 403);
});
