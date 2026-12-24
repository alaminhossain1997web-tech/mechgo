const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const users = require("../models/authSchema/userSchema");

process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
process.env.JWT_ACCESS_SECRET = "test-jwt-secret";

const controller = require("../controllers/authController/googleAuthController");

const originalVerify = OAuth2Client.prototype.verifyIdToken;
const originalFindOne = users.findOne;
const originalCreate = users.create;
const originalFindOneAndUpdate = users.findOneAndUpdate;

function response() {
  return {
    statusCode: 200,
    body: null,
    cookieValue: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    cookie(_name, value) { this.cookieValue = value; return this; },
  };
}

async function invoke(payload, { existingByGoogle = null, existingByEmail = null, findResults = null, createError = null } = {}) {
  OAuth2Client.prototype.verifyIdToken = async ({ audience }) => {
    assert.equal(audience, "test-google-client-id");
    if (payload instanceof Error) throw payload;
    return { getPayload: () => payload };
  };
  let lookups = 0;
  users.findOne = async () => {
    lookups += 1;
    if (findResults) return findResults[lookups - 1] || null;
    if (lookups === 1) return existingByGoogle;
    return existingByEmail;
  };
  users.create = async (attrs) => {
    if (createError) throw createError;
    return { _id: "new-user-id", ...attrs };
  };
  users.findOneAndUpdate = async (filter, update) => {
    if (filter._id !== existingByEmail?._id) return null;
    if (existingByEmail.googleId && existingByEmail.googleId !== update.$set.googleId) return null;
    return { ...existingByEmail, ...update.$set };
  };
  const res = response();
  const req = { body: { credential: "opaque-token" }, secure: false, get: () => "http" };
  await controller(req, res);
  return res;
}

test.after(() => {
  OAuth2Client.prototype.verifyIdToken = originalVerify;
  users.findOne = originalFindOne;
  users.create = originalCreate;
  users.findOneAndUpdate = originalFindOneAndUpdate;
});

test("Google creates a Rider and returns the normal login JWT response", async () => {
  const res = await invoke({ sub: "google-1", email: "new@example.com", email_verified: true, name: "New User", picture: "https://img.test/p.png" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.user.role, "Rider");
  assert.equal(res.body.data.user.email, "new@example.com");
  assert.equal(res.cookieValue, res.body.data.accessToken);
  assert.equal(jwt.verify(res.cookieValue, process.env.JWT_ACCESS_SECRET).id, "new-user-id");
});

test("existing Google account logs in without changing its role", async () => {
  const user = { _id: "google-user", name: "Kept Name", email: "person@example.com", role: "Rider", googleId: "google-1" };
  const res = await invoke({ sub: "google-1", email: "person@example.com", email_verified: true }, { existingByGoogle: user });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.user.id, "google-user");
  assert.equal(res.body.data.user.role, "Rider");
});

test("password account is linked without changing its password or Admin role", async () => {
  const user = { _id: "admin-1", name: "Existing Admin", email: "admin@example.com", password: "existing-hash", role: "admin" };
  const res = await invoke({ sub: "google-2", email: "admin@example.com", email_verified: true, name: "Provider Name" }, { existingByEmail: user });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.user.role, "admin");
  assert.equal(user.password, "existing-hash");
  assert.equal(user.name, "Existing Admin");
  assert.equal(res.body.data.user.email, "admin@example.com");
});

test("invalid and expired Google tokens return 401", async () => {
  for (const error of [new Error("bad signature"), new Error("expired")]) {
    const res = await invoke(error);
    assert.equal(res.statusCode, 401);
  }
});

test("unverified email and missing credential are rejected", async () => {
  const unverified = await invoke({ sub: "google-3", email: "u@example.com", email_verified: false });
  assert.equal(unverified.statusCode, 401);
  const res = response();
  await controller({ body: {} }, res);
  assert.equal(res.statusCode, 400);
});

test("conflicting email link returns 409 and duplicate creation is resolved safely", async () => {
  const conflict = await invoke({ sub: "google-4", email: "same@example.com", email_verified: true }, {
    existingByEmail: { _id: "other", email: "same@example.com", role: "Rider", googleId: "different-google" },
  });
  assert.equal(conflict.statusCode, 409);

  const duplicate = await invoke({ sub: "google-5", email: "race@example.com", email_verified: true }, {
    createError: Object.assign(new Error("duplicate"), { code: 11000 }),
    findResults: [null, null, { _id: "raced-user", email: "race@example.com", role: "Rider", googleId: "google-5" }],
  });
  assert.equal(duplicate.statusCode, 200);
  assert.equal(duplicate.body.data.user.id, "raced-user");
});
