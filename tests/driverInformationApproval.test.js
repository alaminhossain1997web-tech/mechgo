const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const express = require("express");
const mongoose = require("mongoose");

process.env.DRIVER_INFO_ENCRYPTION_KEY = "a".repeat(64);
process.env.DRIVER_INFO_HMAC_KEY = "b".repeat(64);

const DriverInformation = require("../models/driverInformationSchema/driverInformationSchema");
const User = require("../models/authSchema/userSchema");
const controller = require("../controllers/driverInformationController");
const adminPass = require("../middlewares/adminpass");
const adminRoutes = require("../routes/adminRoutes/driverInformation");
const { encryptIdentifier } = require("../helpers/driverInformationCrypto");

const originals = {
  create: DriverInformation.create,
  findOne: DriverInformation.findOne,
  findById: DriverInformation.findById,
  findByIdAndUpdate: DriverInformation.findByIdAndUpdate,
  find: DriverInformation.find,
  countDocuments: DriverInformation.countDocuments,
  userUpdateOne: User.updateOne,
};
const ownerId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const recordId = new mongoose.Types.ObjectId();

after(() => {
  Object.assign(DriverInformation, originals);
  User.updateOne = originals.userUpdateOne;
});

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function doc(overrides = {}) {
  const value = {
    _id: recordId,
    userId: ownerId,
    fullName: "Rider Driver",
    verificationStatus: "pending",
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
    nidNumber: encryptIdentifier("NID-123"),
    licenceNumber: encryptIdentifier("LIC-123"),
    nidNumberDigest: "a".repeat(64),
    licenceNumberDigest: "b".repeat(64),
    toObject() { return { ...this }; },
    ...overrides,
  };
  return value;
}

test("new Driver Information schema records default to pending", () => {
  const record = new DriverInformation({
    userId: ownerId,
    fullName: "Rider Driver",
    mobileNumber: "01700000000",
    nidNumber: encryptIdentifier("NID-123"),
    nidNumberDigest: "a".repeat(64),
    address: "Dhaka",
    registrationNumber: "DHA-123",
    licenceNumber: encryptIdentifier("LIC-123"),
    licenceNumberDigest: "b".repeat(64),
    licenceType: "Professional",
    licenceImage: "licence.jpg",
  });
  assert.equal(record.verificationStatus, "pending");
  assert.equal(record.reviewedBy, null);
  assert.equal(record.reviewedAt, null);
  assert.equal(record.rejectionReason, null);
});

test("Admin can approve and response omits NID and licence identifiers", async () => {
  let update;
  DriverInformation.findByIdAndUpdate = async (_id, changes) => {
    update = changes.$set;
    return doc({ ...changes.$set });
  };
  const res = response();
  await controller.adminApprove({ params: { id: String(recordId) }, user: { _id: adminId } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(update.verificationStatus, "approved");
  assert.equal(String(update.reviewedBy), String(adminId));
  assert.ok(update.reviewedAt instanceof Date);
  assert.equal(update.rejectionReason, null);
  assert.equal("nidNumber" in res.body.data, false);
  assert.equal("licenceNumber" in res.body.data, false);
  assert.equal("nidNumberDigest" in res.body.data, false);
  assert.equal("licenceNumberDigest" in res.body.data, false);
});

test("Admin can reject with a required reason", async () => {
  let update;
  DriverInformation.findByIdAndUpdate = async (_id, changes) => {
    update = changes.$set;
    return doc({ ...changes.$set });
  };
  User.updateOne = async () => ({});
  const res = response();
  await controller.adminReject({
    params: { id: String(recordId) },
    body: { rejectionReason: "  Licence image is unclear.  " },
    user: { _id: adminId },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(update.verificationStatus, "rejected");
  assert.equal(update.rejectionReason, "Licence image is unclear.");
  assert.equal(String(update.reviewedBy), String(adminId));
  assert.ok(update.reviewedAt instanceof Date);
});

test("Admin list supports status filtering and pagination without returning identifiers", async () => {
  let capturedFilter;
  let capturedSkip;
  let capturedLimit;
  const record = doc();
  DriverInformation.find = (filter) => {
    capturedFilter = filter;
    return {
      sort() { return this; },
      skip(value) { capturedSkip = value; return this; },
      async limit(value) { capturedLimit = value; return [record]; },
    };
  };
  DriverInformation.countDocuments = async () => 21;
  const res = response();
  await controller.adminList({ query: { status: "pending", page: "2", limit: "10" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(capturedSkip, 10);
  assert.equal(capturedLimit, 10);
  assert.equal(capturedFilter.$or[0].verificationStatus, "pending");
  assert.equal(capturedFilter.$or[1].verificationStatus.$exists, false);
  assert.deepEqual(res.body.pagination, { page: 2, limit: 10, total: 21, pages: 3 });
  assert.equal("nidNumber" in res.body.data[0], false);
  assert.equal("licenceNumber" in res.body.data[0], false);
});

test("non-admin users cannot access approval endpoints", async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { _id: ownerId, role: "Rider" }; next(); });
  app.use("/admin", adminPass, adminRoutes);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const res = await fetch(`http://127.0.0.1:${server.address().port}/admin/driver-information/${recordId}/approve`, { method: "PATCH" });
  assert.equal(res.status, 403);
});

test("owner can see their own approval status without exposing identifiers to other endpoints", async () => {
  const record = doc({ verificationStatus: "approved", reviewedAt: new Date("2026-01-01T00:00:00Z") });
  DriverInformation.findOne = () => ({ select: async () => record });
  const res = response();
  await controller.getMe({ user: { _id: ownerId } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.verificationStatus, "approved");
  assert.equal(res.body.data.nidNumber, "NID-123");
  assert.equal(res.body.data.licenceNumber, "LIC-123");
});

test("updating Driver Information resets approval and review metadata", async () => {
  const record = doc({
    verificationStatus: "approved",
    reviewedBy: adminId,
    reviewedAt: new Date(),
    rejectionReason: "old reason",
    async save() {},
  });
  DriverInformation.findOne = () => ({ select: async () => record });
  User.updateOne = async () => ({});
  const res = response();
  await controller.updateMe({ user: { _id: ownerId, role: "Rider" }, body: { fullName: "Updated Name" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(record.verificationStatus, "pending");
  assert.equal(record.reviewedBy, null);
  assert.equal(record.reviewedAt, null);
  assert.equal(record.rejectionReason, null);
});
