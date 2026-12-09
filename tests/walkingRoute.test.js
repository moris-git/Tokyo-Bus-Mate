import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { getStopNavigation, getWalkingRouteEmbedUrl } from "../js/stopNavigation.js";

test("選択した乗り場のGTFS座標を目的地に徒歩経路を作る", () => {
  const url = new URL(getWalkingRouteEmbedUrl(
    "0131-05", { latitude: 35.71, longitude: 139.77 }, "test-key", "en"
  ));
  assert.equal(url.origin, "https://www.google.com");
  assert.equal(url.pathname, "/maps/embed/v1/directions");
  assert.equal(url.searchParams.get("origin"), "35.71,139.77");
  const destination = new URL(getStopNavigation("0131-05").directionsUrl)
    .searchParams.get("destination");
  assert.equal(url.searchParams.get("destination"), destination);
  assert.equal(url.searchParams.get("mode"), "walking");
  assert.equal(url.searchParams.get("language"), "en");
  assert.throws(() => getWalkingRouteEmbedUrl("unknown", { latitude: 0, longitude: 0 }, "key", "en"));
  assert.throws(() => getWalkingRouteEmbedUrl("0131-05", { latitude: 91, longitude: 0 }, "key", "en"));
  assert.throws(() => getWalkingRouteEmbedUrl("0131-05", { latitude: 0, longitude: 0 }, "", "en"));
});

const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
const handlerSource = source.slice(
  source.indexOf('document.querySelector("#walking-route-button").addEventListener'),
  source.indexOf('nearbyStopsButton.addEventListener("click"')
);

function createHandler(fetchConfig, geolocation) {
  let handler;
  const button = {
    disabled: false,
    addEventListener(_type, callback) { handler = callback; }
  };
  const app = runInNewContext(`
    let walkingRouteRequestId = 0;
    let walkingRouteStatusKey = "";
    let activeWalkingRoute = null;
    let currentLanguage = "en";
    const currentGuide = { boardingStop: { stopId: "0131-05" } };
    function renderStopDirections() {}
    ${handlerSource}
    ({
      status: () => walkingRouteStatusKey,
      route: () => activeWalkingRoute,
      leave: () => { walkingRouteRequestId += 1; activeWalkingRoute = null; }
    });
  `, {
    document: { querySelector: () => button },
    navigator: { geolocation },
    fetch: fetchConfig,
    getWalkingRouteEmbedUrl
  });
  return { app, button, click: () => handler({ currentTarget: button }) };
}

test("設定と位置情報が得られた場合だけ埋め込み経路を表示する", async () => {
  let success;
  const { app, button, click } = createHandler(
    async () => ({ ok: true, json: async () => ({ mapsEmbedApiKey: "test-key" }) }),
    { getCurrentPosition(onSuccess) { success = onSuccess; } }
  );
  await click();
  assert.equal(button.disabled, true);
  assert.equal(app.route(), null);
  success({ coords: { latitude: 35.71, longitude: 139.77 } });
  assert.equal(app.status(), "walkingRouteRequested");
  assert.equal(button.disabled, false);
  assert.equal(new URL(app.route().url).searchParams.get("origin"), "35.71,139.77");
});

test("設定エラーと位置情報の拒否を通知し、既存の地図を残す", async () => {
  let locationRequested = false;
  const missing = createHandler(
    async () => ({ ok: false }),
    { getCurrentPosition() { locationRequested = true; } }
  );
  await missing.click();
  assert.equal(missing.app.status(), "walkingRouteConfigError");
  assert.equal(locationRequested, false);
  assert.equal(missing.app.route(), null);
  assert.equal(missing.button.disabled, false);

  const denied = createHandler(
    async () => ({ ok: true, json: async () => ({ mapsEmbedApiKey: "test-key" }) }),
    { getCurrentPosition(_success, failure) { failure({ code: 1 }); } }
  );
  await denied.click();
  assert.equal(denied.app.status(), "walkingRouteLocationError");
  assert.equal(denied.app.route(), null);
  assert.equal(denied.button.disabled, false);
});

test("画面を離れた後の位置情報取得結果は反映しない", async () => {
  let success;
  const { app, click } = createHandler(
    async () => ({ ok: true, json: async () => ({ mapsEmbedApiKey: "test-key" }) }),
    { getCurrentPosition(onSuccess) { success = onSuccess; } }
  );
  await click();
  app.leave();
  success({ coords: { latitude: 35.71, longitude: 139.77 } });
  assert.equal(app.route(), null);
});