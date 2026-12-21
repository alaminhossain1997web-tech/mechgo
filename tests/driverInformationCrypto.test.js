const test = require("node:test");
const assert = require("node:assert/strict");

process.env.DRIVER_INFO_ENCRYPTION_KEY = "a".repeat(64);
process.env.DRIVER_INFO_HMAC_KEY = "b".repeat(64);
const { encryptIdentifier, decryptIdentifier, identifierDigest, isEncryptedIdentifier } = require("../helpers/driverInformationCrypto");

test("driver identifiers use authenticated AES-256-GCM ciphertext and normalized keyed digests", () => {
  const value = " ab-123 ";
  const ciphertext = encryptIdentifier(value);
  assert.ok(isEncryptedIdentifier(ciphertext));
  assert.notEqual(ciphertext, value);
  assert.equal(decryptIdentifier(ciphertext), "AB-123");
  assert.equal(identifierDigest(value), identifierDigest("AB-123"));
  assert.match(identifierDigest(value), /^[a-f\d]{64}$/);
  assert.notEqual(encryptIdentifier(value), ciphertext, "encryption should use a fresh random IV");
});

test("driver identifier decryption rejects tampered ciphertext", () => {
  const ciphertext = encryptIdentifier("NID-001");
  const pieces = ciphertext.split(":");
  pieces[4] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decryptIdentifier(pieces.join(":")), /Unsupported state|unable to authenticate|Invalid encrypted/i);
});

test("driver identifier crypto rejects missing or malformed key material", () => {
  const previous = process.env.DRIVER_INFO_HMAC_KEY;
  process.env.DRIVER_INFO_HMAC_KEY = "short";
  assert.throws(() => identifierDigest("NID-001"), /64 hexadecimal characters/);
  process.env.DRIVER_INFO_HMAC_KEY = previous;
});

test("driver identifier crypto rejects identical encryption and HMAC keys", () => {
  const previous = process.env.DRIVER_INFO_HMAC_KEY;
  process.env.DRIVER_INFO_HMAC_KEY = process.env.DRIVER_INFO_ENCRYPTION_KEY;
  assert.throws(() => encryptIdentifier("NID-001"), /must be different/);
  assert.throws(() => identifierDigest("NID-001"), /must be different/);
  process.env.DRIVER_INFO_HMAC_KEY = previous;
});
