const fs = require("fs/promises");
const path = require("path");
const DriverInformation = require("../models/driverInformationSchema/driverInformationSchema");
const {
  encryptIdentifier,
  decryptIdentifier,
  identifierDigest,
  isEncryptedIdentifier,
} = require("../helpers/driverInformationCrypto");

const fields = [
  "fullName",
  "mobileNumber",
  "nidNumber",
  "address",
  "vehicleType",
  "registrationNumber",
  "brand",
  "model",
  "color",
  "licenceNumber",
  "licenceType",
];
const fileFields = [
  "profilePhoto",
  "licenceImage",
  "registrationCertificate",
  "taxToken",
  "fitnessCertificate",
];
const normalize = (value) => (typeof value === "string" ? value.trim() : value);
const publicProfile = (record) => {
  const result = record.toObject();
  delete result.nidNumber;
  delete result.licenceNumber;
  delete result.nidNumberDigest;
  delete result.licenceNumberDigest;
  return result;
};
const ownProfile = (record) => ({
  ...publicProfile(record),
  nidNumber: decryptIdentifier(record.nidNumber),
  licenceNumber: decryptIdentifier(record.licenceNumber),
});
const removeFiles = async (files) =>
  Promise.all(
    (files || []).map((file) => fs.unlink(file.path).catch(() => {})),
  );
const uploaded = (req) => Object.values(req.files || {}).flat();
const filePath = (req, field) =>
  req.files?.[field]?.[0]
    ? path
        .relative(path.resolve(__dirname, "../"), req.files[field][0].path)
        .replace(/\\/g, "/")
    : undefined;
const duplicateResponse = (res, error) => {
  if (error?.code !== 11000) return false;
  const key = Object.keys(error.keyPattern || {})[0];
  const label =
    {
      nidNumberDigest: "NID number",
      licenceNumberDigest: "Licence number",
      userId: "Driver profile",
    }[key] ||
    key ||
    "Field";
  res
    .status(409)
    .json({ success: false, message: `${label} is already registered.` });
  return true;
};
const protectIdentifiers = (data) => {
  for (const key of ["nidNumber", "licenceNumber"]) {
    if (data[key] !== undefined) {
      const value = data[key];
      data[`${key}Digest`] = identifierDigest(value);
      data[key] = encryptIdentifier(value);
    }
  }
  return data;
};
const hasLegacyIdentifiers = (record) =>
  !isEncryptedIdentifier(record.nidNumber) ||
  !isEncryptedIdentifier(record.licenceNumber) ||
  !/^[a-f\d]{64}$/i.test(record.nidNumberDigest || "") ||
  !/^[a-f\d]{64}$/i.test(record.licenceNumberDigest || "");

exports.create = async (req, res) => {
  const files = uploaded(req);
  try {
    const data = {};
    for (const key of fields)
      if (req.body[key] !== undefined) data[key] = normalize(req.body[key]);
    for (const key of fileFields)
      if (filePath(req, key)) data[key] = filePath(req, key);
    const missing = [
      "fullName",
      "mobileNumber",
      "nidNumber",
      "address",
      "registrationNumber",
      "licenceNumber",
      "licenceType",
      "licenceImage",
    ].filter((key) => !data[key]);
    if (missing.length) {
      await removeFiles(files);
      return res
        .status(400)
        .json({
          success: false,
          message: `Required fields: ${missing.join(", ")}.`,
        });
    }
    const record = await DriverInformation.create({
      ...protectIdentifiers(data),
      userId: req.user._id,
    });
    return res
      .status(201)
      .json({
        success: true,
        message: "Driver information created successfully.",
        data: publicProfile(record),
      });
  } catch (error) {
    await removeFiles(files);
    if (duplicateResponse(res, error)) return;
    if (error.name === "ValidationError")
      return res.status(400).json({ success: false, message: error.message });
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to create driver information.",
      });
  }
};

exports.getMe = async (req, res) => {
  try {
    const record = await DriverInformation.findOne({
      userId: req.user._id,
    }).select(
      "+nidNumber +licenceNumber +nidNumberDigest +licenceNumberDigest",
    );
    if (!record)
      return res
        .status(404)
        .json({ success: false, message: "Driver information not found." });
    if (hasLegacyIdentifiers(record))
      return res
        .status(503)
        .json({
          success: false,
          message:
            "Driver profile encryption migration is required before this record can be accessed safely.",
        });
    let data;
    try {
      data = ownProfile(record);
    } catch (_error) {
      return res.status(503).json({
        success: false,
        message: "Driver profile identifiers could not be safely decrypted.",
      });
    }
    return res.status(200).json({ success: true, data });
  } catch (_error) {
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to retrieve driver information.",
      });
  }
};

exports.updateMe = async (req, res) => {
  const files = uploaded(req);
  try {
    const record = await DriverInformation.findOne({
      userId: req.user._id,
    }).select(
      "+nidNumber +licenceNumber +nidNumberDigest +licenceNumberDigest",
    );
    if (!record) {
      await removeFiles(files);
      return res
        .status(404)
        .json({ success: false, message: "Driver information not found." });
    }
    if (hasLegacyIdentifiers(record)) {
      await removeFiles(files);
      return res
        .status(503)
        .json({
          success: false,
          message:
            "Driver profile encryption migration is required before this record can be updated.",
        });
    }
    const oldFiles = [];
    for (const key of fields)
      if (req.body[key] !== undefined) record[key] = normalize(req.body[key]);
    const protectedUpdates = protectIdentifiers(
      Object.fromEntries(
        ["nidNumber", "licenceNumber"]
          .filter((key) => req.body[key] !== undefined)
          .map((key) => [key, normalize(req.body[key])]),
      ),
    );
    for (const [key, value] of Object.entries(protectedUpdates))
      record[key] = value;
    for (const key of fileFields) {
      const newPath = filePath(req, key);
      if (newPath) {
        if (record[key])
          oldFiles.push(path.resolve(__dirname, "../", record[key]));
        record[key] = newPath;
      }
    }
    await record.save();
    await Promise.all(oldFiles.map((file) => fs.unlink(file).catch(() => {})));
    return res
      .status(200)
      .json({
        success: true,
        message: "Driver information updated successfully.",
        data: publicProfile(record),
      });
  } catch (error) {
    await removeFiles(files);
    if (duplicateResponse(res, error)) return;
    if (error.name === "ValidationError")
      return res.status(400).json({ success: false, message: error.message });
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to update driver information.",
      });
  }
};

exports.deleteMe = async (req, res) => {
  try {
    const record = await DriverInformation.findOneAndDelete({
      userId: req.user._id,
    });
    if (!record)
      return res
        .status(404)
        .json({ success: false, message: "Driver information not found." });
    await Promise.all(
      fileFields.map((key) =>
        record[key]
          ? fs
              .unlink(path.resolve(__dirname, "../", record[key]))
              .catch(() => {})
          : null,
      ),
    );
    return res
      .status(200)
      .json({
        success: true,
        message: "Driver information deleted successfully.",
      });
  } catch (_error) {
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete driver information.",
      });
  }
};
