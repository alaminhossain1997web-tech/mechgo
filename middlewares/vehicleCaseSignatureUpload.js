const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const uploadDir = path.resolve(__dirname, "../uploads/vehicle-cases");
fs.mkdirSync(uploadDir, { recursive: true });
const extensions = new Map([["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/webp", ".webp"]]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadDir),
    filename: (_req, file, callback) => callback(null, `${Date.now()}-${crypto.randomUUID()}${extensions.get(file.mimetype) || ""}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => callback(null, extensions.has(file.mimetype)),
}).single("adminSignature");

const signatures = {
  "image/jpeg": (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  "image/png": (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/webp": (buffer) => buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP",
};

module.exports = (req, res, next) => upload(req, res, async (error) => {
  if (error) return res.status(400).json({ success: false, message: "Invalid admin signature upload." });
  if (!req.file) return res.status(400).json({ success: false, message: "Admin signature image is required." });
  try {
    const handle = await fs.promises.open(req.file.path, "r");
    const buffer = Buffer.alloc(12);
    try { await handle.read(buffer, 0, buffer.length, 0); } finally { await handle.close(); }
    if (!signatures[req.file.mimetype]?.(buffer)) throw new Error("Invalid signature image.");
    return next();
  } catch {
    await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ success: false, message: "Invalid admin signature image." });
  }
});
