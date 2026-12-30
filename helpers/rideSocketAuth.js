const canRideParticipantJoin = (ride, user) =>
  (user.role === "User" || user.role === "Rider") &&
  (String(ride.passenger) === user.id || (user.role === "Rider" && String(ride.rider) === user.id));

const canPublishRideRole = (ride, user, role) => {
  if (role === "user") return (user.role === "User" || user.role === "Rider") && String(ride.passenger) === user.id;
  if (role === "rider") return user.role === "Rider" && String(ride.rider) === user.id;
  return false;
};

module.exports = { canRideParticipantJoin, canPublishRideRole };
