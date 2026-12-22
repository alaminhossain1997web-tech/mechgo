const mongoose = require("mongoose");

const vehicleCaseSchema = new mongoose.Schema(
  {
    driverInformationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DriverInformation",
      required: true,
      immutable: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    registrationNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      immutable: true,
    },
    caseReason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
      immutable: true,
    },
    fineAmount: { type: Number, required: true, min: 0.01, immutable: true },
    paymentDeadline: { type: Date, required: true, immutable: true },
    issueDate: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
    locationName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
      immutable: true,
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    adminName: { type: String, required: true, trim: true, immutable: true },
    adminSignature: { type: String, required: true, immutable: true },
    status: {
      type: String,
      enum: ["Unpaid", "Paid", "Overdue"],
      default: "Unpaid",
    },
  },
  { timestamps: true },
);

vehicleCaseSchema.index({ ownerUserId: 1, issueDate: -1 });
vehicleCaseSchema.index({ registrationNumber: 1, issueDate: -1 });

module.exports = mongoose.model("VehicleCase", vehicleCaseSchema);
