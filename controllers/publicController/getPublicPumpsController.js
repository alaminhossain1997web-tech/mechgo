const mongoose = require("mongoose");
const Pump = require("../../models/pumpSchema/pumpSchema");
const Area = require("../../models/Area/areaSchema");

const publicFields = "name slug description phone email address division district locationName areaIds location fuels fuelsUpdatedAt facilities isOpen avgRating reviewCount createdBy";
const publicSearchFields = "name slug description phone email address division district locationName areaIds location fuels fuelsUpdatedAt facilities isOpen avgRating reviewCount";

const getByArea = async (req, res) => {
  try {
    const { area, search, fuel, sort: sortBy = "name" } = req.query;
    let areaIds;
    if (area) {
      if (!mongoose.Types.ObjectId.isValid(area)) {
        return res.status(400).json({ success: false, message: "A valid area ID is required." });
      }
      areaIds = [area];
    } else if (typeof search === "string" && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const areas = await Area.find({
        isActive: true,
        $or: ["name", "nameBn", "slug", "division", "district", "upazila", "cityCorporation"].map((field) => ({
          [field]: { $regex: escaped, $options: "i" },
        })),
      }).select("_id").lean();
      areaIds = areas.map((item) => item._id);
    } else {
      return res.status(400).json({ success: false, message: "Provide a valid area ID or search term." });
    }
    const sortOptions = {
      name: { name: 1 },
      rating: { avgRating: -1, name: 1 },
      fuel_updated: { fuelsUpdatedAt: -1, name: 1 },
    };
    if (!Object.prototype.hasOwnProperty.call(sortOptions, sortBy)) {
      return res.status(400).json({ success: false, message: "Invalid pump sort option." });
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const filter = { areaIds: { $in: areaIds }, approvalStatus: "approved", isActive: true };
    if (req.query.isOpen !== undefined) {
      if (!["true", "false"].includes(req.query.isOpen)) {
        return res.status(400).json({ success: false, message: "isOpen must be true or false." });
      }
      if (req.query.isOpen === "true") filter.isOpen = true;
    }
    if (fuel?.trim()) filter.fuels = { $elemMatch: { type: fuel.trim(), available: true } };

    const [pumps, total] = await Promise.all([
      Pump.find(filter).select(publicSearchFields).populate("areaIds", "name slug division district upazila cityCorporation").sort(sortOptions[sortBy]).skip((page - 1) * limit).limit(limit).lean(),
      Pump.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, message: "Pumps retrieved successfully.", data: { pumps, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
  } catch (error) {
    console.error("GET PUMPS BY AREA ERROR:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve pumps." });
  }
};

const getOne = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid pump ID." });
    const pump = await Pump.findOne({ _id: id, approvalStatus: "approved", isActive: true })
      .select(publicFields)
      .populate("areaIds", "name slug division district upazila cityCorporation")
      .populate("createdBy", "name profilePicture")
      .lean();
    if (!pump) return res.status(404).json({ success: false, message: "Pump not found." });
    return res.status(200).json({ success: true, message: "Pump retrieved successfully.", data: pump });
  } catch (error) {
    console.error("GET PUBLIC PUMP ERROR:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve pump." });
  }
};

module.exports = { getByArea, getOne };
