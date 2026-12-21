import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { getStopPhotoDescription } from "../js/translations.js";

const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
const photoSettings = source.slice(
  source.indexOf("const stopImageById ="),
  source.indexOf("const actionLabels =")
);
const populateFunction = source.slice(
  source.indexOf("function populateBoardingStops("),
  source.indexOf("// 停留所候補の選択状態")
);

function createApp(destinationId) {
  const elements = new Map();
  function element(tagName) {
    return {
      tagName,
      children: [],
      dataset: {},
      classList: { add() {} },
      listeners: {},
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      setAttribute() {},
      addEventListener(type, handler) { this.listeners[type] = handler; },
      showModal() { this.open = true; }
    };
  }
  const body = element("body");
  const document = {
    body,
    createElement: element,
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, element("div"));
      return elements.get(selector);
    }
  };
  const stops = [
    { stopId: "0131-05", nameJa: "上野駅前" },
    { stopId: "0601-01", nameJa: "下谷神社前" },
    { stopId: "0133-08", nameJa: "上野公園山下" },
    { stopId: "0032-01", nameJa: "浅草雷門" }
  ];
  const boardingStopList = element("div");
  const nearestStopDisplay = element("div");
  const app = runInNewContext(`
    ${photoSettings}
    let boardingStopOptions = [];
    let currentBoardingStopId = "";
    let currentGuide = null;
    let updateCount = 0;
    const currentLanguage = "ja";
    const currentLocation = null;
    const destinationArt = {};
    function getSelectedDestination() { return { id: destinationId, nameJa: "目的地" }; }
    function getRouteDestination() { return { route: {}, routeDestination: { boardingStops: stops } }; }
    function getBoardingStopOptions(route) { return route.boardingStops; }
    function getNearestBoardingStop() { return null; }
    function getRomanizedStopName(stop) { return stop.nameJa; }
    function createSelectionIndicator() { return document.createElement("span"); }
    function text(key) { return key; }
    function updateActionState() { updateCount += 1; }
    function renderBoardingStops() { updateActionState(); }
    ${populateFunction}
    ({
      populateBoardingStops,
      getSelectedStop: () => currentBoardingStopId,
      setGuide: () => { currentGuide = {}; },
      getGuide: () => currentGuide,
      getUpdateCount: () => updateCount
    });
  `, { document, destinationId, stops, boardingStopList, nearestStopDisplay, getStopPhotoDescription });
  app.populateBoardingStops();
  return { cards: boardingStopList.children, body, app };
}

test("上野動物園の乗車候補は上野駅前の仮写真を表示し、確認中表示を隠す", async () => {
  const { cards, body } = createApp("ueno-zoo");
  const [stationOption, stationHint] = cards[0].children;
  assert.equal(stationOption.children[0].src, "./images/stops/03_ueno-station/A_horizontal_01.jpg");
  await access(new URL("../images/stops/03_ueno-station/A_horizontal_01.jpg", import.meta.url));
  assert.equal(stationHint.hidden, false);
  assert.equal(stationOption.children[1].children.some((item) => item.className === "stop-photo-status"), false);
  assert.equal(cards[1].children[0].children[1].children.some((item) => item.className === "stop-photo-status"), false);
  stationHint.children[0].listeners.click();
  assert.equal(body.children[0].children[0].children[2].textContent, getStopPhotoDescription("ja", "0131-05"));
  cards[2].children[1].children[0].listeners.click();
  assert.equal(body.children[1].children[0].children[2].textContent, getStopPhotoDescription("ja", "0133-08"));
  cards[3].children[1].children[0].listeners.click();
  assert.equal(body.children[2].children[0].children[2].textContent, getStopPhotoDescription("ja", "0032-01"));
});

test("拡大できる全停留所の写真に日英の説明がある", () => {
  const stopIds = runInNewContext(`${photoSettings} [...Object.keys(stopImageById), "0131-05"]`);
  for (const stopId of stopIds) {
    for (const language of ["ja", "en"]) {
      const description = getStopPhotoDescription(language, stopId);
      assert.ok(description, `${stopId} (${language}) の写真説明が必要です`);
      assert.doesNotMatch(description, /写真には、/);
    }
  }
});

test("他の行き先では写真未準備を表示し、写真確認中は表示しない", () => {
  const { cards, body } = createApp("another-destination");
  assert.equal(cards[0].children[0].children[0].children[1].textContent, "photoComingSoon");
  assert.equal(cards[1].children[0].children[1].children.some((item) => item.className === "stop-photo-status"), false);
  cards[1].children[1].children[0].listeners.click();
  assert.equal(body.children[0].children[0].children[2].textContent, getStopPhotoDescription("ja", "0601-01"));
});

test("乗車停留所を再度押すと選択解除し、別の停留所にも切り替えられる", () => {
  const { cards, app } = createApp("ueno-zoo");
  const station = cards[0].children[0];
  const other = cards[1].children[0];
  station.listeners.click();
  assert.equal(app.getSelectedStop(), "0131-05");
  app.setGuide();
  station.listeners.click();
  assert.equal(app.getSelectedStop(), "");
  assert.equal(app.getGuide(), null);
  other.listeners.click();
  station.listeners.click();
  assert.equal(app.getSelectedStop(), "0131-05");
  assert.equal(app.getUpdateCount(), 5);
});
