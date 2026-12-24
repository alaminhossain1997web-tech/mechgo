const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const Module = require("node:module");
const express = require("express");
const http = require("node:http");

const controllerPath = require.resolve("../controllers/vehicleCaseController");
const mockedController = {
  searchVehicle: (_req, res) => res.status(200).json({ handler: "search" }),
  createCase: (_req, res) => res.status(201).json({ handler: "create" }),
  listCases: (_req, res) => res.status(200).json({ handler: "admin-list" }),
  getCase: (_req, res) => res.status(200).json({ handler: "admin-detail" }),
  getSignature: (_req, res) => res.status(200).json({ handler: "signature" }),
  listMyCases: (_req, res) => res.status(200).json({ handler: "rider-list" }),
};
const mockedModule = new Module(controllerPath);
mockedModule.filename = controllerPath;
mockedModule.loaded = true;
mockedModule.exports = mockedController;
require.cache[controllerPath] = mockedModule;

const app = express();
app.use((req, _res, next) => {
  const role = req.headers["x-test-role"];
  if (role) req.user = { _id: "6adbc55ed5f1aab5bdfbe891", name: "Test", role };
  next();
});
app.use(require("../routes/vehicleCaseRoutes"));
let server;
let origin;

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  delete require.cache[controllerPath];
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("vehicle case admin endpoints enforce the Admin role", async () => {
  const anonymous = await fetch(`${origin}/admin/vehicle-cases`);
  const rider = await fetch(`${origin}/admin/vehicle-cases`, { headers: { "x-test-role": "Rider" } });
  const admin = await fetch(`${origin}/admin/vehicle-cases`, { headers: { "x-test-role": "admin" } });

  assert.equal(anonymous.status, 401);
  assert.equal(rider.status, 403);
  assert.equal(admin.status, 200);
  assert.equal((await admin.json()).handler, "admin-list");
});

test("vehicle case self-list is restricted to Riders", async () => {
  const admin = await fetch(`${origin}/vehicle-cases/me`, { headers: { "x-test-role": "admin" } });
  const rider = await fetch(`${origin}/vehicle-cases/me`, { headers: { "x-test-role": "Rider" } });

  assert.equal(admin.status, 403);
  assert.equal(rider.status, 200);
  assert.equal((await rider.json()).handler, "rider-list");
});
