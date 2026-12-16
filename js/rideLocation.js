import { getDistanceToStop } from "./busService.js";

const MAX_AGE = 30_000;
const MAX_ACCURACY = 50;
const MAX_DISTANCE = 120;

export function estimateRideLocation(stops, position, now = Date.now()) {
  const { coords, timestamp } = position;
  if (!Number.isFinite(timestamp) || now - timestamp > MAX_AGE || timestamp > now + 5_000) {
    return { statusKey: "rideLocationStale", index: null };
  }
  if (!Number.isFinite(coords?.accuracy) || coords.accuracy < 0 || coords.accuracy > MAX_ACCURACY) {
    return { statusKey: "rideLocationInaccurate", index: null };
  }
  if (!Array.isArray(stops) || stops.length < 2) {
    return { statusKey: "rideLocationDataError", index: null };
  }
  const distances = stops.map((stop, index) => ({
    index,
    distance: getDistanceToStop(coords, stop)
  }));
  if (distances.some(({ distance }) => distance === null)) {
    return { statusKey: "rideLocationDataError", index: null };
  }
  distances.sort((a, b) => a.distance - b.distance);
  if (distances[0].distance > MAX_DISTANCE) {
    return { statusKey: "rideLocationFar", index: null };
  }
  if (distances[1].distance - distances[0].distance <= 2 * coords.accuracy) {
    return { statusKey: "rideLocationAmbiguous", index: null };
  }
  return { statusKey: "rideLocationEstimated", index: distances[0].index };
}

export function createRideLocationTracker(geolocation, onChange) {
  let watchId = null;
  let generation = 0;
  let staleTimer = null;
  let state = { active: false, statusKey: "rideLocationIdle", index: null };

  function update(active, statusKey, index = null) {
    state = { active, statusKey, index };
    onChange(state);
  }

  function stop(statusKey = "rideLocationIdle") {
    generation += 1;
    if (watchId !== null) {
      geolocation.clearWatch(watchId);
      watchId = null;
    }
    clearTimeout(staleTimer);
    staleTimer = null;
    update(false, statusKey);
  }

  function start(stops) {
    if (state.active) return;
    if (!geolocation?.watchPosition) {
      update(false, "rideLocationUnsupported");
      return;
    }
    const request = ++generation;
    update(true, "rideLocationLoading");
    try {
      watchId = geolocation.watchPosition((position) => {
        if (request !== generation) return;
        clearTimeout(staleTimer);
        const now = Date.now();
        const result = estimateRideLocation(stops, position, now);
        update(true, result.statusKey, result.index);
        if (result.index !== null) {
          staleTimer = setTimeout(() => {
            if (request === generation) update(true, "rideLocationStale");
          }, Math.max(0, MAX_AGE - (now - position.timestamp)));
        }
      }, (error) => {
        if (request !== generation) return;
        clearTimeout(staleTimer);
        if (error.code === 1) {
          stop("rideLocationDenied");
        } else {
          update(true, error.code === 3 ? "rideLocationTimeout" : "rideLocationUnavailable");
        }
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 });
    } catch (error) {
      stop("rideLocationUnsupported");
      console.error("Could not start location tracking:", error);
    }
  }

  return { start, stop };
}
