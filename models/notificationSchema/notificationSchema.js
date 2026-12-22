const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, required: true, enum: ["vehicle_case_issued"] },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    data: {
      caseId: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleCase", required: true },
      registrationNumber: { type: String, required: true },
      fineAmount: { type: Number, required: true },
    },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

notificationSchema.index({ ownerUserId: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
