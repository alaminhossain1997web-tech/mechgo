const fs = require("fs/promises");
const path = require("path");
const mongoose = require("mongoose");
const User = require("../models/authSchema/userSchema");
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

const adminRecord = (record) => publicProfile(record);

exports.adminList = async (req, res) => {
  try {
    const { status } = req.query;
    if (status !== undefined && !["pending", "approved", "rejected"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid approval status." });
    }
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ success: false, message: "Page must be positive and limit must be from 1 to 100." });
    }
    // Treat pre-approval records without the new field as pending until reviewed.
    const filter = status === "pending"
      ? { $or: [{ verificationStatus: "pending" }, { verificationStatus: { $exists: false } }] }
      : status ? { verificationStatus: status } : {};
    const [records, total] = await Promise.all([
      DriverInformation.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      DriverInformation.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: records.map(adminRecord),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (_error) {
    return res.status(500).json({ success: false, message: "Failed to retrieve Driver Information." });
  }
};

exports.adminGetById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid Driver Information ID." });
    }
    const record = await DriverInformation.findById(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: "Driver Information not found." });
    return res.status(200).json({ success: true, data: adminRecord(record) });
  } catch (_error) {
    return res.status(500).json({ success: false, message: "Failed to retrieve Driver Information." });
  }
};

exports.adminApprove = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid Driver Information ID." });
    }
    const record = await DriverInformation.findByIdAndUpdate(
      req.params.id,
      { $set: { verificationStatus: "approved", reviewedBy: req.user._id, reviewedAt: new Date(), rejectionReason: null } },
      { new: true, runValidators: true },
    );
    if (!record) return res.status(404).json({ success: false, message: "Driver Information not found." });
    return res.status(200).json({ success: true, message: "Driver Information approved.", data: adminRecord(record) });
  } catch (_error) {
    return res.status(500).json({ success: false, message: "Failed to approve Driver Information." });
  }
};

exports.adminReject = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid Driver Information ID." });
    }
    const rejectionReason = typeof req.body?.rejectionReason === "string" ? req.body.rejectionReason.trim() : "";
    if (!rejectionReason) return res.status(400).json({ success: false, message: "A rejection reason is required." });
    if (rejectionReason.length > 1000) return res.status(400).json({ success: false, message: "Rejection reason cannot exceed 1000 characters." });
    const record = await DriverInformation.findByIdAndUpdate(
      req.params.id,
      { $set: { verificationStatus: "rejected", reviewedBy: req.user._id, reviewedAt: new Date(), rejectionReason } },
      { new: true, runValidators: true },
    );
    if (!record) return res.status(404).json({ success: false, message: "Driver Information not found." });
    await User.updateOne({ _id: record.userId, role: "Rider" }, { $set: { rideOnline: false, rideAvailable: false } });
    return res.status(200).json({ success: true, message: "Driver Information rejected.", data: adminRecord(record) });
  } catch (_error) {
    return res.status(500).json({ success: false, message: "Failed to reject Driver Information." });
  }
};

exports.create = async (req, res) => {
  const files = uploaded(req);
  try {
    if (req.user?.role !== "Rider") {
      await removeFiles(files);
      return res.status(403).json({ success: false, message: "Rider account required." });
    }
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
      verificationStatus: "pending",
      reviewedBy: null,
      reviewedAt: null,
      rejectionReason: null,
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
    if (req.user?.role !== "Rider") {
      await removeFiles(files);
      return res.status(403).json({ success: false, message: "Rider account required." });
    }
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
    record.verificationStatus = "pending";
    record.reviewedBy = null;
    record.reviewedAt = null;
    record.rejectionReason = null;
    for (const key of fileFields) {
      const newPath = filePath(req, key);
      if (newPath) {
        if (record[key])
          oldFiles.push(path.resolve(__dirname, "../", record[key]));
        record[key] = newPath;
      }
    }
    await record.save();
    await User.updateOne({ _id: req.user._id, role: "Rider" }, { $set: { rideOnline: false, rideAvailable: false } });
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
