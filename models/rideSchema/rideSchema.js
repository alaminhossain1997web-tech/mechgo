const mongoose = require("mongoose");

const pointSchema = new mongoose.Schema({
  type: { type: String, enum: ["Point"], default: "Point", required: true },
  coordinates: {
    type: [Number],
    required: true,
    validate: {
      validator: (coordinates) => Array.isArray(coordinates) && coordinates.length === 2 &&
        coordinates.every(Number.isFinite) && coordinates[0] >= -180 && coordinates[0] <= 180 &&
        coordinates[1] >= -90 && coordinates[1] <= 90,
      message: "Invalid longitude or latitude.",
    },
  },
}, { _id: false });

const ratingSchema = new mongoose.Schema({
  from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  review: { type: String, trim: true, maxlength: 1000, default: "" },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const rideSchema = new mongoose.Schema({
  passenger: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  rider: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  pickupLocation: { type: pointSchema, required: true },
  destinationLocation: { type: pointSchema, required: true },
  pickupAddress: { type: String, required: true, trim: true, maxlength: 500 },
  destinationAddress: { type: String, required: true, trim: true, maxlength: 500 },
  estimatedDistance: { type: Number, required: true, min: 0 },
  estimatedDuration: { type: Number, required: true, min: 0 },
  estimatedFare: { type: Number, required: true, min: 0 },
  estimateType: { type: String, enum: ["straight_line"], default: "straight_line" },
  finalDistance: { type: Number, min: 0, default: null },
  finalDuration: { type: Number, min: 0, default: null },
  finalFare: { type: Number, min: 0, default: null },
  status: { type: String, enum: ["searching", "accepted", "arriving", "arrived", "started", "completed", "cancelled"], default: "searching", index: true },
  paymentMethod: { type: String, enum: ["cash", "bkash"], default: "cash" },
  paymentStatus: { type: String, enum: ["unpaid", "pending", "paid", "failed"], default: "unpaid" },
  requestedAt: { type: Date, default: Date.now },
  acceptedAt: { type: Date, default: null },
  arrivingAt: { type: Date, default: null },
  arrivedAt: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  cancellationReason: { type: String, trim: true, maxlength: 500, default: null },
  notifiedRiders: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  rejectedRiders: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  ratings: { type: [ratingSchema], default: [] },
}, { timestamps: true });

rideSchema.index({ pickupLocation: "2dsphere" });
rideSchema.index({ passenger: 1, requestedAt: -1 });
rideSchema.index({ rider: 1, status: 1 });
rideSchema.index({ notifiedRiders: 1, status: 1 });

module.exports = mongoose.model("Ride", rideSchema);
