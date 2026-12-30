const mongoose = require("mongoose");
const {
  isEncryptedIdentifier,
} = require("../../helpers/driverInformationCrypto");

const driverInformationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    verificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, maxlength: 1000, default: null },
    fullName: { type: String, required: true, trim: true },
    mobileNumber: { type: String, required: true, trim: true },
    nidNumber: {
      type: String,
      required: true,
      select: false,
      validate: {
        validator: isEncryptedIdentifier,
        message: "NID must be encrypted before storage.",
      },
    },
    nidNumberDigest: { type: String, required: true, select: false },
    address: { type: String, required: true, trim: true },
    profilePhoto: { type: String, default: null },
    vehicleType: {
      type: String,
      enum: ["Bike", "Car", "CNG", "Bus", "Truck", "Other"],
      default: "Other",
    },
    registrationNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      unique: true,
    },
    brand: { type: String, trim: true, default: "" },
    model: { type: String, trim: true, default: "" },
    color: { type: String, trim: true, default: "" },
    licenceNumber: {
      type: String,
      required: true,
      select: false,
      validate: {
        validator: isEncryptedIdentifier,
        message: "Licence number must be encrypted before storage.",
      },
    },
    licenceNumberDigest: { type: String, required: true, select: false },
    licenceType: {
      type: String,
      enum: ["Professional", "Non-Professional"],
      required: true,
    },
    licenceImage: { type: String, required: true },
    registrationCertificate: { type: String, default: null },
    taxToken: { type: String, default: null },
    fitnessCertificate: { type: String, default: null },
  },
  { timestamps: true },
);

driverInformationSchema.index(
  { nidNumberDigest: 1 },
  { unique: true, sparse: true },
);
driverInformationSchema.index(
  { licenceNumberDigest: 1 },
  { unique: true, sparse: true },
);

module.exports = mongoose.model("DriverInformation", driverInformationSchema);
