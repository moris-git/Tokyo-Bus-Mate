import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { getTranslation } from "../js/translations.js";

const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
const formatFunctions = source.slice(
  source.indexOf("function formatClockTime("),
  source.indexOf("// HTMLの翻訳対象")
);
const renderFunction = source.slice(
  source.indexOf("function renderScheduledTimes("),
  source.indexOf("// 選択内容から案内を組み立て")
);
const nextBusFunctions = source.slice(
  source.indexOf("async function showNextBus("),
  source.indexOf("nextBusButtons.forEach((button) => {", source.indexOf("function showPreviousBus("))
);
const openFunction = source.slice(
  source.indexOf("function openBusCheck("),
  source.indexOf("// 画面上の戻るボタン")
);

test("最終画面の操作は案内終了と表示し、ホームへ戻る文言は維持する", () => {
  const actionLabels = runInNewContext(source.slice(
    source.indexOf("const actionLabels ="),
    source.indexOf("// 読み込み済みデータ")
  ) + "\nactionLabels");
  assert.equal(getTranslation("ja", actionLabels.aboard), "案内を終了する");
  assert.equal(getTranslation("en", actionLabels.aboard), "End guide");
  assert.equal(getTranslation("ja", "returnHome"), "ホームに戻る");
});

test("4/5の停留所一覧だけを初期状態で閉じた折り畳みにする", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const check = html.slice(html.indexOf('id="screen-check"'), html.indexOf('id="screen-aboard"'));
  const aboard = html.slice(html.indexOf('id="screen-aboard"'), html.indexOf('id="screen-actions"'));
  assert.match(check, /<details class="route-details">\s*<summary[^>]*data-i18n="routeStopsHeading"[^>]*>[\s\S]*?<\/summary>\s*<ol id="route-stop-list"[^>]*><\/ol>\s*<\/details>/);
  assert.match(aboard, /<ol id="ride-location-stops"[^>]*><\/ol>/);
  assert.doesNotMatch(aboard, /<details\b/);
});

test("音声案内を降車停留所の補助表記の横に配置し、状態を通知する", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /class="alighting-secondary-row"[\s\S]*?id="alighting-name-secondary"[\s\S]*?id="speak-alighting-soundwave"[^>]*aria-describedby="speech-status"[\s\S]*?data-i18n="audioGuide"[\s\S]*?<\/div>\s*<p id="speech-status"[^>]*aria-live="polite"/);
  assert.doesNotMatch(html, /class="soundwave"/);
});

test("最終画面は観光地の写真を表示し、停留所の行き先では写真を消す", () => {
  const image = { removeAttribute(name) { if (name === "src") delete this.src; } };
  const document = { querySelector() { return image; } };
  const app = runInNewContext(`
    let currentLanguage = "ja";
    ${renderFunction}
    ({
      show: renderDestinationPhoto,
      setLanguage: (language) => { currentLanguage = language; }
    });
  `, { document });
  app.show({ nameJa: "上野動物園", nameEn: "Ueno Zoo", image: "zoo.jpg" });
  assert.equal(image.hidden, false);
  assert.equal(image.src, "./zoo.jpg");
  assert.equal(image.alt, "上野動物園の写真");
  app.show({ type: "stop", image: "stop.jpg" });
  assert.equal(image.hidden, true);
  assert.equal(image.src, undefined);
  assert.equal(image.alt, "");
  app.setLanguage("en");
  app.show({ nameJa: "上野動物園", nameEn: "Ueno Zoo", image: "zoo.jpg" });
  assert.equal(image.hidden, false);
  assert.equal(image.alt, "Ueno Zoo photo");
});

test("運賃とIC運賃情報を4/5の時刻の下に表示する", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(html.indexOf('id="arrival-time-note"') < html.indexOf('id="check-fare-amount"'));
  assert.ok(html.indexOf('id="check-fare-amount"') < html.indexOf('id="next-bus-button"'));
  const elements = new Map();
  const document = { querySelector(selector) {
    if (!elements.has(selector)) elements.set(selector, {});
    return elements.get(selector);
  } };
  const render = runInNewContext(`
    const currentLanguage = "ja";
    function text(key, values) { return values ? key + ":" + values.fare : key; }
    ${renderFunction}
    renderFare;
  `, { document });
  render({ price: 210, icPrice: null });
  assert.equal(elements.get("#check-fare-amount").textContent, "￥210");
  assert.equal(elements.get("#check-fare-note").textContent, "fareNotSpecified");
  render({ price: 220, icPrice: 215 });
  assert.equal(elements.get("#check-fare-amount").textContent, "￥220");
  assert.equal(elements.get("#check-fare-note").textContent, "icFare:215");
});

test("時刻表の乗降時刻と停留所を表示し、取得中・運行なし・エラーを区別する", () => {
  const elements = new Map();
  const document = { querySelector(selector) {
    if (!elements.has(selector)) elements.set(selector, {});
    return elements.get(selector);
  } };
  const app = runInNewContext(`
    let currentLanguage = "ja";
    let selectedNextBus = null, nextBusLoading = true;
    let nextBusLoadFailed = false, nextBusSearchAttempted = false;
    function text(key) { return key; }
    function displayStopName(stop) { return stop.name; }
    ${formatFunctions}
    ${renderFunction}
    ({
      render: () => renderScheduledTimes({ name: "浅草一丁目" }, { name: "上野公園山下" }),
      setState: (bus, loading, failed, attempted) => {
        selectedNextBus = bus; nextBusLoading = loading;
        nextBusLoadFailed = failed; nextBusSearchAttempted = attempted;
      },
      formatDate: (date, now) => formatScheduledDate(date, now)
    });
  `, { document, Intl, Date });
  app.render();
  assert.equal(elements.get("#departure-time").textContent, "--:--");
  assert.equal(elements.get("#arrival-time-note").textContent, "nextBusLoading");
  app.setState({
    departureTime: new Date("2026-12-16T01:38:00Z"),
    arrivalTime: new Date("2026-12-16T01:48:00Z")
  }, false, false, true);
  app.render();
  assert.equal(elements.get("#departure-time").textContent, "10:38");
  assert.equal(elements.get("#arrival-time").textContent, "10:48");
  assert.equal(elements.get("#departure-stop-name").textContent, "浅草一丁目");
  assert.equal(elements.get("#arrival-stop-name").textContent, "上野公園山下");
  assert.equal(elements.get("#arrival-time-note").textContent, "timetableNote");
  assert.match(app.formatDate(new Date("2026-12-17T01:38:00Z"), new Date("2026-12-16T01:00:00Z")), /2026.*17/);
  assert.equal(app.formatDate(new Date("2026-12-16T02:38:00Z"), new Date("2026-12-16T01:00:00Z")), "");
  app.setState(null, false, false, true);
  app.render();
  assert.equal(elements.get("#arrival-time").textContent, "--:--");
  assert.equal(elements.get("#arrival-date").hidden, true);
  assert.equal(elements.get("#arrival-time-note").textContent, "nextBusUnavailableNote");
  app.setState(null, false, true, false);
  app.render();
  assert.equal(elements.get("#arrival-time-note").textContent, "timetableLoadFailed");
});

test("4/5で初便を自動取得し、次便と前便を切り替える", async () => {
  const elements = new Map();
  const document = { querySelector(selector) {
    if (!elements.has(selector)) elements.set(selector, {});
    return elements.get(selector);
  } };
  const buses = [
    { departureTime: new Date("2030-01-01T01:00:00Z"), arrivalTime: new Date("2030-01-01T01:10:00Z") },
    { departureTime: new Date("2030-01-01T01:20:00Z"), arrivalTime: new Date("2030-01-01T01:30:00Z") }
  ];
  let resolveLoad;
  const loading = new Promise((resolve) => { resolveLoad = resolve; });
  const app = runInNewContext(`
    let currentGuide = { estimatedRideMinutes: 10 };
    let estimatedArrivalTime = null, selectedNextBus = null;
    let nextBusSearchAttempted = false, nextBusLoading = false, nextBusLoadFailed = false;
    let nextBusRequestId = 0, previousArrivalStates = [], currentError = null;
    const nextBusButtons = [{}], previousBusButtons = [{}];
    function text(key) { return key; }
    function getEstimatedArrivalTime() { return null; }
    function setScreen() {}
    function loadBusScheduleData() { return loading; }
    function getNextScheduledBus() { return buses.shift() ?? null; }
    function renderGuide() {}
    function renderStatusMessage() {}
    function showError(error) { currentError = error; }
    ${openFunction}
    ${nextBusFunctions}
    ({
      openBusCheck, showNextBus, showPreviousBus,
      selected: () => selectedNextBus,
      loading: () => nextBusLoading,
      failed: () => nextBusLoadFailed,
      previousDisabled: () => previousBusButtons[0].disabled
    });
  `, { document, loading, buses, Date });
  app.openBusCheck();
  assert.equal(app.loading(), true);
  resolveLoad({});
  await loading;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.loading(), false);
  assert.equal(app.selected().departureTime.toISOString(), "2030-01-01T01:00:00.000Z");
  assert.equal(app.previousDisabled(), true);
  await app.showNextBus();
  assert.equal(app.selected().departureTime.toISOString(), "2030-01-01T01:20:00.000Z");
  app.showPreviousBus();
  assert.equal(app.selected().departureTime.toISOString(), "2030-01-01T01:00:00.000Z");
});

test("時刻表の取得失敗を表示し、古い取得結果で新しい案内を上書きしない", async () => {
  let resolveLoad;
  const pending = new Promise((resolve) => { resolveLoad = resolve; });
  let load = () => Promise.reject(new Error("network"));
  const document = { querySelector() { return {}; } };
  const app = runInNewContext(`
    let currentGuide = {};
    let selectedNextBus = null, nextBusSearchAttempted = false;
    let nextBusLoading = false, nextBusLoadFailed = false;
    let nextBusRequestId = 0, previousArrivalStates = [], currentError = null;
    const nextBusButtons = [{}], previousBusButtons = [{}];
    function text(key) { return key; }
    function loadBusScheduleData() { return load(); }
    function getNextScheduledBus() { return { departureTime: new Date(), arrivalTime: new Date() }; }
    function renderGuide() {}
    function renderStatusMessage() {}
    function showError(error) { currentError = error; }
    ${nextBusFunctions}
    ({
      showNextBus,
      failed: () => nextBusLoadFailed,
      error: () => currentError,
      selected: () => selectedNextBus,
      replaceGuide: () => { currentGuide = {}; nextBusRequestId += 1; nextBusLoading = false; }
    });
  `, { document, Date, load: () => load() });
  await app.showNextBus(true);
  assert.equal(app.failed(), true);
  assert.equal(app.error().message, "network");
  load = () => pending;
  const request = app.showNextBus(true);
  app.replaceGuide();
  resolveLoad({});
  await request;
  assert.equal(app.selected(), null);
});
