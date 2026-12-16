import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { isAlightingStopAfter } from "../js/routeUtils.js";
import {
  getBoardingStopOptions,
  getBusGuide,
  getDistanceToStop,
  getEstimatedArrivalTime,
  hasBoardingStopOption,
  getNearestBoardingStop,
  getNextScheduledBus,
  matchesBoardingStopQuery,
  matchesDestinationQuery
} from "../js/busService.js";
import { getStopPhotoDescription, getTranslation } from "../js/translations.js";
import { getStopNavigation } from "../js/stopNavigation.js";

// 実際に画面が利用する加工済みデータを読み込み、データ更新時の不整合もテストします。
const [destinationsFile, routesFile, schedulesFile, htmlFile] = await Promise.all([
  readFile(new URL("../data/destinations.json", import.meta.url), "utf8"),
  readFile(new URL("../data/bus-routes.json", import.meta.url), "utf8"),
  readFile(new URL("../data/bus-schedules.json", import.meta.url), "utf8"),
  readFile(new URL("../index.html", import.meta.url), "utf8")
]);
const htmlTranslationKeys = [...htmlFile.matchAll(/data-i18n(?:-aria-label|-placeholder)?="([^"]+)"/g)]
  .map((match) => match[1]);
const generatedData = {
  destinations: JSON.parse(destinationsFile).destinations,
  routes: JSON.parse(routesFile).routes
};
const generatedScheduleData = JSON.parse(schedulesFile);

const sampleData = {
  // 順序の異常などを独立して確認するための、最小限のテスト用データです。
  destinations: [{
    id: "ueno-zoo",
    nameEn: "Ueno Zoo",
    routeId: "070",
    alightingStopId: "0133-09"
  }],
  routes: [{
    routeId: "070",
    routeShortName: "上23",
    fare: { price: 210, currency: "JPY", icPrice: null },
    destinations: [{
      destinationId: "ueno-zoo",
      alightingStopId: "0133-09",
      alightingStop: { nameJa: "上野公園山下" },
      boardingStops: [{
        stopId: "0032-04",
        stopSequence: 21,
        alightingStopSequence: 28,
        headsigns: [{ headsignJa: "上野松坂屋前", tripCount: 114 }],
        estimatedRideMinutes: 11,
        scheduledTripCount: 114
      }]
    }]
  }]
};

test("降車停留所は乗車停留所より後の順序でなければならない", () => {
  assert.equal(isAlightingStopAfter(21, 28), true);
  assert.equal(isAlightingStopAfter(28, 21), false);
  assert.equal(isAlightingStopAfter(21, 21), false);
});

test("欠損値や数値以外の停車順序は無効と判定する", () => {
  assert.equal(isAlightingStopAfter(undefined, 28), false);
  assert.equal(isAlightingStopAfter(21, Number.NaN), false);
});

test("現在地に最も近い停留所を特定し、他の候補の停車順は維持する", () => {
  const routeDestination = {
    boardingStops: [
      { stopId: "far", stopSequence: 1, latitude: 35.7, longitude: 139.8 },
      { stopId: "near", stopSequence: 2, latitude: 35.681, longitude: 139.767 },
      { stopId: "middle", stopSequence: 3, latitude: 35.69, longitude: 139.78 }
    ]
  };
  const location = { latitude: 35.6812, longitude: 139.7671 };

  assert.equal(getNearestBoardingStop(routeDestination, location).stopId, "near");
  assert.ok(getDistanceToStop(location, routeDestination.boardingStops[1]) < 30);
  assert.deepEqual(
    getBoardingStopOptions(routeDestination).map((stop) => stop.stopId),
    ["far", "near", "middle"]
  );
  assert.equal(
    getNearestBoardingStop(routeDestination, { latitude: Number.NaN, longitude: 0 }),
    null
  );
});

test("写真がある停留所だけを乗車候補に絞り込める", () => {
  const routeDestination = {
    boardingStops: [
      { stopId: "without-photo", stopSequence: 1 },
      { stopId: "with-photo", stopSequence: 2 }
    ]
  };
  assert.deepEqual(
    getBoardingStopOptions(routeDestination, new Set(["with-photo"])),
    [{ stopId: "with-photo", stopSequence: 2 }]
  );
});

test("写真付き乗車候補がない停留所は行き先として選べない", () => {
  const destination = generatedData.destinations.find(
    (item) => item.id === "stop-0032-04"
  );
  const route = generatedData.routes.find((item) => item.routeId === destination.routeId);
  const routeDestination = route.destinations.find(
    (item) => item.destinationId === destination.id
  );
  const photographedStopIds = new Set(
    generatedData.destinations
      .filter((item) => item.type === "stop")
      .map((item) => item.alightingStopId)
  );
  assert.equal(
    hasBoardingStopOption(routeDestination, photographedStopIds),
    false
  );
});

test("GTFS乗車時間を現在時刻に加えて到着時刻の目安を計算する", () => {
  const currentTime = new Date("2026-11-24T14:53:00+09:00");
  assert.equal(
    getEstimatedArrivalTime(11, currentTime)?.toISOString(),
    "2026-11-24T06:04:00.000Z"
  );
  assert.equal(getEstimatedArrivalTime(null, currentTime), null);
  assert.equal(getEstimatedArrivalTime(0, currentTime), null);
});

test("運行カレンダーに従い、次の時刻表便を選び、再操作で次便へ進める", () => {
  const serviceCalendar = {
    calendar: [{
      service_id: "weekday",
      monday: "1",
      tuesday: "1",
      wednesday: "1",
      thursday: "1",
      friday: "1",
      saturday: "0",
      sunday: "0",
      start_date: "20261108",
      end_date: "20291107"
    }],
    calendarDates: []
  };
  const guide = {
    route: { routeId: "route" },
    destination: { id: "destination" },
    boardingStop: { stopId: "stop" }
  };
  const scheduleData = {
    serviceCalendar,
    schedules: [{
      routeId: "route",
      destinationId: "destination",
      boardingStopId: "stop",
      scheduledTrips: [
        { serviceId: "weekday", departureTimeSeconds: 6 * 3600, arrivalTimeSeconds: 6 * 3600 + 600 },
        { serviceId: "weekday", departureTimeSeconds: 7 * 3600, arrivalTimeSeconds: 7 * 3600 + 600 },
        { serviceId: "weekday", departureTimeSeconds: 8 * 3600, arrivalTimeSeconds: 8 * 3600 + 600 }
      ]
    }]
  };
  const currentTime = new Date("2026-12-01T06:30:00+09:00");
  const nextBus = getNextScheduledBus(guide, scheduleData, currentTime);

  assert.equal(nextBus.departureTime.toISOString(), "2026-11-30T22:00:00.000Z");
  assert.equal(nextBus.arrivalTime.toISOString(), "2026-11-30T22:10:00.000Z");
  const followingBus = getNextScheduledBus(
    guide,
    scheduleData,
    currentTime,
    nextBus.departureTime
  );
  assert.equal(followingBus.departureTime.toISOString(), "2026-11-30T23:00:00.000Z");
});

test("GTFSの24時超え便は前日の運行サービスとして検索する", () => {
  const serviceCalendar = {
    calendar: [{
      service_id: "daily",
      monday: "1",
      tuesday: "1",
      wednesday: "1",
      thursday: "1",
      friday: "1",
      saturday: "1",
      sunday: "1",
      start_date: "20261108",
      end_date: "20291107"
    }],
    calendarDates: []
  };
  const guide = {
    route: { routeId: "route" },
    destination: { id: "destination" },
    boardingStop: { stopId: "stop" }
  };
  const scheduleData = {
    serviceCalendar,
    schedules: [{
      routeId: "route",
      destinationId: "destination",
      boardingStopId: "stop",
      scheduledTrips: [{
        serviceId: "daily",
        departureTimeSeconds: 24 * 3600 + 20 * 60,
        arrivalTimeSeconds: 24 * 3600 + 45 * 60
      }]
    }]
  };
  const nextBus = getNextScheduledBus(
    guide,
    scheduleData,
    new Date("2026-12-02T00:10:00+09:00")
  );

  assert.equal(nextBus.departureTime.toISOString(), "2026-12-01T15:20:00.000Z");
  assert.equal(nextBus.arrivalTime.toISOString(), "2026-12-01T15:45:00.000Z");
});

test("calendar_datesの運休・臨時運行例外を通常カレンダーより優先する", () => {
  const serviceCalendar = {
    calendar: [{
      service_id: "weekday",
      monday: "1",
      tuesday: "1",
      wednesday: "1",
      thursday: "1",
      friday: "1",
      saturday: "0",
      sunday: "0",
      start_date: "20261108",
      end_date: "20291107"
    }],
    calendarDates: [
      { service_id: "weekday", date: "20261201", exception_type: "2" },
      { service_id: "special", date: "20261201", exception_type: "1" }
    ]
  };
  const guide = {
    route: { routeId: "route" },
    destination: { id: "destination" },
    boardingStop: { stopId: "stop" }
  };
  const scheduleData = {
    serviceCalendar,
    schedules: [{
      routeId: "route",
      destinationId: "destination",
      boardingStopId: "stop",
      scheduledTrips: [
        { serviceId: "weekday", departureTimeSeconds: 7 * 3600, arrivalTimeSeconds: 7 * 3600 + 600 },
        { serviceId: "special", departureTimeSeconds: 7 * 3600 + 1800, arrivalTimeSeconds: 7 * 3600 + 2400 }
      ]
    }]
  };
  const currentTime = new Date("2026-12-01T06:00:00+09:00");
  const nextBus = getNextScheduledBus(guide, scheduleData, currentTime);
  const followingBus = getNextScheduledBus(
    guide,
    scheduleData,
    currentTime,
    nextBus.departureTime
  );

  assert.equal(nextBus.departureTime.toISOString(), "2026-11-30T22:30:00.000Z");
  assert.equal(followingBus.departureTime.toISOString(), "2026-12-01T22:00:00.000Z");
});

test("目的地と検証済み路線・停留所を結び付けて案内を作る", () => {
  const guide = getBusGuide(sampleData, "ueno-zoo", "0032-04");

  assert.equal(guide.route.routeShortName, "上23");
  assert.equal(guide.headsignJa, "上野松坂屋前");
  assert.equal(guide.boardingStop.stopId, "0032-04");
  assert.equal(guide.alightingStop.nameJa, "上野公園山下");
  assert.deepEqual(guide.headsigns, [{ headsignJa: "上野松坂屋前", tripCount: 114 }]);
  assert.equal(guide.estimatedRideMinutes, 11);
  assert.equal(guide.fare.price, 210);
});

test("降車停留所より後の乗車停留所は案内対象外にする", () => {
  const dataWithInvalidOrder = structuredClone(sampleData);
  dataWithInvalidOrder.routes[0].destinations[0].boardingStops[0].alightingStopSequence = 20;

  assert.throws(
    () => getBusGuide(dataWithInvalidOrder, "ueno-zoo", "0032-04"),
    (error) => error.code === "invalidStopOrder"
  );
});

// 複数の適合便がある場合に、便数の多い行き先表示を先頭候補として使います。
test("乗降順を満たす便の行き先表示を便数順に案内する", () => {
  const dataWithMultipleHeadsigns = structuredClone(sampleData);
  dataWithMultipleHeadsigns.routes[0].destinations[0].boardingStops[0].headsigns = [
    { headsignJa: "別の行き先", tripCount: 2 },
    { headsignJa: "上野松坂屋前", tripCount: 10 }
  ];

  const guide = getBusGuide(dataWithMultipleHeadsigns, "ueno-zoo", "0032-04");
  assert.equal(guide.headsignJa, "上野松坂屋前");
  assert.deepEqual(guide.headsigns.map((item) => item.headsignJa), [
    "上野松坂屋前",
    "別の行き先"
  ]);
});

// 適合便の行き先表示が欠けたデータでは、行き先を推測せずエラーにします。
test("適合便の行き先表示がなければ理由を付けて失敗する", () => {
  const dataWithoutHeadsign = structuredClone(sampleData);
  dataWithoutHeadsign.routes[0].destinations[0].boardingStops[0].headsigns = [];

  assert.throws(
    () => getBusGuide(dataWithoutHeadsign, "ueno-zoo", "0032-04"),
    (error) => error.code === "tripHeadsignMissing"
  );
});

test("生成したGTFSデータで設定済みの全目的地と乗車停留所から案内できる", () => {
  assert.deepEqual(
    generatedData.destinations
      .filter((destination) => destination.type !== "stop")
      .map((destination) => destination.id),
    ["ueno-zoo", "ueno-station", "ameyoko", "asakusa-shrine", "kaminarimon"]
  );
  assert.equal(
    generatedData.destinations.filter((destination) => destination.type === "stop").length,
    17
  );

  for (const destination of generatedData.destinations) {
    const destinationRoute = generatedData.routes.find(
      (item) => item.routeId === destination.routeId
    );
    const routeDestination = destinationRoute?.destinations.find(
      (item) => item.destinationId === destination.id
    );

    assert.ok(destinationRoute, `${destination.nameJa}の路線データが必要です`);
    assert.ok(routeDestination, `${destination.nameJa}のGTFS検証結果が必要です`);
    assert.equal(destinationRoute.routeShortName, "上23");
    assert.equal(routeDestination.alightingStopId, destination.alightingStopId);
    assert.ok(routeDestination.verification.activeServiceTripCount > 0);
    const expectedBoardingStopIds = destination.type === "stop"
      ? routeDestination.boardingStops.map((stop) => stop.stopId)
      : destination.boardingStopIds;
    assert.deepEqual(
      routeDestination.boardingStops.map((stop) => stop.stopId),
      expectedBoardingStopIds
    );

    const stopOptions = getBoardingStopOptions(routeDestination);
    assert.deepEqual(
      stopOptions.map((stop) => stop.stopId),
      [...routeDestination.boardingStops]
        .sort((first, second) => first.stopSequence - second.stopSequence)
        .map((stop) => stop.stopId)
    );
    assert.deepEqual(
      new Set(stopOptions.map((stop) => stop.stopId)),
      new Set(expectedBoardingStopIds)
    );

    for (const stop of routeDestination.boardingStops) {
      assert.ok(stop.orderedTripCount > 0);
      assert.ok(stop.headsigns.length > 0);
      assert.ok(Number.isFinite(stop.latitude) && Math.abs(stop.latitude) <= 90);
      assert.ok(Number.isFinite(stop.longitude) && Math.abs(stop.longitude) <= 180);
      assert.equal(typeof stop.locationDescription, "string");
      assert.match(stop.locationUrl, /^https:\/\/tobus\.jp\//);
      assert.equal(guideForStop(destination, stop.stopId).headsignJa, stop.headsigns[0].headsignJa);
      const stopSchedule = generatedScheduleData.schedules.find((schedule) =>
        schedule.routeId === destination.routeId
        && schedule.destinationId === destination.id
        && schedule.boardingStopId === stop.stopId
      );
      assert.ok(stopSchedule, `${destination.nameJa}の時刻表が必要です`);
      assert.equal(stopSchedule.scheduledTrips.length, stop.scheduledTripCount);
      assert.ok(stopSchedule.scheduledTrips.every((trip) =>
        Number.isFinite(trip.departureTimeSeconds)
        && Number.isFinite(trip.arrivalTimeSeconds)
        && trip.arrivalTimeSeconds > trip.departureTimeSeconds
      ));
      assert.equal(stop.estimatedRideMinutes === null, stop.scheduledTripCount === 0);
      if (stop.estimatedRideMinutes !== null) {
        assert.ok(Number.isInteger(stop.estimatedRideMinutes));
        assert.ok(stop.estimatedRideMinutes > 0);
      }
      assert.equal(stop.itineraryStops[0].stopId, stop.stopId);
      assert.equal(
        stop.itineraryStops.at(-1).stopId,
        destination.alightingStopId
      );
      assert.ok(stop.itineraryStops.length >= 2);
      assert.ok(stop.itineraryStops.every(
        (itineraryStop, index, itinerary) =>
          index === 0 || itinerary[index - 1].stopSequence < itineraryStop.stopSequence
      ));
      assert.doesNotThrow(() => getBusGuide(generatedData, destination.id, stop.stopId));
    }
  }
});

test("観光地と停留所の写真パスがそれぞれの画像フォルダーを指している", async () => {
  for (const destination of generatedData.destinations) {
    assert.match(
      destination.image,
      destination.type === "stop"
        ? /^images\/stops\/.+\.jpg$/
        : /^images\/spots\/.+\.jpg$/
    );
    await access(new URL(`../${destination.image}`, import.meta.url));
  }
});

test("写真付き降車停留所を行き先カード一覧で選べる", () => {
  const stopDestinationMarkup = htmlFile.slice(
    htmlFile.indexOf('aria-labelledby="home-stop-destination-heading"'),
    htmlFile.indexOf('id="home-note"')
  );
  assert.match(stopDestinationMarkup, /data-i18n="stopDestinationsHeading"/);
  assert.match(stopDestinationMarkup, /data-i18n="stopDestinationsIntro"/);
  for (const destination of generatedData.destinations.filter((item) => item.type === "stop")) {
    const route = generatedData.routes.find((item) => item.routeId === destination.routeId);
    assert.ok(
      route?.destinations.some((item) => item.destinationId === destination.id),
      `${destination.alightingStopId}のGTFS到達経路が必要です`
    );
  }
});

test("人気の観光地に最寄りの降車停留所名を表示できる", () => {
  const places = generatedData.destinations.filter((destination) => destination.type !== "stop");
  assert.ok(places.length > 0);
  for (const place of places) {
    assert.ok(place.alightingNameJa, `${place.nameJa}の降車停留所名が必要です`);
    assert.ok(place.alightingNameRomanized, `${place.nameJa}の停留所ローマ字名が必要です`);
  }
  assert.equal(
    getTranslation("ja", "destinationNearestStop", { stopName: "上野公園山下" }),
    "最寄りの停留所：上野公園山下"
  );
  assert.equal(
    getTranslation("en", "destinationNearestStop", { stopName: "Ueno-Koen-Yamashita" }),
    "Nearest bus stop: Ueno-Koen-Yamashita"
  );
});

test("降車先として選べる停留所名で目的地カードを検索できる", () => {
  const destination = generatedData.destinations.find(
    (item) => item.id === "stop-0035-10"
  );
  const route = generatedData.routes.find((item) => item.routeId === destination.routeId);
  const routeDestination = route.destinations.find(
    (item) => item.destinationId === destination.id
  );
  assert.equal(matchesDestinationQuery(destination, routeDestination, "浅草寿町"), true);
  assert.equal(matchesDestinationQuery(destination, routeDestination, "浅草雷門"), false);
});

test("バスの乗り方ガイドは共通ヘッダーから開け、使用する写真が存在する", async () => {
  assert.equal([...htmlFile.matchAll(/data-ride-guide-open/g)].length, 2);
  assert.equal([...htmlFile.matchAll(/data-i18n="rideGuideButton"/g)].length, 2);
  assert.match(htmlFile, /<dialog id="ride-guide-dialog"/);
  assert.match(htmlFile, /id="ride-guide-close"/);
  assert.match(
    htmlFile,
    /src="\.\/images\/other\/11_車内設備\/next_stop_display_01\.jpg"[^>]*>[\s\S]*?<h3 data-i18n="rideGuideDisplayTitle"/
  );
  assert.match(
    htmlFile,
    /src="\.\/images\/other\/11_車内設備\/button\.jpg"[^>]*>[\s\S]*?<h3 data-i18n="rideGuideAlightTitle"/
  );
  for (const match of htmlFile.matchAll(/src="\.\/(images\/other\/[^"]+)"/g)) {
    await access(new URL(`../${match[1]}`, import.meta.url));
  }
  assert.equal([...htmlFile.matchAll(/src="\.\/images\/other\//g)].length, 4);
});

test("停留所の写真説明は写真固有の案内だけを表示する", () => {
  for (const language of ["ja", "en"]) {
    for (const stopId of ["0133-09", "0133-08", "0131-05", "0131-02"]) {
      assert.equal(
        getStopPhotoDescription(language, stopId),
        getTranslation(language, `stopDescription_${stopId.replace("-", "_")}`)
      );
    }
    assert.equal(getStopPhotoDescription(language, "0032-01"), "");
  }
  assert.match(getStopPhotoDescription("ja", "0133-08"), /京成上野駅.*正面口/);
  assert.match(getStopPhotoDescription("ja", "0131-05"), /高架下.*①〜③.*中央.*②/);
  assert.throws(() => getStopPhotoDescription("invalid", "0131-02"));
});

test("目的地検索は目的地・降車停留所だけを照合し、乗車停留所は含めない", () => {
  const matches = (destinationId, query) => {
    const destination = generatedData.destinations.find((item) => item.id === destinationId);
    const route = generatedData.routes.find((item) => item.routeId === destination.routeId);
    const routeDestination = route.destinations.find(
      (item) => item.destinationId === destination.id
    );
    return matchesDestinationQuery(destination, routeDestination, query);
  };

  assert.equal(matches("ueno-zoo", "上野公園山下"), true);
  assert.equal(matches("ueno-zoo", "yamashita ueno"), true);
  assert.equal(matches("ueno-zoo", "asakusa itchome"), false);
  assert.equal(matches("kaminarimon", "浅草雷門"), true);
  assert.equal(matches("asakusa-shrine", "kaminarimon"), true);
  assert.equal(matches("ameyoko", "存在しない場所"), false);
  assert.equal(matches("ameyoko", ""), true);

  const asakusaMatches = generatedData.destinations
    .filter((destination) => matches(destination.id, "浅草"))
    .map((destination) => destination.id);
  assert.deepEqual(asakusaMatches, [
    "asakusa-shrine",
    "kaminarimon",
    "stop-0032-04",
    "stop-0038-03",
    "stop-0035-10",
    "stop-0035-06",
    "stop-0038-02",
    "stop-0032-01"
  ]);
});

test("乗車停留所検索は日本語・ローマ字に一致し、空白区切りの語も照合する", () => {
  const stop = generatedData.routes[0].destinations[0].boardingStops[0];
  assert.equal(matchesBoardingStopQuery(stop, stop.nameJa), true);
  assert.equal(matchesBoardingStopQuery(stop, stop.nameRomanized), true);
  assert.equal(
    matchesBoardingStopQuery(stop, `${stop.nameJa} ${stop.nameRomanized.split(/\s+/)[0]}`),
    true
  );
  assert.equal(matchesBoardingStopQuery(stop, "not a stop"), false);
  assert.equal(matchesBoardingStopQuery(stop, ""), true);
});

// 目的地を通る便の表示と時刻表上の所要時間が生成データから取得できることを確認します。
function guideForStop(destination, stopId) {
  return getBusGuide(generatedData, destination.id, stopId);
}

test("画面文言を日本語と英語で取得できる", () => {
  assert.equal(getTranslation("ja", "welcomeHeading"), "はじめてでも、バスの乗り方がわかる。");
  assert.equal(getTranslation("en", "welcomeHeading"), "Ride the bus with confidence.");
  assert.equal(getTranslation("ja", "searchLabel"), "キーワードを検索");
  assert.equal(getTranslation("en", "searchLabel"), "Search by keyword");
  assert.equal(getTranslation("ja", "searchPlaceholder"), "例：浅草");
  assert.equal(getTranslation("en", "searchPlaceholder"), "e.g. Asakusa");
  assert.equal(getTranslation("ja", "guideHeading"), "バスを見つける");
  assert.equal(getTranslation("en", "guideHeading"), "Find Your Bus");
  assert.equal(getTranslation("ja", "arrivalTimeLabel"), "到着予定時刻の目安");
  assert.equal(getTranslation("en", "arrivalTimeLabel"), "Estimated arrival time");
  assert.equal(getTranslation("ja", "nearestStop"), "最寄りの停留所");
  assert.equal(getTranslation("en", "nearestStop"), "Nearest stop");
  assert.equal(getTranslation("ja", "previousBusButton"), "前の時刻に戻す");
  assert.equal(getTranslation("en", "previousBusButton"), "Show previous time");
  assert.equal(getTranslation("ja", "speakAlightingStop"), "停留所名を音声で聞く");
  assert.equal(
    getTranslation("ja", "speechStopUnavailable"),
    "読み上げる降車停留所が選択されていません。"
  );
  assert.equal(
    getTranslation("ja", "speechPlaying", { stopName: "上野公園山下" }),
    "「上野公園山下」を読み上げています。"
  );
  assert.equal(
    getTranslation("en", "speechError", { error: "audio-busy" }),
    "Could not play speech (audio-busy). Check your browser's audio settings."
  );
  assert.equal(
    getTranslation("ja", "routeMissing", { routeId: "070" }),
    "系統 070 のデータがありません。"
  );
  assert.equal(
    getTranslation("en", "routeMissing", { routeId: "070" }),
    "Route 070 is not available."
  );
  assert.equal(
    getTranslation("en", "icFare", { fare: "210" }),
    "IC card fare: JPY 210 (from GTFS)"
  );
});

test("HTMLで使うすべての翻訳キーが日本語と英語に登録されている", () => {
  for (const language of ["ja", "en"]) {
    for (const key of htmlTranslationKeys) {
      assert.doesNotThrow(() => getTranslation(language, key));
    }
  }
});

test("確認済みの乗り場だけ固定地図と徒歩ルートを表示する", () => {
  const navigation = getStopNavigation("0131-02");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.origin, "https://www.google.com");
  assert.equal(directions.pathname, "/maps/dir/");
  assert.equal(directions.searchParams.get("api"), "1");
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.get("destination"), "35.711829,139.776905");
  assert.equal(directions.searchParams.has("origin"), false);
  assert.equal(getStopNavigation("unknown"), null);
  assert.ok(generatedData.routes.some((route) =>
    route.destinations.some((destination) =>
      destination.boardingStops.some((stop) =>
        stop.stopId === "0131-02"
        && stop.latitude === 35.711829
        && stop.longitude === 139.776905
      )
    )
  ));
});

test("上野駅前⑤の地図と徒歩ルートを対応する乗り場に表示する", () => {
  const navigation = getStopNavigation("0131-05");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188e9ee1a4335d:0xdef79296d3afa637"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  const stop = getBusGuide(generatedData, "ueno-zoo", "0131-05").boardingStop;
  assert.equal(stop.nameJa, "上野駅前");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
});

test("上野松坂屋前の平井駅前方面に地図と徒歩ルートを登録する", () => {
  const navigation = getStopNavigation("2000-07");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188c2001f06955:0x25f3b3855cd1af2e"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("destination"), "35.706982,139.772549");
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  assert.equal(getStopNavigation("2000-10"), null);
  const stop = getBusGuide(generatedData, "kaminarimon", "2000-07").boardingStop;
  assert.equal(stop.nameJa, "上野松坂屋前");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
});

test("上野公園山下⑥の地図と徒歩ルートを対応する乗り場に表示する", () => {
  const navigation = getStopNavigation("0133-08");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188e9e6cd2d017:0x81afeec452f40a9"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  const stop = getBusGuide(generatedData, "stop-0131-02", "0133-08").boardingStop;
  assert.equal(stop.nameJa, "上野公園山下");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
});

test("上野公園山下⑧の地図と徒歩ルートを対応する乗り場に表示する", () => {
  const navigation = getStopNavigation("0133-09");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188e9e6a86ac6f:0x19e58e381264942d"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  const stop = getBusGuide(generatedData, "stop-2000-10", "0133-09").boardingStop;
  assert.equal(stop.nameJa, "上野公園山下");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
});

test("下谷神社前の平井駅前方面に地図と徒歩ルートを登録する", () => {
  const navigation = getStopNavigation("0601-02");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188e985c8d2bf7:0xf42cd268f615afcd"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  const stop = getBusGuide(generatedData, "kaminarimon", "0601-02").boardingStop;
  assert.equal(stop.nameJa, "下谷神社前");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
});

test("下谷神社前の上野松坂屋前方面に別の地図と徒歩ルートを登録する", () => {
  const navigation = getStopNavigation("0601-01");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188e985d950967:0x73a2691af22418a1"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  const stop = getBusGuide(generatedData, "ueno-zoo", "0601-01").boardingStop;
  assert.equal(stop.nameJa, "下谷神社前");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
  assert.notEqual(directions.searchParams.get("destination"),
    new URL(getStopNavigation("0601-02").directionsUrl).searchParams.get("destination"));
});

test("東上野六丁目の両方面にそれぞれの地図と徒歩ルートを登録する", () => {
  for (const [stopId, destinationId, placeId] of [
    ["1268-01", "kaminarimon", "0x60188ebd686921e3:0xb20ae71791947d67"],
    ["1268-02", "ueno-zoo", "0x60188ebd56a59147:0x5e2756914d1ec70d"]
  ]) {
    const navigation = getStopNavigation(stopId);
    assert.ok(navigation);
    const embed = new URL(navigation.embedUrl);
    assert.equal(embed.origin, "https://www.google.com");
    assert.equal(embed.pathname, "/maps/embed");
    assert.ok(embed.searchParams.get("pb").includes(placeId));
    const directions = new URL(navigation.directionsUrl);
    assert.equal(directions.searchParams.get("travelmode"), "walking");
    assert.equal(directions.searchParams.has("origin"), false);
    const stop = getBusGuide(generatedData, destinationId, stopId).boardingStop;
    assert.equal(stop.nameJa, "東上野六丁目");
    assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
  }
});

test("菊屋橋の両方面にそれぞれの地図と徒歩ルートを登録する", () => {
  for (const [stopId, destinationId, placeId] of [
    ["0396-01", "kaminarimon", "0x60188ebc32c34e4d:0x4b534cbc279be852"],
    ["0396-02", "ueno-zoo", "0x60188ebc31fb4667:0x891f14409034c906"]
  ]) {
    const navigation = getStopNavigation(stopId);
    assert.ok(navigation);
    const embed = new URL(navigation.embedUrl);
    assert.equal(embed.origin, "https://www.google.com");
    assert.equal(embed.pathname, "/maps/embed");
    assert.ok(embed.searchParams.get("pb").includes(placeId));
    const directions = new URL(navigation.directionsUrl);
    assert.equal(directions.searchParams.get("travelmode"), "walking");
    assert.equal(directions.searchParams.has("origin"), false);
    const stop = getBusGuide(generatedData, destinationId, stopId).boardingStop;
    assert.equal(stop.nameJa, "菊屋橋");
    assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
  }
});

test("浅草寿町の両方面にそれぞれの地図と徒歩ルートを登録する", () => {
  for (const [stopId, destinationId, placeId] of [
    ["0035-06", "kaminarimon", "0x60188ebf31c46be5:0x82645c675eddf9b8"],
    ["0035-10", "ueno-zoo", "0x60188ebed4436d47:0xc327e7b66906cc26"]
  ]) {
    const navigation = getStopNavigation(stopId);
    assert.ok(navigation);
    const embed = new URL(navigation.embedUrl);
    assert.equal(embed.origin, "https://www.google.com");
    assert.equal(embed.pathname, "/maps/embed");
    assert.ok(embed.searchParams.get("pb").includes(placeId));
    const directions = new URL(navigation.directionsUrl);
    assert.equal(directions.searchParams.get("travelmode"), "walking");
    assert.equal(directions.searchParams.has("origin"), false);
    const stop = getBusGuide(generatedData, destinationId, stopId).boardingStop;
    assert.equal(stop.nameJa, "浅草寿町");
    assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
  }
});

test("浅草一丁目の両方面にそれぞれの地図と徒歩ルートを登録する", () => {
  for (const [stopId, destinationId, placeId] of [
    ["0038-02", "kaminarimon", "0x60188ebf429309b5:0x9e74042527e29407"],
    ["0038-03", "ueno-zoo", "0x60188ebf153affaf:0x7df395ff722be580"]
  ]) {
    const navigation = getStopNavigation(stopId);
    assert.ok(navigation);
    const embed = new URL(navigation.embedUrl);
    assert.equal(embed.origin, "https://www.google.com");
    assert.equal(embed.pathname, "/maps/embed");
    assert.ok(embed.searchParams.get("pb").includes(placeId));
    const directions = new URL(navigation.directionsUrl);
    assert.equal(directions.searchParams.get("travelmode"), "walking");
    assert.equal(directions.searchParams.has("origin"), false);
    const stop = getBusGuide(generatedData, destinationId, stopId).boardingStop;
    assert.equal(stop.nameJa, "浅草一丁目");
    assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
  }
});

test("浅草雷門⑤の地図と徒歩ルートを対応する乗り場に表示する", () => {
  const navigation = getStopNavigation("0032-04");
  assert.ok(navigation);
  const embed = new URL(navigation.embedUrl);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.ok(embed.searchParams.get("pb").includes("0x60188ec725dc6865:0x4ce17343a7a05844"));
  const directions = new URL(navigation.directionsUrl);
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  assert.equal(directions.searchParams.has("origin"), false);
  const stop = getBusGuide(generatedData, "ueno-zoo", "0032-04").boardingStop;
  assert.equal(stop.nameJa, "浅草雷門");
  assert.equal(`${stop.latitude},${stop.longitude}`, directions.searchParams.get("destination"));
  assert.equal(getStopNavigation("0032-01"), null);
});

test("乗り場への案内は停留所選択とバス確認の間にあり、未登録時も続行できる", () => {
  const boardingIndex = htmlFile.indexOf('id="screen-boarding"');
  const directionsIndex = htmlFile.indexOf('id="screen-stop-directions"');
  const checkIndex = htmlFile.indexOf('id="screen-check"');
  assert.ok(boardingIndex < directionsIndex && directionsIndex < checkIndex);
  assert.equal([...htmlFile.matchAll(/data-progress-bar="\d+"/g)].length, 6);
  assert.match(htmlFile, /id="stop-directions-unavailable"[^>]*hidden/);
  assert.match(htmlFile, /id="stop-directions-map"[^>]*title=/);
  assert.match(htmlFile, /id="stop-directions-map-unavailable"[^>]*hidden/);
  assert.match(htmlFile, /id="stop-directions-photo-unavailable"[^>]*hidden/);
  assert.match(htmlFile, /id="stop-directions-link"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
});

test("写真がない乗り場でも地図と徒歩ルートを表示し、写真の表示状態を切り替える", async () => {
  const source = await readFile(new URL("../js/main.js", import.meta.url), "utf8");
  const functionSource = source.slice(
    source.indexOf("function renderStopDirections(stop) {"),
    source.indexOf("// 乗車停留所から降車停留所までの経路")
  );
  const elements = new Map();
  const state = { activeWalkingRoute: null };
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, {
          textContent: "",
          removeAttribute(name) { delete this[name]; },
          getAttribute(name) { return this[name]; }
        });
      }
      return elements.get(selector);
    }
  };
  const render = runInNewContext(`${functionSource}\nrenderStopDirections`, {
    document,
    getStopNavigation,
    stopImageById: { "0133-09": "photo.jpg" },
    unverifiedPhotoStopIds: new Set(["0133-09"]),
    walkingRouteStatusKey: "",
    get activeWalkingRoute() { return state.activeWalkingRoute; },
    currentLanguage: "ja",
    text: (key) => key
  });
  render({ stopId: "0133-09", nameJa: "上野公園山下" });
  assert.equal(elements.get("#walking-route-button").textContent, "showWalkingRoute");
  assert.equal(elements.get("#stop-directions-photo").hidden, false);
  assert.equal(elements.get("#stop-directions-photo-warning").hidden, false);
  state.activeWalkingRoute = { stopId: "0133-09", url: "walking-route-url" };
  render({ stopId: "0133-09", nameJa: "上野公園山下" });
  assert.equal(elements.get("#walking-route-button").textContent, "refreshWalkingRoute");
  render({ stopId: "0131-05", nameJa: "上野駅前" });
  assert.equal(elements.get("#walking-route-button").textContent, "showWalkingRoute");
  assert.equal(elements.get("#stop-directions-available").hidden, false);
  assert.equal(elements.get("#stop-directions-photo").hidden, true);
  assert.equal(elements.get("#stop-directions-photo").src, undefined);
  assert.equal(elements.get("#stop-directions-photo-unavailable").hidden, false);
  assert.equal(elements.get("#stop-directions-photo-warning").hidden, true);
  assert.equal(elements.get("#stop-directions-map").src, getStopNavigation("0131-05").embedUrl);
  assert.equal(elements.get("#stop-directions-link").href, getStopNavigation("0131-05").directionsUrl);
  render({ stopId: "0133-09", nameJa: "上野公園山下" });
  assert.equal(elements.get("#stop-directions-photo").hidden, false);
  assert.equal(elements.get("#stop-directions-photo-unavailable").hidden, true);
});

test("説明用ホームと6段階の案内画面はHTMLに定義する", () => {
  for (const screenName of ["welcome", "home", "boarding", "stop-directions", "check", "aboard", "complete"]) {
    assert.ok(
      htmlFile.includes(`id="screen-${screenName}"`),
      `${screenName}画面のテンプレートが必要です`
    );
  }
  assert.match(htmlFile, /id="flow-progress"/);
  assert.match(htmlFile, /id="boarding-search-slot"/);
  assert.match(htmlFile, /id="nearby-stops-button"[^>]*data-i18n="findNearbyStops"/);
  assert.ok(
    htmlFile.indexOf('id="nearest-stop-display"')
      > htmlFile.indexOf('id="nearby-stops-button"')
  );
  assert.ok(
    htmlFile.indexOf('id="nearest-stop-display"')
      < htmlFile.indexOf('id="nearby-stops-status"')
  );
  assert.match(htmlFile, /id="nearby-stops-status"[^>]*aria-live="polite"/);
  assert.equal([...htmlFile.matchAll(/type="search"/g)].length, 1);
  assert.match(
    htmlFile,
    /<label id="destination-search-label" class="search-label" for="destination-search" data-i18n="searchLabel">/
  );
  assert.doesNotMatch(htmlFile, /id="destination-search-label" class="visually-hidden"/);
  assert.doesNotMatch(htmlFile, /id="additional-headsigns"/);
  assert.match(
    htmlFile,
    /class="destination-sign-main"[\s\S]*?id="route-number"[\s\S]*?id="bus-headsign"/
  );
  const arrivalTimeIndex = htmlFile.indexOf('id="arrival-time"');
  const checkScreenIndex = htmlFile.indexOf('id="screen-check"');
  const aboardScreenIndex = htmlFile.indexOf('id="screen-aboard"');
  const aboardArrivalTimeIndex = htmlFile.indexOf('id="aboard-arrival-time"');
  const listenNoteIndex = htmlFile.indexOf('class="listen-note"');
  const aboardHeadingIndex = htmlFile.indexOf('id="aboard-heading"');
  const aboardImageIndex = htmlFile.indexOf('id="aboard-destination-art"');
  const fareSummaryIndex = htmlFile.indexOf('class="fare-summary"');
  const completeScreenIndex = htmlFile.indexOf('id="screen-complete"');
  const routeStopListIndex = htmlFile.indexOf('id="route-stop-list"');
  assert.ok(arrivalTimeIndex > checkScreenIndex && arrivalTimeIndex < aboardScreenIndex);
  assert.ok(aboardArrivalTimeIndex > aboardScreenIndex && aboardArrivalTimeIndex < completeScreenIndex);
  assert.ok(aboardHeadingIndex > aboardScreenIndex && aboardHeadingIndex < aboardImageIndex);
  assert.ok(aboardImageIndex < listenNoteIndex);
  assert.ok(listenNoteIndex < fareSummaryIndex);
  assert.ok(aboardHeadingIndex < fareSummaryIndex);
  assert.match(htmlFile, /<img id="aboard-destination-art" class="destination-photo" alt="">/);
  assert.ok(routeStopListIndex > checkScreenIndex && routeStopListIndex < aboardScreenIndex);
  assert.doesNotMatch(htmlFile, /<details class="route-details"|class="trip-endpoints"/);
  assert.doesNotMatch(htmlFile, /id="check-ride-minutes"/);
  assert.doesNotMatch(htmlFile, /id="speak-alighting-button"/);
  assert.match(htmlFile, /id="speak-alighting-soundwave"/);
  assert.match(htmlFile, /id="speech-status"[^>]*aria-live="polite"/);
  assert.match(htmlFile, /id="destination-list"/);
  assert.match(htmlFile, /id="bus-match-checkbox"/);
  assert.match(htmlFile, /id="next-bus-button"[^>]*data-i18n="nextBusButton"/);
  assert.match(htmlFile, /id="previous-bus-button"[^>]*data-i18n="previousBusButton"[^>]*disabled/);
  assert.match(htmlFile, /id="aboard-next-bus-button"[^>]*data-i18n="nextBusButton"/);
  assert.match(htmlFile, /id="aboard-previous-bus-button"[^>]*data-i18n="previousBusButton"[^>]*disabled/);
  assert.match(htmlFile, /id="welcome-action-button"/);
  assert.match(htmlFile, /class="welcome-steps"/);
  assert.doesNotMatch(htmlFile, /journey-flow|journeyFlow/);
  assert.doesNotMatch(htmlFile, /class="bus-illustration"/);
});
