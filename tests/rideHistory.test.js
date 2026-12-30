const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Ride = require("../models/rideSchema/rideSchema");
const DriverInformation = require("../models/driverInformationSchema/driverInformationSchema");
const rideController = require("../controllers/rideController");

const originals = {
  rideFind: Ride.find,
  rideCountDocuments: Ride.countDocuments,
  rideFindById: Ride.findById,
  driverFindOne: DriverInformation.findOne,
};

after(() => {
  Ride.find = originals.rideFind;
  Ride.countDocuments = originals.rideCountDocuments;
  Ride.findById = originals.rideFindById;
  DriverInformation.findOne = originals.driverFindOne;
});

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("passenger history is scoped to the authenticated passenger and paginated", async () => {
  const passengerId = new mongoose.Types.ObjectId();
  let capturedFilter;
  let capturedSkip;
  let capturedLimit;
  const ride = {
    _id: new mongoose.Types.ObjectId(),
    passenger: passengerId,
    rider: new mongoose.Types.ObjectId(),
    status: "completed",
    pickupAddress: "Pickup",
    destinationAddress: "Destination",
    estimatedFare: 100,
    finalFare: 125,
    paymentStatus: "paid",
    requestedAt: new Date("2026-01-01T00:00:00Z"),
    privateInternal: "must not be returned",
  };
  const query = {
    select(fields) { this.fields = fields; return this; },
    sort(sort) { this.sortBy = sort; return this; },
    skip(value) { capturedSkip = value; return this; },
    limit(value) { capturedLimit = value; return this; },
    then(resolve, reject) { resolve([ride]); },
  };
  Ride.find = (filter) => { capturedFilter = filter; return query; };
  Ride.countDocuments = async (filter) => {
    assert.deepEqual(filter, capturedFilter);
    return 7;
  };

  const res = response();
  await rideController.getPassengerHistory({ user: { _id: passengerId, role: "User" }, query: { page: "2", limit: "3" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(capturedFilter, { passenger: passengerId });
  assert.equal(capturedSkip, 3);
  assert.equal(capturedLimit, 3);
  assert.deepEqual(res.body.data.pagination, { page: 2, limit: 3, total: 7, totalPages: 3 });
  assert.equal(res.body.data.rides[0].finalFare, 125);
  assert.equal("privateInternal" in res.body.data.rides[0], false);
});

test("Rider history is scoped to assigned rides and rejects other roles", async () => {
  const riderId = new mongoose.Types.ObjectId();
  let capturedFilter;
  Ride.find = (filter) => {
    capturedFilter = filter;
    return {
      select() { return this; }, sort() { return this; }, skip() { return this; },
      limit() { return Promise.resolve([]); },
    };
  };
  Ride.countDocuments = async () => 0;

  const riderResponse = response();
  await rideController.getRiderHistory({ user: { _id: riderId, role: "Rider" }, query: {} }, riderResponse);
  assert.equal(riderResponse.statusCode, 200);
  assert.deepEqual(capturedFilter, { rider: riderId });

  const userResponse = response();
  await rideController.getRiderHistory({ user: { _id: riderId, role: "User" }, query: {} }, userResponse);
  assert.equal(userResponse.statusCode, 403);
});

test("history validates pagination inputs", async () => {
  const res = response();
  await rideController.getPassengerHistory({
    user: { _id: new mongoose.Types.ObjectId(), role: "User" },
    query: { page: "0", limit: "101" },
  }, res);
  assert.equal(res.statusCode, 400);
});

test("authorized ride detail returns only approved Rider public fields", async () => {
  const passengerId = new mongoose.Types.ObjectId();
  const riderId = new mongoose.Types.ObjectId();
  const rideId = new mongoose.Types.ObjectId();
  const ride = {
    _id: rideId,
    passenger: passengerId,
    rider: riderId,
    status: "accepted",
    notifiedRiders: [new mongoose.Types.ObjectId()],
    rejectedRiders: [],
    toObject() {
      return {
        _id: this._id,
        passenger: this.passenger,
        rider: this.rider,
        status: this.status,
        notifiedRiders: this.notifiedRiders,
        rejectedRiders: this.rejectedRiders,
      };
    },
  };
  Ride.findById = async () => ride;
  let filter;
  let projection;
  DriverInformation.findOne = (query) => {
    filter = query;
    return {
      select(fields) {
        projection = fields;
        return Promise.resolve({
          fullName: "Rider Name",
          profilePhoto: "https://example.test/photo.jpg",
          vehicleType: "Bike",
          registrationNumber: "DHAKA-METRO-1234",
          nidNumber: "encrypted-nid",
          nidNumberDigest: "nid-digest",
          licenceNumber: "encrypted-licence",
          licenceNumberDigest: "licence-digest",
        });
      },
    };
  };

  const res = response();
  await rideController.getRide({ params: { rideId: String(rideId) }, user: { _id: passengerId, role: "User" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(filter, { userId: riderId, verificationStatus: "approved" });
  assert.equal(projection, "fullName profilePhoto vehicleType registrationNumber");
  assert.deepEqual(res.body.data.riderInformation, {
    fullName: "Rider Name",
    profilePhoto: "https://example.test/photo.jpg",
    vehicleType: "Bike",
    registrationNumber: "DHAKA-METRO-1234",
  });
  const serialized = JSON.stringify(res.body);
  for (const privateValue of ["encrypted-nid", "nid-digest", "encrypted-licence", "licence-digest", "notifiedRiders", "rejectedRiders"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("nonparticipant cannot access ride detail or Rider information", async () => {
  const rideId = new mongoose.Types.ObjectId();
  const passengerId = new mongoose.Types.ObjectId();
  const strangerId = new mongoose.Types.ObjectId();
  Ride.findById = async () => ({ _id: rideId, passenger: passengerId, rider: new mongoose.Types.ObjectId() });
  DriverInformation.findOne = () => assert.fail("Driver Information must not be queried for a nonparticipant");

  const res = response();
  await rideController.getRide({ params: { rideId: String(rideId) }, user: { _id: strangerId, role: "User" } }, res);
  assert.equal(res.statusCode, 404);
});
