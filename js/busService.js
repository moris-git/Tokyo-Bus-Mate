import { isAlightingStopAfter } from "./routeUtils.js";

const DESTINATIONS_URL = "./data/destinations.json";
const ROUTES_URL = "./data/bus-routes.json";
const SCHEDULES_URL = "./data/bus-schedules.json";
let scheduleDataPromise;

/**
 * エラーの分類コードと詳細情報を持つErrorを作ります。
 * 画面側が選択中の言語に合わせて適切な説明文を表示できます。
 *
 * @param {string} code translations.jsに登録したエラー文のキー
 * @param {Record<string, string | number>} [details] エラー文に埋め込む値
 * @returns {Error} 分類コードと詳細情報を持つエラー
 */
function createServiceError(code, details = {}) {
  const error = new Error(code);
  error.code = code;
  error.details = details;
  return error;
}

/**
 * ブラウザーで使う、加工済みの小さなJSONファイルを読み込みます。
 *
 * 巨大な元GTFSを利用者の端末へダウンロードさせず、観光地対応表と
 * GTFS加工後の路線データだけを取得します。ファイル取得とJSON解析で
 * 失敗した場合は、呼び出し元にエラーを返して画面から知らせます。
 *
 * @returns {Promise<{destinations: Array<object>, routes: Array<object>}>}
 *          目的地対応表と路線情報
 */
export async function loadBusData() {
  const [destinationsResponse, routesResponse] = await Promise.all([
    fetch(DESTINATIONS_URL),
    fetch(ROUTES_URL)
  ]);

  if (!destinationsResponse.ok) {
    throw createServiceError("destinationLoadError", { status: destinationsResponse.status });
  }

  if (!routesResponse.ok) {
    throw createServiceError("routeDataLoadError", { status: routesResponse.status });
  }

  const [destinationsData, routesData] = await Promise.all([
    destinationsResponse.json(),
    routesResponse.json()
  ]);

  if (!Array.isArray(destinationsData.destinations) || !Array.isArray(routesData.routes)) {
    throw createServiceError("invalidDataFormat");
  }

  const destinations = destinationsData.destinations.map((destination) => {
    if (destination.type !== "stop") {
      return destination;
    }

    const route = routesData.routes.find((item) => item.routeId === destination.routeId);
    const routeDestination = route?.destinations.find(
      (item) => item.destinationId === destination.id
    );
    if (!routeDestination) {
      return null;
    }
    if (!routeDestination.alightingStop || !routeDestination.boardingStops?.length) {
      throw createServiceError("invalidDataFormat");
    }

    return {
      ...destination,
      nameJa: routeDestination.alightingStop.nameJa,
      nameEn: routeDestination.alightingStop.nameRomanized
        || routeDestination.alightingStop.nameEn,
      alightingNameJa: routeDestination.alightingStop.nameJa,
      alightingNameRomanized: routeDestination.alightingStop.nameRomanized,
      directionNameJa: routeDestination.boardingStops[0].headsigns?.[0]?.headsignJa,
      boardingStopIds: routeDestination.boardingStops.map((stop) => stop.stopId)
    };
  }).filter(Boolean);

  return {
    destinations,
    routes: routesData.routes
  };
}

/**
 * バス時刻表を必要になったときだけ読み込み、同じページ内で再利用します。
 *
 * @returns {Promise<object>} GTFS運行カレンダーと停留所別時刻表
 */
export function loadBusScheduleData() {
  if (!scheduleDataPromise) {
    scheduleDataPromise = fetch(SCHEDULES_URL)
      .then((response) => {
        if (!response.ok) {
          throw createServiceError("nextBusDataLoadError", { status: response.status });
        }
        return response.json();
      })
      .then((scheduleData) => {
        if (!Array.isArray(scheduleData.schedules)
          || !Array.isArray(scheduleData.serviceCalendar?.calendar)
          || !Array.isArray(scheduleData.serviceCalendar?.calendarDates)) {
          throw createServiceError("invalidDataFormat");
        }
        return scheduleData;
      })
      .catch((error) => {
        scheduleDataPromise = null;
        throw error;
      });
  }

  return scheduleDataPromise;
}

function normalizeSearchText(value) {
  return value
    .normalize("NFKD")
    .replace(/([A-Za-z])\p{M}+/gu, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .trim();
}

function matchesSearchValues(searchValues, query) {
  const queryTokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (queryTokens.length === 0) {
    return true;
  }

  const normalizedValues = searchValues
    .filter((value) => typeof value === "string")
    .map(normalizeSearchText);
  return queryTokens.every((token) =>
    normalizedValues.some((value) => value.includes(token))
  );
}

/**
 * 目的地名・降車停留所名に対して、区切りやローマ字のアクセントに寛容な検索を行います。
 *
 * @param {object} destination 目的地対応表の項目
 * @param {object | undefined} routeDestination GTFSから生成された目的地別路線データ
 * @param {string} query 利用者が入力した検索語
 * @returns {boolean} 検索語に合致する目的地か
 */
export function matchesDestinationQuery(destination, routeDestination, query) {
  const alightingStop = routeDestination?.alightingStop;
  const searchValues = [
    destination.nameJa,
    destination.nameEn,
    destination.alightingNameJa,
    destination.alightingNameRomanized,
    alightingStop?.nameJa,
    alightingStop?.nameEn,
    alightingStop?.nameRomanized
  ];
  return matchesSearchValues(searchValues, query);
}

/**
 * 停留所名の日本語・英語・ローマ字を使って乗車停留所を検索します。
 *
 * @param {object} stop 乗車停留所
 * @param {string} query 利用者が入力した検索語
 * @returns {boolean} 検索語に合致する停留所か
 */
export function matchesBoardingStopQuery(stop, query) {
  return matchesSearchValues(
    [stop.nameJa, stop.nameEn, stop.nameRomanized],
    query
  );
}

/**
 * 利用者の位置と停留所の直線距離をメートルで返します。
 *
 * @param {{latitude: number, longitude: number}} location 現在地
 * @param {{latitude: number, longitude: number}} stop 停留所
 * @returns {number | null} 距離。座標が無効な場合はnull
 */
export function getDistanceToStop(location, stop) {
  if (!Number.isFinite(location?.latitude) || !Number.isFinite(location?.longitude)
    || !Number.isFinite(stop?.latitude) || !Number.isFinite(stop?.longitude)
    || Math.abs(location.latitude) > 90 || Math.abs(stop.latitude) > 90
    || Math.abs(location.longitude) > 180 || Math.abs(stop.longitude) > 180) {
    return null;
  }

  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(stop.latitude - location.latitude);
  const longitudeDifference = radians(stop.longitude - location.longitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(radians(location.latitude))
    * Math.cos(radians(stop.latitude))
    * Math.sin(longitudeDifference / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

/**
 * 目的地まで乗車できる停留所から、現在地に最も近い停留所を返します。
 *
 * @param {object} routeDestination 選択中の目的地に対応する検証済みデータ
 * @param {{latitude: number, longitude: number} | null} location 現在地
 * @returns {object | null} 最寄り停留所。現在地や座標が無効な場合はnull
 */
export function getNearestBoardingStop(routeDestination, location) {
  if (!location) {
    return null;
  }

  let nearestStop = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const stop of routeDestination?.boardingStops ?? []) {
    const distance = getDistanceToStop(location, stop);
    if (distance !== null && distance < nearestDistance) {
      nearestStop = stop;
      nearestDistance = distance;
    }
  }

  return nearestStop;
}

/**
 * 目的地まで乗車可能な停留所を停車順に並べます。
 *
 * @param {object} routeDestination 選択中の目的地に対応する検証済みデータ
 * @param {Set<string> | null} [availableStopIds] 表示可能な停留所ID
 * @returns {Array<object>} 目的地まで乗車可能な停留所
 */
export function getBoardingStopOptions(routeDestination, availableStopIds = null) {
  return [...routeDestination.boardingStops]
    .filter((stop) => !availableStopIds || availableStopIds.has(stop.stopId))
    .sort((first, second) => first.stopSequence - second.stopSequence);
}

/**
 * 表示可能な乗車停留所が目的地に1つ以上あるか確認します。
 *
 * @param {object | null | undefined} routeDestination 選択中の目的地に対応する検証済みデータ
 * @param {Set<string> | null} [availableStopIds] 表示可能な停留所ID
 * @returns {boolean} 表示可能な乗車停留所がある場合はtrue
 */
export function hasBoardingStopOption(routeDestination, availableStopIds = null) {
  return Boolean(routeDestination?.boardingStops?.some((stop) =>
    !availableStopIds || availableStopIds.has(stop.stopId)
  ));
}

/**
 * 目的地対応表と、GTFSから作られた路線データを結び付けます。
 *
 * 選択された目的地・路線・乗車停留所がデータに存在することを確かめ、
 * 乗車停留所の後に降車停留所がある場合だけ案内データを返します。
 * 条件に合わない場合は、誤った案内を作らず理由をエラーとして返します。
 *
 * @param {object} data loadBusData()が返す全データ
 * @param {string} destinationId 選択された観光地の識別子
 * @param {string} boardingStopId 選択された乗車停留所のGTFS ID
 * @returns {object} 画面表示に必要な路線・目的地・停留所・運賃情報
 */
export function getBusGuide(data, destinationId, boardingStopId) {
  const destination = data.destinations.find((item) => item.id === destinationId);
  if (!destination) {
    throw createServiceError("destinationMissing");
  }

  const route = data.routes.find((item) => item.routeId === destination.routeId);
  if (!route) {
    throw createServiceError("routeMissing", { routeId: destination.routeId });
  }

  const routeDestination = route.destinations.find(
    (item) => item.destinationId === destination.id
  );
  if (!routeDestination || routeDestination.alightingStopId !== destination.alightingStopId) {
    throw createServiceError("destinationNotVerified");
  }

  const boardingStop = routeDestination.boardingStops.find(
    (item) => item.stopId === boardingStopId
  );
  if (!boardingStop) {
    throw createServiceError("boardingStopNotVerified");
  }

  if (!isAlightingStopAfter(
    boardingStop.stopSequence,
    boardingStop.alightingStopSequence
  )) {
    throw createServiceError("invalidStopOrder");
  }

  // 選択された停留所から降車停留所へ順に向かう便だけの行き先表示を返します。
  const headsigns = [...(boardingStop.headsigns ?? [])]
    .filter((item) => typeof item.headsignJa === "string" && item.headsignJa.length > 0)
    .sort((first, second) => second.tripCount - first.tripCount);
  if (headsigns.length === 0) {
    throw createServiceError("tripHeadsignMissing");
  }

  return {
    route,
    destination,
    headsigns,
    headsignJa: headsigns[0].headsignJa,
    boardingStop,
    alightingStop: routeDestination.alightingStop,
    estimatedRideMinutes: boardingStop.estimatedRideMinutes,
    fare: route.fare
  };
}

/**
 * GTFSの乗車時間目安を現在時刻に加え、即時乗車を仮定した到着時刻を返します。
 *
 * @param {number | null} estimatedRideMinutes GTFSから算出した所要時間（分）
 * @param {Date} [currentTime] 到着時刻の基準となる現在時刻
 * @returns {Date | null} 計算した到着時刻。入力が無効な場合はnull
 */
export function getEstimatedArrivalTime(estimatedRideMinutes, currentTime = new Date()) {
  if (!Number.isFinite(estimatedRideMinutes) || estimatedRideMinutes <= 0
    || !(currentTime instanceof Date) || !Number.isFinite(currentTime.getTime())) {
    return null;
  }

  return new Date(currentTime.getTime() + estimatedRideMinutes * 60_000);
}

function getServiceDateParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function shiftServiceDate(dateParts, offsetDays) {
  const shifted = new Date(Date.UTC(
    Number(dateParts.year),
    Number(dateParts.month) - 1,
    Number(dateParts.day) + offsetDays
  ));
  return shifted.toISOString().slice(0, 10).replaceAll("-", "");
}

function isServiceActiveOnDate(serviceId, serviceDate, serviceCalendar) {
  const exception = serviceCalendar.calendarDates?.find((item) =>
    item.service_id === serviceId && item.date === serviceDate
  );
  if (exception?.exception_type === "1") {
    return true;
  }
  if (exception?.exception_type === "2") {
    return false;
  }

  const service = serviceCalendar.calendar?.find((item) => item.service_id === serviceId);
  if (!service || serviceDate < service.start_date || serviceDate > service.end_date) {
    return false;
  }

  const weekdayNames = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday"
  ];
  const year = Number(serviceDate.slice(0, 4));
  const month = Number(serviceDate.slice(4, 6)) - 1;
  const day = Number(serviceDate.slice(6, 8));
  const weekday = weekdayNames[new Date(Date.UTC(year, month, day)).getUTCDay()];
  return service[weekday] === "1";
}

/**
 * 選択中の停留所・目的地に合う、現在時刻以降のGTFS運行便を返します。
 *
 * @param {object} guide getBusGuideが返す案内
 * @param {object} serviceCalendar GTFSのcalendar.txtとcalendar_dates.txt
 * @param {Date} [currentTime] 現在時刻
 * @param {Date} [afterTime] この時刻より後の便を検索するための下限
 * @returns {{departureTime: Date, arrivalTime: Date} | null} 次の便。該当便がない場合はnull
 */
export function getNextScheduledBus(
  guide,
  scheduleData,
  currentTime = new Date(),
  afterTime = currentTime
) {
  const stopSchedule = scheduleData?.schedules?.find((item) =>
    item.routeId === guide?.route?.routeId
    && item.destinationId === guide?.destination?.id
    && item.boardingStopId === guide?.boardingStop?.stopId
  );
  const serviceCalendar = scheduleData?.serviceCalendar;
  if (!Array.isArray(stopSchedule?.scheduledTrips) || !serviceCalendar
    || !(currentTime instanceof Date) || !Number.isFinite(currentTime.getTime())
    || !(afterTime instanceof Date) || !Number.isFinite(afterTime.getTime())) {
    return null;
  }

  const searchAfter = new Date(Math.max(currentTime.getTime(), afterTime.getTime()));
  const dateParts = getServiceDateParts(searchAfter);
  const serviceTrips = stopSchedule.scheduledTrips;
  let nextBus = null;

  // 前日の24時超えの便と、週次運行の次便も検索できるよう日付範囲を設けます。
  for (let offsetDays = -1; offsetDays <= 8; offsetDays += 1) {
    const serviceDate = shiftServiceDate(dateParts, offsetDays);
    const serviceDayStart = Date.UTC(
      Number(serviceDate.slice(0, 4)),
      Number(serviceDate.slice(4, 6)) - 1,
      Number(serviceDate.slice(6, 8))
    ) - 9 * 60 * 60 * 1000;

    for (const trip of serviceTrips) {
      if (!isServiceActiveOnDate(trip.serviceId, serviceDate, serviceCalendar)) {
        continue;
      }

      const departureTime = new Date(
        serviceDayStart + trip.departureTimeSeconds * 1000
      );
      if (departureTime <= searchAfter
        || (nextBus && departureTime >= nextBus.departureTime)) {
        continue;
      }

      nextBus = {
        departureTime,
        arrivalTime: new Date(serviceDayStart + trip.arrivalTimeSeconds * 1000)
      };
    }
  }

  return nextBus;
}

