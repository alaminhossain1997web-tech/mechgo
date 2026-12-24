const { OAuth2Client } = require("google-auth-library");
const { generateAccessToken } = require("../../helpers/utils");
const { requiredEnv } = require("../../config/env");
const userSchema = require("../../models/authSchema/userSchema");
const tecnicianSchema = require("../../models/tecnicianSchema/tecnicianSchema");

const googleAuthController = async (req, res) => {
  try {
    const { credential } = req.body || {};
    if (typeof credential !== "string" || !credential.trim()) {
      return res.status(400).json({ success: false, message: "Google credential is required" });
    }

    const clientId = requiredEnv("GOOGLE_CLIENT_ID");
    const client = new OAuth2Client(clientId);
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ success: false, message: "Invalid or expired Google credential" });
    }

    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      return res.status(401).json({ success: false, message: "Google account email must be verified" });
    }

    const googleId = payload.sub;
    const email = payload.email.trim().toLowerCase();
    const profile = {
      name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : email,
      profilePicture: typeof payload.picture === "string" ? payload.picture : null,
    };

    let user = await userSchema.findOne({ googleId });
    if (!user) {
      user = await userSchema.findOne({ email });
      if (user) {
        if (user.googleId && user.googleId !== googleId) {
          return res.status(409).json({ success: false, message: "This email is linked to another Google account" });
        }
        try {
          // The conditional update prevents two different Google accounts from
          // racing to claim the same existing email account.
          const linkedUser = await userSchema.findOneAndUpdate(
            {
              _id: user._id,
              $or: [
                { googleId: { $exists: false } },
                { googleId: null },
                { googleId },
              ],
            },
            { $set: { googleId, emailVerified: true } },
            { new: true, runValidators: true },
          );
          if (!linkedUser) {
            return res.status(409).json({ success: false, message: "This email is linked to another Google account" });
          }
          user = linkedUser;
        } catch (error) {
          if (error.code === 11000) {
            return res.status(409).json({ success: false, message: "Google account could not be linked to this email" });
          }
          throw error;
        }
      } else {
        try {
          user = await userSchema.create({
            name: profile.name,
            email,
            googleId,
            profilePicture: profile.profilePicture,
            emailVerified: true,
            role: "Rider",
          });
        } catch (error) {
          // A concurrent request may have created this email or linked this Google ID.
          if (error.code !== 11000) throw error;
          user = await userSchema.findOne({ $or: [{ googleId }, { email }] });
          if (!user) throw error;
          if (user.googleId && user.googleId !== googleId) {
            return res.status(409).json({ success: false, message: "This email is linked to another Google account" });
          }
          if (!user.googleId) {
            user = await userSchema.findOneAndUpdate(
              {
                _id: user._id,
                $or: [
                  { googleId: { $exists: false } },
                  { googleId: null },
                  { googleId },
                ],
              },
              { $set: { googleId, emailVerified: true } },
              { new: true, runValidators: true },
            );
            if (!user) {
              return res.status(409).json({ success: false, message: "This email is linked to another Google account" });
            }
          }
        }
      }
    }

    let technicianProfile = false;
    if (user.role === "Technician") {
      technicianProfile = !!(await tecnicianSchema.findOne({ userId: user._id }));
    }

    const token = generateAccessToken(user);
    const isHttpsRequest = req.secure || req.get("x-forwarded-proto") === "https";
    res.cookie("accessToken", token, {
      httpOnly: true,
      secure: isHttpsRequest,
      sameSite: isHttpsRequest ? "none" : "lax",
      path: "/",
    });

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: { id: user._id, name: user.name, email: user.email, role: user.role },
        accessToken: token,
        technicianProfile,
      },
    });
  } catch (error) {
    // Avoid logging tokens, provider payloads, or database authentication details.
    console.error("Google authentication failed");
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

module.exports = googleAuthController;
