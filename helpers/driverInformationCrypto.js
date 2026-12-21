const crypto = require("crypto");

const CIPHERTEXT_PREFIX = "enc:v1:";

const readKey = (name) => {
  const value = process.env[name];
  if (!value || !/^[a-f\d]{64}$/i.test(value)) {
    throw new Error(`${name} must be set to exactly 64 hexadecimal characters (32 bytes).`);
  }
  return Buffer.from(value, "hex");
};

const readDistinctKeys = () => {
  const encryptionKey = readKey("DRIVER_INFO_ENCRYPTION_KEY");
  const hmacKey = readKey("DRIVER_INFO_HMAC_KEY");
  if (encryptionKey.equals(hmacKey)) {
    throw new Error("DRIVER_INFO_ENCRYPTION_KEY and DRIVER_INFO_HMAC_KEY must be different.");
  }
  return { encryptionKey, hmacKey };
};

const normalizeIdentifier = (value) => {
  if (typeof value !== "string" || !value.trim()) throw new Error("Identifier must be a non-empty string.");
  return value.trim().toUpperCase();
};

const encryptIdentifier = (value) => {
  const { encryptionKey } = readDistinctKeys();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(normalizeIdentifier(value), "utf8"), cipher.final()]);
  return `${CIPHERTEXT_PREFIX}${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
};

const decryptIdentifier = (value) => {
  if (typeof value !== "string" || !value.startsWith(CIPHERTEXT_PREFIX)) throw new Error("Value is not a supported encrypted identifier.");
  const parts = value.slice(CIPHERTEXT_PREFIX.length).split(":");
  if (parts.length !== 3) throw new Error("Encrypted identifier has an invalid format.");
  const [ivText, tagText, ciphertextText] = parts;
  const { encryptionKey } = readDistinctKeys();
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, "base64url")), decipher.final()]).toString("utf8");
};

const identifierDigest = (value) => {
  const { hmacKey } = readDistinctKeys();
  return crypto
    .createHmac("sha256", hmacKey)
    .update(normalizeIdentifier(value), "utf8")
    .digest("hex");
};

const isEncryptedIdentifier = (value) => typeof value === "string" && value.startsWith(CIPHERTEXT_PREFIX);

module.exports = { encryptIdentifier, decryptIdentifier, identifierDigest, isEncryptedIdentifier, normalizeIdentifier };
