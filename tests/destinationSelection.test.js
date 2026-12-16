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
