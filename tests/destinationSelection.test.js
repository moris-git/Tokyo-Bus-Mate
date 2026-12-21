import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
const selectFunction = source.slice(
  source.indexOf("function selectDestination("),
  source.indexOf("function createDestinationCard(")
);
const renderFunction = source.slice(
  source.indexOf("function renderDestinations("),
  source.indexOf("// 選択中の目的地と、それに対応する検証済み路線情報")
);
const cardFunction = source.slice(
  source.indexOf("function createDestinationCard("),
  source.indexOf("// 検索結果を観光地と降車停留所")
);

function createApp() {
  return runInNewContext(`
    const destinations = [
      { id: "place", name: "浅草", type: "place" },
      { id: "stop", name: "浅草雷門", type: "stop" }
    ];
    const busData = { destinations };
    const stopImageIds = new Set(["boarding"]);
    const destinationSearch = { value: "" };
    const destinationList = { replaceChildren(...items) { this.items = items; } };
    const stopDestinationList = { replaceChildren(...items) { this.items = items; } };
    const stopDestinationSection = { hidden: true };
    const destinationCount = {};
    const stopDestinationCount = {};
    const emptyDestinations = {};
    let currentDestinationId = "";
    let currentBoardingStopId = "";
    let currentGuide = null;
    function getRouteDestination() { return { routeDestination: {} }; }
    function hasBoardingStopOption() { return true; }
    function destinationMatchesQuery(destination, query) { return destination.name.includes(query); }
    function createDestinationCard(destination) { return destination.id; }
    function text(key, { count }) { return String(count); }
    function updateActionState() {}
    ${selectFunction}
    ${renderFunction}
    ({
      select: (id) => selectDestination(destinations.find((item) => item.id === id)),
      selection: () => currentDestinationId,
      search: (value) => { destinationSearch.value = value; renderDestinations(); },
      results: () => ({
        places: destinationList.items,
        stops: stopDestinationList.items,
        stopSectionHidden: stopDestinationSection.hidden,
        emptyHidden: emptyDestinations.hidden
      })
    });
  `);
}

test("選択中の行き先をもう一度選ぶと解除される", () => {
  const app = createApp();
  app.select("place");
  assert.equal(app.selection(), "place");
  app.select("place");
  assert.equal(app.selection(), "");
  app.select("stop");
  assert.equal(app.selection(), "stop");
  app.select("stop");
  assert.equal(app.selection(), "");
});

test("停留所の一覧は検索時だけ表示し、検索結果なしも判定する", () => {
  const app = createApp();
  app.search(" ");
  assert.equal(app.results().stopSectionHidden, true);
  assert.equal(app.results().stops.length, 0);
  app.search("浅草");
  assert.equal(app.results().stopSectionHidden, false);
  assert.equal(app.results().stops[0], "stop");
  app.search("存在しない");
  assert.equal(app.results().emptyHidden, false);
  app.search("");
  assert.equal(app.results().stopSectionHidden, true);
});

test("降車停留所は写真なしで名前と方向を表示し、観光地の写真は維持する", () => {
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attributes = {};
      this.listeners = {};
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, handler) { this.listeners[name] = handler; }
    append(...children) { this.children.push(...children); }
  }
  const app = runInNewContext(`
    let currentDestinationId = "";
    let selected = null;
    const currentLanguage = "ja";
    function selectDestination(destination) { selected = destination.id; }
    function text(key, values = {}) { return key + (values.direction || values.stopName || ""); }
    function createSelectionIndicator(isSelected) { return { isSelected }; }
    ${cardFunction}
    ({ createDestinationCard, setSelected: (id) => { currentDestinationId = id; }, selected: () => selected });
  `, { document: { createElement: (tag) => new Element(tag) } });

  const stop = { id: "stop", type: "stop", nameJa: "浅草一丁目", nameEn: "Asakusa-Itchome", directionNameJa: "平井駅前", image: "unused.jpg" };
  const card = app.createDestinationCard(stop);
  assert.match(card.className, /stop-destination-card/);
  assert.equal(card.children.some((child) => child.tag === "img"), false);
  const content = card.children.find((child) => child.className === "destination-card-content");
  assert.deepEqual(content.children.map((child) => child.textContent), [
    "浅草一丁目", "Asakusa-Itchome", "stopDestinationDirection平井駅前"
  ]);
  assert.match(card.attributes["aria-label"], /stopDestinationDirection平井駅前/);
  card.listeners.click();
  assert.equal(app.selected(), "stop");
  app.setSelected("stop");
  assert.equal(app.createDestinationCard(stop).attributes["aria-pressed"], "true");

  const place = app.createDestinationCard({
    id: "place", type: "place", nameJa: "雷門", nameEn: "Kaminarimon",
    image: "images/spots/photo.jpg", alightingNameJa: "浅草雷門"
  });
  assert.equal(place.children.find((child) => child.tag === "img").src, "./images/spots/photo.jpg");
  assert.doesNotMatch(place.className, /stop-destination-card/);
});
