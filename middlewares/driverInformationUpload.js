const fs = require("fs");
const path = require("path");
const multer = require("multer");

const uploadDir = path.resolve(__dirname, "../uploads/driver-information");
fs.mkdirSync(uploadDir, { recursive: true });

const allowedTypes = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["application/pdf", ".pdf"],
]);

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDir),
  filename: (_req, file, callback) => callback(null, `${Date.now()}-${require("crypto").randomUUID()}${allowedTypes.get(file.mimetype) || ""}`),
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, callback) => {
    const imageType = ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype);
    if (!allowedTypes.has(file.mimetype) || (["profilePhoto", "licenceImage"].includes(file.fieldname) && !imageType)) {
      return callback(new Error("Profile photos and licence images must be JPEG, PNG or WebP. Other documents may also be PDF. Maximum size is 5 MB."));
    }
    return callback(null, true);
  },
}).fields([
  { name: "profilePhoto", maxCount: 1 },
  { name: "licenceImage", maxCount: 1 },
  { name: "registrationCertificate", maxCount: 1 },
  { name: "taxToken", maxCount: 1 },
  { name: "fitnessCertificate", maxCount: 1 },
]);

const signatures = {
  "image/jpeg": (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  "image/png": (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/webp": (buffer) => buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP",
  "application/pdf": (buffer) => buffer.toString("ascii", 0, 5) === "%PDF-",
};

module.exports = (req, res, next) => upload(req, res, async (error) => {
  if (error) return res.status(400).json({ success: false, message: error.message || "Invalid uploaded file." });
  const files = Object.values(req.files || {}).flat();
  try {
    for (const file of files) {
      const buffer = Buffer.alloc(12);
      const handle = await fs.promises.open(file.path, "r");
      try { await handle.read(buffer, 0, buffer.length, 0); } finally { await handle.close(); }
      if (!signatures[file.mimetype](buffer)) throw new Error(`Uploaded file content does not match its declared type (${file.fieldname}).`);
    }
    return next();
  } catch (validationError) {
    await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
    return res.status(400).json({ success: false, message: validationError.message || "Invalid uploaded file." });
  }
});
