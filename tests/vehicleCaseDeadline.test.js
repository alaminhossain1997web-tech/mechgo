const assert = require("node:assert/strict");
const { test } = require("node:test");
const controller = require("../controllers/vehicleCaseController");

test("vehicle case creation rejects a deadline that passed before the request arrived", async () => {
  let statusCode;
  let responseBody;
  const req = {
    user: { _id: "6adbc55ed5f1aab5bdfbe891", name: "Test Admin", role: "admin" },
    body: {
      driverInformationId: "6adbc55ed5f1aab5bdfbe892",
      registrationNumber: "DHAKA-METRO-GA-12-3456",
      caseReason: "Test case reason",
      fineAmount: "500.00",
      paymentDeadline: new Date(Date.now() - 57_000).toISOString(),
      locationName: "Test location",
    },
  };
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  await controller.createCase(req, res);

  assert.equal(statusCode, 400);
  assert.equal(responseBody.success, false);
  assert.match(responseBody.message, /future payment deadline/);
});
