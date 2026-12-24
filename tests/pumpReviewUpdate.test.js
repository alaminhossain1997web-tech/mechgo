const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const http = require("node:http");
const mongoose = require("mongoose");
const Pump = require("../models/pumpSchema/pumpSchema");
const Review = require("../models/Review/reviewSchema");
const { initializeSocket } = require("../config/socket");
const controller = require("../controllers/PumpAdmin/upsertPumpReviewController");
const requireRole = require("../middlewares/requireRole");

const originalPumpFindOne = Pump.findOne;
const originalPumpUpdate = Pump.findByIdAndUpdate;
const originalReviewFindOneAndUpdate = Review.findOneAndUpdate;
const originalReviewAggregate = Review.aggregate;
let io;
const server = http.createServer();
const pumpId = new mongoose.Types.ObjectId();
const riderId = new mongoose.Types.ObjectId();
const ownerId = new mongoose.Types.ObjectId();
let capturedRoom;
let capturedEvent;
let capturedPayload;
let capturedFilter;
let capturedOptions;
let updateResult;

io = initializeSocket(server);
const originalTo = io.to.bind(io);
io.to = (room) => {
  capturedRoom = room;
  return { emit: (event, payload) => { capturedEvent = event; capturedPayload = payload; } };
};

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function setModelResults({ updatedReview = null } = {}) {
  updateResult = updatedReview;
  Pump.findOne = () => ({ select: async () => ({ _id: pumpId, createdBy: ownerId, approvalStatus: "approved", isActive: true }) });
  Review.findOneAndUpdate = (filter, _update, options) => {
    capturedFilter = filter;
    capturedOptions = options;
    return { populate: async () => updateResult };
  };
  Review.aggregate = async () => [{ average: 4.2, count: 5 }];
  Pump.findByIdAndUpdate = async () => null;
}

async function patchReview(body, user = { _id: riderId, role: "Rider" }) {
  const response = makeResponse();
  await controller({ method: "PATCH", params: { pumpId: String(pumpId) }, body, user }, response);
  return response;
}

after(async () => {
  Pump.findOne = originalPumpFindOne;
  Pump.findByIdAndUpdate = originalPumpUpdate;
  Review.findOneAndUpdate = originalReviewFindOneAndUpdate;
  Review.aggregate = originalReviewAggregate;
  io.to = originalTo;
  await new Promise((resolve) => io.close(resolve));
});

test("PATCH updates only the authenticated Rider's review, recalculates ratings and emits to its Pump Owner", async () => {
  setModelResults({ updatedReview: {
    _id: new mongoose.Types.ObjectId(),
    rating: 4,
    comment: "Good fuel quality.",
    user: { name: "Rider One", profilePicture: null },
  } });
  const response = await patchReview({ rating: 4, comment: "Good fuel quality." });

  assert.equal(response.statusCode, 200);
  assert.equal(capturedFilter.user, riderId);
  assert.equal(capturedFilter.pump, pumpId);
  assert.equal(capturedOptions.upsert, false);
  assert.equal(response.body.data.avgRating, 4.2);
  assert.equal(response.body.data.reviewCount, 5);
  assert.equal(capturedRoom, `pump-owner:${ownerId}`);
  assert.equal(capturedEvent, "pump:review:new");
  assert.equal(capturedPayload.rating, 4);
  assert.equal(capturedPayload.comment, "Good fuel quality.");
});

test("non-Rider and unauthenticated requests are rejected by the existing route role guard", () => {
  const riderGuard = requireRole("Rider");
  for (const [user, expectedStatus] of [[undefined, 401], [{ _id: ownerId, role: "PumpOwner" }, 403], [{ _id: ownerId, role: "admin" }, 403]]) {
    const response = makeResponse();
    riderGuard({ user }, response, () => assert.fail("unauthorized request passed"));
    assert.equal(response.statusCode, expectedStatus);
  }
});

test("PATCH returns 404 when the authenticated Rider has no review", async () => {
  setModelResults({ updatedReview: null });
  const response = await patchReview({ rating: 4, comment: "Good fuel quality." });
  assert.equal(response.statusCode, 404);
  assert.equal(capturedOptions.upsert, false);
  assert.equal(capturedFilter.user, riderId);
});

test("PATCH rejects ratings outside 1 through 5 before writing", async () => {
  const response = await patchReview({ rating: 6, comment: "Invalid rating." });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.message, "Rating must be an integer from 1 to 5.");
});
