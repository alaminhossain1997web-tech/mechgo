const numberFromEnv = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};

const getRideFareConfig = () => ({
  baseFare: numberFromEnv("RIDE_BASE_FARE", 40),
  perKm: numberFromEnv("RIDE_FARE_PER_KM", 20),
  averageSpeedKmh: Math.max(1, numberFromEnv("RIDE_AVG_SPEED_KMH", 60)),
});

module.exports = { getRideFareConfig };
