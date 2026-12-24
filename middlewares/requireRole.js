const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: "Unauthorized request" });
  }
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: "Access denied for this account role." });
  }
  return next();
};

module.exports = requireRole;
