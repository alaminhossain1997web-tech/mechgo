const fs = require("fs/promises");
const path = require("path");
const mongoose = require("mongoose");
const DriverInformation = require("../models/driverInformationSchema/driverInformationSchema");
const User = require("../models/authSchema/userSchema");
const VehicleCase = require("../models/vehicleCaseSchema/vehicleCaseSchema");
const Notification = require("../models/notificationSchema/notificationSchema");
const {
  decryptIdentifier,
  isEncryptedIdentifier,
} = require("../helpers/driverInformationCrypto");
const { getIO } = require("../config/socket");

const cleanRegistration = (value) =>
  typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").toUpperCase()
    : "";
const validRegistration = (value) =>
  /^[\p{L}\p{N}][\p{L}\p{N} -]{2,24}$/u.test(value);
const signaturePath = (file) =>
  path.relative(path.resolve(__dirname, "../"), file.path).replace(/\\/g, "/");
const removeSignature = (req) =>
  req.file ? fs.unlink(req.file.path).catch(() => {}) : Promise.resolve();
const safeCase = (record) => (record.toObject ? record.toObject() : record);

exports.searchVehicle = async (req, res) => {
  const registrationNumber = cleanRegistration(req.query.registrationNumber);
  if (!validRegistration(registrationNumber))
    return res
      .status(400)
      .json({
        success: false,
        message: "A valid exact registrationNumber is required.",
      });
  try {
    const driver = await DriverInformation.findOne({
      registrationNumber,
    }).select(
      "+nidNumber +licenceNumber +nidNumberDigest +licenceNumberDigest",
    );
    if (!driver)
      return res
        .status(404)
        .json({ success: false, message: "Vehicle not found." });
    const owner = await User.findById(driver.userId).select("name role");
    if (!owner || owner.role !== "Rider")
      return res
        .status(404)
        .json({ success: false, message: "Vehicle owner account not found." });
    if (
      !isEncryptedIdentifier(driver.nidNumber) ||
      !isEncryptedIdentifier(driver.licenceNumber)
    ) {
      return res
        .status(503)
        .json({
          success: false,
          message: "Vehicle identifiers are not available safely.",
        });
    }
    let nidNumber;
    let licenceNumber;
    try {
      nidNumber = decryptIdentifier(driver.nidNumber);
      licenceNumber = decryptIdentifier(driver.licenceNumber);
    } catch {
      return res
        .status(503)
        .json({
          success: false,
          message: "Vehicle identifiers are not available safely.",
        });
    }
    return res.status(200).json({
      success: true,
      data: {
        driverInformationId: driver._id,
        ownerUserId: owner._id,
        owner: { name: owner.name, role: owner.role },
        fullName: driver.fullName,
        mobileNumber: driver.mobileNumber,
        address: driver.address,
        profilePhoto: driver.profilePhoto,
        nidNumber,
        vehicle: {
          vehicleType: driver.vehicleType,
          registrationNumber: driver.registrationNumber,
          brand: driver.brand,
          model: driver.model,
          color: driver.color,
        },
        licence: {
          licenceNumber,
          licenceType: driver.licenceType,
          licenceImage: driver.licenceImage,
        },
        documents: {
          registrationCertificate: driver.registrationCertificate,
          taxToken: driver.taxToken,
          fitnessCertificate: driver.fitnessCertificate,
        },
      },
    });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to search vehicle." });
  }
};

exports.createCase = async (req, res) => {
  const {
    driverInformationId,
    registrationNumber,
    caseReason,
    fineAmount,
    paymentDeadline,
    locationName,
  } = req.body || {};
  const normalizedRegistration = cleanRegistration(registrationNumber);
  const amountText =
    typeof fineAmount === "number" ? String(fineAmount) : fineAmount;
  const amount = Number(amountText);
  const deadline = new Date(paymentDeadline);
  const now = new Date();
  const adminName =
    typeof req.user?.name === "string" ? req.user.name.trim() : "";

  if (
    !mongoose.isValidObjectId(driverInformationId) ||
    !validRegistration(normalizedRegistration) ||
    typeof caseReason !== "string" ||
    !caseReason.trim() ||
    caseReason.trim().length > 2000 ||
    typeof amountText !== "string" ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amountText) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !paymentDeadline ||
    Number.isNaN(deadline.getTime()) ||
    deadline <= now ||
    typeof locationName !== "string" ||
    !locationName.trim() ||
    locationName.trim().length > 300 ||
    !adminName
  ) {
    await removeSignature(req);
    return res
      .status(400)
      .json({
        success: false,
        message:
          "Valid vehicle, reason, positive fine amount, future payment deadline, location and signature are required.",
      });
  }

  let createdCase;
  try {
    const driver = await DriverInformation.findOne({
      _id: driverInformationId,
      registrationNumber: normalizedRegistration,
    }).select("userId registrationNumber");
    if (!driver) {
      await removeSignature(req);
      return res
        .status(404)
        .json({
          success: false,
          message:
            "Vehicle record does not match the submitted registration number.",
        });
    }
    const owner = await User.findById(driver.userId).select("_id role");
    if (!owner || owner.role !== "Rider") {
      await removeSignature(req);
      return res
        .status(409)
        .json({
          success: false,
          message: "Vehicle does not have a valid Rider owner.",
        });
    }

    createdCase = await VehicleCase.create({
      driverInformationId: driver._id,
      ownerUserId: owner._id,
      registrationNumber: driver.registrationNumber,
      caseReason: caseReason.trim(),
      fineAmount: amount,
      paymentDeadline: deadline,
      issueDate: now,
      locationName: locationName.trim(),
      adminId: req.user._id,
      adminName,
      adminSignature: signaturePath(req.file),
      status: "Unpaid",
    });

    const notification = await Notification.create({
      ownerUserId: owner._id,
      type: "vehicle_case_issued",
      title: "Vehicle fine issued",
      message: `A fine of BDT ${amount.toFixed(2)} was issued for vehicle ${driver.registrationNumber}.`,
      data: {
        caseId: createdCase._id,
        registrationNumber: driver.registrationNumber,
        fineAmount: amount,
      },
    });
    const notificationPayload = {
      _id: notification._id.toString(),
      type: notification.type,
      title: notification.title,
      message: notification.message,
      data: {
        caseId: createdCase._id.toString(),
        registrationNumber: driver.registrationNumber,
        fineAmount: amount,
      },
      createdAt: notification.createdAt,
    };
    try {
      getIO()
        ?.to(`rider:${owner._id}`)
        .emit("notification:new", notificationPayload);
    } catch {}

    return res
      .status(201)
      .json({
        success: true,
        message: "Vehicle case issued successfully.",
        data: safeCase(createdCase),
      });
  } catch {
    if (createdCase)
      await VehicleCase.deleteOne({ _id: createdCase._id }).catch(() => {});
    await removeSignature(req);
    return res
      .status(500)
      .json({ success: false, message: "Failed to issue vehicle case." });
  }
};

exports.listCases = async (req, res) => {
  const filter = {};
  if (req.query.registrationNumber !== undefined) {
    const registrationNumber = cleanRegistration(req.query.registrationNumber);
    if (!validRegistration(registrationNumber))
      return res
        .status(400)
        .json({ success: false, message: "Invalid registrationNumber." });
    filter.registrationNumber = registrationNumber;
  }
  if (req.query.status !== undefined) {
    if (!["Unpaid", "Paid", "Overdue"].includes(req.query.status))
      return res
        .status(400)
        .json({ success: false, message: "Invalid case status." });
    filter.status = req.query.status;
  }
  try {
    const cases = await VehicleCase.find(filter)
      .sort({ issueDate: -1 })
      .limit(100)
      .lean();
    return res.status(200).json({ success: true, data: cases });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to retrieve vehicle cases." });
  }
};

exports.getCase = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.caseId))
    return res
      .status(400)
      .json({ success: false, message: "Invalid case ID." });
  try {
    const record = await VehicleCase.findById(req.params.caseId).lean();
    return record
      ? res.status(200).json({ success: true, data: record })
      : res
          .status(404)
          .json({ success: false, message: "Vehicle case not found." });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to retrieve vehicle case." });
  }
};

exports.getSignature = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.caseId))
    return res
      .status(400)
      .json({ success: false, message: "Invalid case ID." });
  try {
    const record = await VehicleCase.findById(req.params.caseId)
      .select("ownerUserId adminSignature")
      .lean();
    if (!record)
      return res
        .status(404)
        .json({ success: false, message: "Vehicle case not found." });

    const isAdmin = req.user?.role === "admin";
    const isOwnerRider =
      req.user?.role === "Rider" &&
      record.ownerUserId.toString() === req.user._id.toString();
    if (!isAdmin && !isOwnerRider)
      return res.status(403).json({ success: false, message: "Access denied." });

    const relativePath = record.adminSignature;
    if (
      typeof relativePath !== "string" ||
      !/^uploads\/vehicle-cases\/[\w.-]+\.(?:jpg|png|webp)$/i.test(relativePath)
    )
      return res
        .status(404)
        .json({ success: false, message: "Signature image not found." });
    const uploadRoot = path.resolve(__dirname, "../uploads/vehicle-cases");
    const filePath = path.resolve(__dirname, "../", relativePath);
    if (!filePath.startsWith(`${uploadRoot}${path.sep}`))
      return res
        .status(404)
        .json({ success: false, message: "Signature image not found." });

    return res.sendFile(
      filePath,
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
      (error) => {
        if (error && !res.headersSent)
          res.status(404).json({ success: false, message: "Signature image not found." });
      },
    );
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to retrieve signature image." });
  }
};

exports.listMyCases = async (req, res) => {
  try {
    const cases = await VehicleCase.find({ ownerUserId: req.user._id })
      .sort({ issueDate: -1 })
      .limit(100)
      .lean();
    return res.status(200).json({ success: true, data: cases });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to retrieve vehicle cases." });
  }
};
