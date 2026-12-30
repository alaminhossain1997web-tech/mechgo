const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const rideLocationSchema = new mongoose.Schema({
  type: { type: String, enum: ["Point"], default: "Point" },
  coordinates: {
    type: [Number],
    validate: {
      validator: (coordinates) => Array.isArray(coordinates) && coordinates.length === 2 &&
        coordinates.every(Number.isFinite) && coordinates[0] >= -180 && coordinates[0] <= 180 &&
        coordinates[1] >= -90 && coordinates[1] <= 90,
      message: "Invalid longitude or latitude.",
    },
  },
}, { _id: false });

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },

    googleId: {
      type: String,
      sparse: true,
      unique: true,
    },

    profilePicture: {
      type: String,
      default: null,
    },

    emailVerified: {
      type: Boolean,
      default: false,
    },

    password: {
      type: String,
      required: false,
    },

    role: {
      type: String,
      required: true,
      enum: ["User", "Rider", "Technician", "PumpOwner", "admin"],
      default: "User",
    },
    rideOnline: { type: Boolean, default: false },
    rideAvailable: { type: Boolean, default: false },
    // Current Rider position for nearby discovery; overwritten on each update.
    rideLocation: { type: rideLocationSchema, default: undefined },
    rideLocationUpdatedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ rideLocation: "2dsphere" }, { sparse: true });

// Password hash
userSchema.pre("save", async function () {
  if (!this.isModified("password")) {
    return;
  }

  if (!this.password) return;

  const salt = await bcrypt.genSalt(10);

  this.password = await bcrypt.hash(this.password, salt);
});

module.exports = mongoose.model("User", userSchema);
