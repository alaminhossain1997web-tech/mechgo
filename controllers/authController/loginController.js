const bcrypt = require("bcrypt");

const { generateAccessToken } = require("../../helpers/utils");

const userSchema = require("../../models/authSchema/userSchema");

const tecnicianSchema = require("../../models/tecnicianSchema/tecnicianSchema");

const loginController = async (req, res) => {
  try {
    const errors = {};

    const { email, password } = req.body;

    // =========================
    // Validation
    // =========================

    if (!email || email.trim() === "") {
      errors.email = "Email is required";
    }

    if (!password || password.trim() === "") {
      errors.password = "Password is required";
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        success: false,
        message: errors,
      });
    }

    // =========================
    // Find User
    // =========================

    const user = await userSchema.findOne({
      email: email.trim().toLowerCase(),
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // =========================
    // Compare Password
    // =========================

    // Google-only accounts have no local password hash.
    const isPasswordMatch = user.password
      ? await bcrypt.compare(password, user.password)
      : false;

    if (!isPasswordMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // =========================
    // Technician Profile Check
    // =========================

    let technicianProfile = false;

    if (user.role === "Technician") {
      const existingTechnician = await tecnicianSchema.findOne({
        userId: user._id,
      });

      technicianProfile = !!existingTechnician;
    }

    // =========================
    // Generate JWT
    // =========================

    const token = generateAccessToken(user);

    // =========================
    // Set Cookie
    // =========================

    const isHttpsRequest =
      req.secure || req.get("x-forwarded-proto") === "https";

    res.cookie("accessToken", token, {
      httpOnly: true,
      secure: isHttpsRequest,
      // The deployed frontend and API are cross-site, so HTTPS requests need
      // a cross-site cookie regardless of NODE_ENV being configured.
      sameSite: isHttpsRequest ? "none" : "lax",
      path: "/",
    });

    // =========================
    // Response
    // =========================

    return res.status(200).json({
      success: true,
      message: "Login successful",

      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
        },

        accessToken: token,

        technicianProfile,
      },
    });

  } catch (error) {
    console.log("Login Controller Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message,
    });
  }
};

module.exports = loginController;
