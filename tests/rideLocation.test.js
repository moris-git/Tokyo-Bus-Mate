import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { estimateRideLocation, createRideLocationTracker } from "../js/rideLocation.js";

const stops = [
  { latitude: 35.71, longitude: 139.77 },
  { latitude: 35.712, longitude: 139.77 },
  { latitude: 35.714, longitude: 139.77 }
];
const position = (latitude, accuracy = 10, timestamp = Date.now()) => ({
  coords: { latitude, longitude: 139.77, accuracy },
  timestamp
});

test("近くの停留所を推定し、精度不足・古い位置・経路外・複数候補は推定しない", () => {
  const now = Date.now();
  assert.deepEqual(estimateRideLocation(stops, position(35.712, 10, now), now), {
    statusKey: "rideLocationEstimated", index: 1
  });
  assert.equal(estimateRideLocation(stops, position(35.712, 51, now), now).statusKey, "rideLocationInaccurate");
  assert.equal(estimateRideLocation(stops, position(35.712, 10, now - 30_001), now).statusKey, "rideLocationStale");
  assert.equal(estimateRideLocation(stops, position(35.72, 10, now), now).statusKey, "rideLocationFar");
  assert.equal(estimateRideLocation(stops, position(35.711, 20, now), now).statusKey, "rideLocationAmbiguous");
  assert.equal(estimateRideLocation([{ latitude: null, longitude: 0 }, stops[1]], position(35.712, 10, now), now).statusKey, "rideLocationDataError");
});

test("生成済みの全経由停留所に有効な座標がある", async () => {
  const data = JSON.parse(await readFile(new URL("../data/bus-routes.json", import.meta.url), "utf8"));
  for (const route of data.routes) {
    for (const destination of route.destinations) {
      for (const boarding of destination.boardingStops) {
        for (const stop of boarding.itineraryStops) {
          assert.ok(Number.isFinite(stop.latitude) && Math.abs(stop.latitude) <= 90, stop.stopId);
          assert.ok(Number.isFinite(stop.longitude) && Math.abs(stop.longitude) <= 180, stop.stopId);
        }
      }
    }
  }
});

test("位置確認の停止後は遅れて届いた結果を無視し、再開できる", () => {
  let success;
  const cleared = [];
  let nextId = 0;
  const geolocation = {
    watchPosition(onSuccess) { success = onSuccess; return ++nextId; },
    clearWatch(id) { cleared.push(id); }
  };
  const states = [];
  const tracker = createRideLocationTracker(geolocation, (state) => states.push(state));
  tracker.start(stops);
  success(position(35.712));
  assert.equal(states.at(-1).index, 1);
  const oldSuccess = success;
  tracker.stop();
  oldSuccess(position(35.714));
  assert.deepEqual(states.at(-1), { active: false, statusKey: "rideLocationIdle", index: null });
  tracker.start(stops);
  success(position(35.714));
  assert.equal(states.at(-1).index, 2);
  tracker.stop();
  assert.deepEqual(cleared, [1, 2]);
});

test("位置情報の拒否・一時エラー・非対応を通知し、古い推定を消す", () => {
  let success;
  let fail;
  let cleared = false;
  const states = [];
  const tracker = createRideLocationTracker({
    watchPosition(onSuccess, onError) { success = onSuccess; fail = onError; return 0; },
    clearWatch() { cleared = true; }
  }, (state) => states.push(state));
  tracker.start(stops);
  success(position(35.712));
  fail({ code: 2 });
  assert.deepEqual(states.at(-1), { active: true, statusKey: "rideLocationUnavailable", index: null });
  fail({ code: 1 });
  assert.deepEqual(states.at(-1), { active: false, statusKey: "rideLocationDenied", index: null });
  assert.equal(cleared, true);

  const unsupported = createRideLocationTracker(undefined, (state) => states.push(state));
  unsupported.start(stops);
  assert.equal(states.at(-1).statusKey, "rideLocationUnsupported");
});

test("位置情報が更新されない場合は古い推定を消す", async () => {
  let success;
  const states = [];
  const tracker = createRideLocationTracker({
    watchPosition(onSuccess) { success = onSuccess; return 1; },
    clearWatch() {}
  }, (state) => states.push(state));
  tracker.start(stops);
  success(position(35.712, 10, Date.now() - 29_900));
  assert.equal(states.at(-1).index, 1);
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.deepEqual(states.at(-1), { active: true, statusKey: "rideLocationStale", index: null });
  tracker.stop();
});

test("最終画面は付近の停留所と残り数を表示し、推定不能なら消す", async () => {
  const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
  const functions = source.slice(source.indexOf("function renderRouteStops("), source.indexOf("// 必須の選択"));
  class Element {
    constructor() { this.children = []; this.textContent = ""; this.hidden = false; }
    replaceChildren(...children) { this.children = children; }
    append(...children) { this.children.push(...children); }
    setAttribute() {}
  }
  const elements = new Map();
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    createElement() { return new Element(); }
  };
  const app = runInNewContext(`
    let currentGuide = { boardingStop: { itineraryStops: [
      { nameJa: "A" }, { nameJa: "B" }, { nameJa: "C" }
    ] } };
    let currentLanguage = "ja";
    let rideLocationState = { active: true, statusKey: "rideLocationEstimated", index: 1 };
    function text(key, values = {}) { return key + JSON.stringify(values); }
    function displayStopName(stop) { return stop.nameJa; }
    function getRomanizedStopName(stop) { return stop.nameJa; }
    ${functions}
    ({ renderRideLocation, setUnknown: () => { rideLocationState = {
      active: true, statusKey: "rideLocationFar", index: null
    }; } });
  `, { document });
  app.renderRideLocation();
  assert.equal(elements.get("#ride-location-summary").hidden, false);
  assert.equal(elements.get("#ride-location-remaining").textContent, 'rideLocationRemaining{"count":1}');
  assert.equal(elements.get("#ride-location-next").textContent, 'rideLocationNext{"stopName":"C"}');
  assert.match(elements.get("#ride-location-stops").children[1].className, /is-nearby/);
  app.setUnknown();
  app.renderRideLocation();
  assert.equal(elements.get("#ride-location-summary").hidden, true);
  assert.doesNotMatch(elements.get("#ride-location-stops").children[1].className, /is-nearby/);
});
