const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Pump = require("../models/pumpSchema/pumpSchema");
const Area = require("../models/Area/areaSchema");

const controller = require("../controllers/publicController/getPublicPumpsController");
const originalAreaFind = Area.find;
const originalPumpFind = Pump.find;
const originalPumpCount = Pump.countDocuments;
const originalPumpFindOne = Pump.findOne;
const Review = require("../models/Review/reviewSchema");
const originalReviewAggregate = Review.aggregate;
const originalPumpUpdate = Pump.findByIdAndUpdate;

function res() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

after(() => {
  Area.find = originalAreaFind;
  Pump.find = originalPumpFind;
  Pump.countDocuments = originalPumpCount;
  Pump.findOne = originalPumpFindOne;
  Review.aggregate = originalReviewAggregate;
  Pump.findByIdAndUpdate = originalPumpUpdate;
});

test("area-name search is case-insensitive, de-duplicates overlap and filters approved active open pumps", async () => {
  const areaOne = new mongoose.Types.ObjectId();
  const areaTwo = new mongoose.Types.ObjectId();
  let areaQuery;
  let pumpQuery;
  Area.find = (query) => {
    areaQuery = query;
    return { select: () => ({ lean: async () => [{ _id: areaOne }, { _id: areaTwo }] }) };
  };
  Pump.find = (query) => {
    pumpQuery = query;
    return {
      select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; },
      lean: async () => [{ _id: "pump-once", name: "Uttara Fuel" }],
    };
  };
  Pump.countDocuments = async (query) => { assert.deepEqual(query, pumpQuery); return 1; };

  const response = res();
  await controller.getByArea({ query: { search: "UTTARA", isOpen: "true", page: "2", limit: "5" } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(areaQuery.isActive, true);
  assert.ok(areaQuery.$or.some((part) => part.name.$regex === "UTTARA" && part.name.$options === "i"));
  assert.deepEqual(pumpQuery.areaIds.$in, [areaOne, areaTwo]);
  assert.equal(pumpQuery.approvalStatus, "approved");
  assert.equal(pumpQuery.isActive, true);
  assert.equal(pumpQuery.isOpen, true);
  assert.equal(response.body.data.pumps.length, 1);
  assert.equal(response.body.data.pagination.page, 2);
});

test("pump details only queries approved active pumps", async () => {
  let query;
  const pump = { _id: "pump", name: "Public Pump" };
  Pump.findOne = (filter) => {
    query = filter;
    return { select() { return this; }, populate() { return this; }, lean: async () => pump };
  };
  const response = res();
  await controller.getOne({ params: { id: new mongoose.Types.ObjectId().toString() } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(query.approvalStatus, "approved");
  assert.equal(query.isActive, true);
});

test("review aggregation stores one-decimal average and eligible review count", async () => {
  let update;
  Review.aggregate = async () => [{ average: 4.2, count: 5 }];
  Pump.findByIdAndUpdate = async (_id, value) => { update = value; };
  const recalcPumpRating = require("../helpers/recalcPumpRating");
  const summary = await recalcPumpRating(new mongoose.Types.ObjectId());
  assert.deepEqual(summary, { avgRating: 4.2, reviewCount: 5 });
  assert.deepEqual(update, { $set: { avgRating: 4.2, reviewCount: 5 } });
});

test("Rider-only review role guard rejects Pump Owners and Admins", () => {
  const requireRole = require("../middlewares/requireRole");
  const riderOnly = requireRole("Rider");
  for (const role of ["PumpOwner", "admin"]) {
    const response = res();
    riderOnly({ user: { role } }, response, () => assert.fail("forbidden role passed"));
    assert.equal(response.statusCode, 403);
  }
});
