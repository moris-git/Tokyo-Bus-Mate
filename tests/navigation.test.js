import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
const screenFunctions = source.slice(
  source.indexOf("function navigationState("),
  source.indexOf("// 目的地に紐づく停留所候補")
);
const historyFunctions = source.slice(
  source.indexOf("function goBack()"),
  source.indexOf("// 目的地・路線データを読み込み")
);

function createApp() {
  const entries = [null];
  let index = 0;
  const map = { removed: false, removeAttribute() { this.removed = true; } };
  const dialog = { open: false, close() { this.open = false; } };
  const history = {
    get state() { return entries[index]; },
    replaceState(state) { entries[index] = structuredClone(state); },
    pushState(state) {
      entries.splice(index + 1);
      entries.push(structuredClone(state));
      index += 1;
    },
    back() {
      if (index > 0) {
        index -= 1;
        app.handleHistoryNavigation({ state: entries[index] });
      }
    },
    forward() {
      if (index < entries.length - 1) {
        index += 1;
        app.handleHistoryNavigation({ state: entries[index] });
      }
    }
  };
  const document = {
    querySelector(selector) {
      return selector === "#stop-directions-map" ? map : { focus() {} };
    },
    querySelectorAll() { return dialog.open ? [dialog] : []; }
  };
  const app = runInNewContext(`
    const screenNames = ["welcome", "home", "boarding", "stop-directions", "check", "aboard"];
    let currentScreen = "welcome";
    let currentDestinationId = "";
    let currentBoardingStopId = "";
    let currentGuide = null;
    let nextBusRequestId = 0;
    let nextBusLoading = false;
    let busData = {};
    let nearbyStopsRequestId = 0;
    let walkingRouteRequestId = 0;
    let walkingRouteStatusKey = "";
    let activeWalkingRoute = null;
    let homeSearchQuery = "";
    let populated = 0;
    let locationStops = 0;
    const nearbyStopsButton = {};
    const destinationSearch = { value: "" };
    function renderCurrentScreen() {}
    function renderDestinations() {}
    function renderBoardingStops() {}
    function populateBoardingStops() { populated += 1; }
    function resetNearbyStops() {}
    const rideLocationTracker = { stop() { locationStops += 1; } };
    function supportsSpeechSynthesis() { return false; }
    ${screenFunctions}
    ${historyFunctions}
    ({
      setScreen, goBack, handleHistoryNavigation, navigationState,
      getScreen: () => currentScreen,
      getPopulated: () => populated,
      getLocationStops: () => locationStops,
      getSelection: () => [currentDestinationId, currentBoardingStopId, currentGuide],
      setSearch: (value) => { destinationSearch.value = value; homeSearchQuery = value; },
      getSearch: () => [destinationSearch.value, homeSearchQuery],
      select: (destination, stop, guide) => {
        currentDestinationId = destination;
        currentBoardingStopId = stop;
        currentGuide = guide;
      },
      unload: () => { busData = null; }
    });
  `, { window: { history, scrollTo() {} }, document });
  history.replaceState(app.navigationState("welcome"));
  return { app, history, map, dialog };
}

test("端末と画面上の戻る操作、進む操作で各画面を移動する", () => {
  const { app, history, map, dialog } = createApp();
  app.setScreen("home");
  app.select("destination", "", null);
  app.setScreen("boarding");
  app.select("destination", "stop", {});
  app.setScreen("stop-directions");
  app.setScreen("check");
  app.setScreen("aboard");

  dialog.open = true;
  history.back();
  assert.equal(app.getScreen(), "check");
  assert.equal(app.getLocationStops(), 1);
  assert.equal(dialog.open, false);
  app.goBack();
  assert.equal(app.getScreen(), "stop-directions");
  history.back();
  assert.equal(app.getScreen(), "boarding");
  assert.equal(map.removed, true);
  history.back();
  assert.equal(app.getScreen(), "home");
  history.forward();
  assert.equal(app.getScreen(), "boarding");
  assert.equal(app.getPopulated(), 1);
  history.forward();
  assert.equal(app.getScreen(), "stop-directions");
  history.forward();
  assert.equal(app.getScreen(), "check");
  app.goBack();
  assert.equal(app.getScreen(), "stop-directions");
  app.setScreen("check");
  app.setScreen("aboard");
  app.setScreen("welcome");
  history.back();
  assert.equal(app.getScreen(), "home");
});

test("説明用ホームへ戻ると検索と選択をリセットし、前の画面に戻るだけでは維持する", () => {
  const { app, history } = createApp();
  app.setScreen("home");
  app.setSearch("浅草");
  app.select("destination", "stop", {});
  app.setScreen("boarding");
  history.back();
  assert.deepEqual(Array.from(app.getSearch()), ["浅草", "浅草"]);
  assert.equal(app.getSelection()[0], "destination");
  history.back();
  assert.equal(app.getScreen(), "welcome");
  assert.deepEqual(Array.from(app.getSearch()), ["", ""]);
  assert.deepEqual(Array.from(app.getSelection()), ["", "", null]);
  history.forward();
  assert.equal(app.getScreen(), "home");
  assert.deepEqual(Array.from(app.getSearch()), ["", ""]);
  history.forward();
  assert.equal(app.getScreen(), "home");
});

test("選択変更後の古い履歴は不整合な案内を開かない", () => {
  const { app, history } = createApp();
  app.setScreen("home");
  app.select("destination", "", null);
  app.setScreen("boarding");
  app.select("destination", "old-stop", {});
  app.setScreen("stop-directions");
  history.back();
  app.select("destination", "new-stop", null);
  history.forward();
  assert.equal(app.getScreen(), "boarding");
  assert.equal(history.state.busMateNavigation.screenName, "boarding");
});

test("目的地変更後の履歴は古い乗車候補を表示しない", () => {
  const { app, history } = createApp();
  app.setScreen("home");
  app.select("old-destination", "", null);
  app.setScreen("boarding");
  history.back();
  app.select("new-destination", "", null);
  history.forward();
  assert.equal(app.getScreen(), "home");
  assert.equal(history.state.busMateNavigation.screenName, "home");
});

test("データがない状態では古い履歴から案内画面を開かない", () => {
  const { app, history } = createApp();
  app.setScreen("home");
  app.select("destination", "", null);
  app.setScreen("boarding");
  app.unload();
  history.back();
  assert.equal(app.getScreen(), "welcome");
  assert.equal(history.state.busMateNavigation.screenName, "welcome");
});

test("最終画面のボタンは説明用ホームへ戻る", () => {
  const handlerSource = source.slice(
    source.indexOf('flowActionButton.addEventListener("click",'),
    source.indexOf('backButton.addEventListener("click",')
  );
  const app = runInNewContext(`
    let currentScreen = "aboard";
    let handler;
    const flowActionButton = { addEventListener(type, callback) { handler = callback; } };
    function setScreen(screen) { currentScreen = screen; }
    ${handlerSource}
    ({ click: () => handler(), screen: () => currentScreen });
  `);
  app.click();
  assert.equal(app.screen(), "welcome");
});
