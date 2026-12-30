require("../config/env");

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const express = require("express");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const User = require("../models/authSchema/userSchema");
const rideController = require("../controllers/rideController");

process.env.JWT_ACCESS_SECRET = "ride-route-mount-test-secret";
const testUserId = "665000000000000000000001";
const accessToken = jwt.sign({ id: testUserId }, process.env.JWT_ACCESS_SECRET);
const dispatched = [];
const originalFindById = User.findById;
const originalRequestRide = rideController.requestRide;

User.findById = async (id) => ({ _id: id, role: "User", name: "Route Test User" });
rideController.requestRide = (req, res) => {
  dispatched.push({ userId: String(req.user._id), body: req.body });
  return res.status(201).json({ success: true, data: { rideId: "route-test-ride", status: "searching" } });
};

const rideRoutes = require("../routes/rideRoutes");
const router = require("../routes/index");
const notFound = require("../middlewares/notFound");
const app = express();
app.use(express.json());
app.use(router);
app.use(notFound);

let server;
let origin;

before(async () => {
  assert.equal(process.env.BASE_URL, "/api/v1");
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.findById = originalFindById;
  rideController.requestRide = originalRequestRide;
  if (server?.listening) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

const sendPost = (path, { authenticated = false, body = {} } = {}) => fetch(`${origin}${path}`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...(authenticated ? { authorization: `Bearer ${accessToken}` } : {}),
  },
  body: JSON.stringify(body),
});

test("Ride Sharing POST /request is mounted exactly once under BASE_URL/rides", () => {
  assert.equal(
    rideRoutes.stack.filter((layer) => layer.route?.path === "/request" && layer.route.methods.post).length,
    1,
  );
});

test("unauthenticated known Ride Sharing POST is rejected by protect", async () => {
  const response = await sendPost("/api/v1/rides/request");
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { success: false, message: "Unauthorized request" });
});

test("unauthenticated unknown API path can also be rejected by the broad protect mount", async () => {
  const response = await sendPost("/api/v1/no-such-endpoint");
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { success: false, message: "Unauthorized request" });
});

test("authenticated valid Ride Sharing POST reaches the request controller", async () => {
  const body = {
    pickupLocation: { latitude: 23.92, longitude: 90.44 },
    destinationLocation: { latitude: 23.869257, longitude: 90.39377 },
    pickupAddress: "Pickup address",
    destinationAddress: "Destination address",
    paymentMethod: "cash",
  };
  const response = await sendPost("/api/v1/rides/request", { authenticated: true, body });

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    success: true,
    data: { rideId: "route-test-ride", status: "searching" },
  });
  assert.deepEqual(dispatched.at(-1), { userId: testUserId, body });
});

test("authenticated unknown API path gets a JSON 404", async () => {
  const response = await sendPost("/api/v1/no-such-endpoint", { authenticated: true });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type").includes("application/json"), true);
  assert.deepEqual(await response.json(), { success: false, message: "Route not found." });
});
