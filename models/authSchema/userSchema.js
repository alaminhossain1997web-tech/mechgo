const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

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
  },
  {
    timestamps: true,
  }
);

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
