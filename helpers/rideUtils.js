const EARTH_RADIUS_KM = 6371.0088;
const ACTIVE_RIDE_STATUSES = ["accepted", "arriving", "arrived", "started"];
const LOCATION_TTL_SECONDS = 10800;

const validCoordinate = (point) =>
  point && typeof point.latitude === "number" && Number.isFinite(point.latitude) &&
  point.latitude >= -90 && point.latitude <= 90 &&
  typeof point.longitude === "number" && Number.isFinite(point.longitude) &&
  point.longitude >= -180 && point.longitude <= 180;

const toGeoPoint = ({ latitude, longitude }) => ({ type: "Point", coordinates: [longitude, latitude] });
const fromGeoPoint = (point) => ({ latitude: point.coordinates[1], longitude: point.coordinates[0] });
const radians = (degrees) => degrees * Math.PI / 180;

const distanceKm = (a, b) => {
  const latDelta = radians(b.latitude - a.latitude);
  const lonDelta = radians(b.longitude - a.longitude);
  const firstLat = radians(a.latitude);
  const secondLat = radians(b.latitude);
  const value = Math.sin(latDelta / 2) ** 2 + Math.cos(firstLat) * Math.cos(secondLat) * Math.sin(lonDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, value)));
};

const estimateRide = (pickup, destination, config) => {
  const estimatedDistance = Number(distanceKm(pickup, destination).toFixed(2));
  const estimatedDuration = Math.max(1, Math.ceil(estimatedDistance / config.averageSpeedKmh * 60));
  const estimatedFare = Math.ceil(config.baseFare + estimatedDistance * config.perKm);
  return { estimatedDistance, estimatedDuration, estimatedFare, estimateType: "straight_line" };
};

const locationKey = (rideId, role) => `ride:location:${rideId}:${role}`;
const saveRideLocation = async (redis, rideId, role, latitude, longitude) => {
  const key = locationKey(rideId, role);
  await redis.hSet(key, { latitude: String(latitude), longitude: String(longitude) });
  await redis.expire(key, LOCATION_TTL_SECONDS);
};

module.exports = {
  ACTIVE_RIDE_STATUSES,
  LOCATION_TTL_SECONDS,
  validCoordinate,
  toGeoPoint,
  fromGeoPoint,
  distanceKm,
  estimateRide,
  locationKey,
  saveRideLocation,
};
