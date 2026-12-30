const mongoose = require("mongoose");
const Ride = require("../models/rideSchema/rideSchema");
const { connectRedis } = require("./redis");
const { ACTIVE_RIDE_STATUSES, validCoordinate, saveRideLocation } = require("../helpers/rideUtils");
const { canRideParticipantJoin, canPublishRideRole } = require("../helpers/rideSocketAuth");

const reject = (socket, ack, code, message) => {
  const error = { code, message };
  if (typeof ack === "function") ack({ success: false, error });
  socket.emit("ride:location:error", error);
};

const registerRideSocket = (io, socket) => {
  socket.join(`ride:account:${socket.data.user.id}`);

  socket.on("ride:join", async (payload, ack) => {
    const rideId = payload?.rideId;
    if (!mongoose.isValidObjectId(rideId)) return reject(socket, ack, "INVALID_RIDE_ID", "Invalid ride ID.");
    try {
      const ride = await Ride.findById(rideId).select("passenger rider status");
      if (!ride || !ACTIVE_RIDE_STATUSES.includes(ride.status) || !canRideParticipantJoin(ride, socket.data.user)) {
        return reject(socket, ack, "FORBIDDEN", "Only active ride participants can join this room.");
      }
      socket.join(`ride:${ride._id}`);
      if (typeof ack === "function") ack({ success: true, data: { rideId: String(ride._id) } });
    } catch (error) {
      console.error("RIDE SOCKET JOIN ERROR:", error);
      reject(socket, ack, "RIDE_UNAVAILABLE", "Ride room is temporarily unavailable.");
    }
  });

  socket.on("ride:location:update", async (payload, ack) => {
    const { rideId, role, latitude, longitude } = payload || {};
    if (!mongoose.isValidObjectId(rideId)) return reject(socket, ack, "INVALID_RIDE_ID", "Invalid ride ID.");
    if (!["user", "rider"].includes(role) || !validCoordinate({ latitude, longitude })) {
      return reject(socket, ack, "INVALID_LOCATION", "Role and coordinates are invalid.");
    }
    try {
      const ride = await Ride.findById(rideId).select("passenger rider status");
      if (!ride || !ACTIVE_RIDE_STATUSES.includes(ride.status)) {
        return reject(socket, ack, "RIDE_INACTIVE", "Ride location updates are closed.");
      }
      if (!canPublishRideRole(ride, socket.data.user, role)) {
        return reject(socket, ack, "FORBIDDEN", "You may publish only your own ride location.");
      }
      const redis = await connectRedis();
      if (!redis) return reject(socket, ack, "LOCATION_STORE_UNAVAILABLE", "Live location is temporarily unavailable.");
      await saveRideLocation(redis, rideId, role, latitude, longitude);
      const location = { rideId: String(rideId), role, latitude, longitude };
      io.to(`ride:${rideId}`).except(socket.id).emit("ride:location:changed", location);
      if (typeof ack === "function") ack({ success: true, data: location });
    } catch (error) {
      console.error("RIDE SOCKET LOCATION ERROR:", error);
      reject(socket, ack, "LOCATION_UPDATE_FAILED", "Unable to update ride location.");
    }
  });
};

module.exports = { registerRideSocket };
