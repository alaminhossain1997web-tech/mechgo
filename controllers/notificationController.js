const Notification = require("../models/notificationSchema/notificationSchema");

exports.listMine = async (req, res) => {
  if (req.user?.role !== "Rider") return res.status(403).json({ success: false, message: "Rider account required." });
  try {
    const notifications = await Notification.find({ ownerUserId: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
    return res.status(200).json({ success: true, data: notifications });
  } catch { return res.status(500).json({ success: false, message: "Failed to retrieve notifications." }); }
};
