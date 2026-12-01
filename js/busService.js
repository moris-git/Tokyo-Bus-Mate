import { isAlightingStopAfter } from "./routeUtils.js";

const DESTINATIONS_URL = "./data/destinations.json";
const ROUTES_URL = "./data/bus-routes.json";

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

  return {
    destinations: destinationsData.destinations,
    routes: routesData.routes
  };
}

function normalizeSearchText(value) {
  return value
    .normalize("NFKD")
    .replace(/([A-Za-z])\p{M}+/gu, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .trim();
}

/**
 * 目的地名・乗降停留所名に対して、区切りやローマ字のアクセントに寛容な検索を行います。
 *
 * @param {object} destination 目的地対応表の項目
 * @param {object | undefined} routeDestination GTFSから生成された目的地別路線データ
 * @param {string} query 利用者が入力した検索語
 * @returns {boolean} 検索語に合致する目的地か
 */
export function matchesDestinationQuery(destination, routeDestination, query) {
  const queryTokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (queryTokens.length === 0) {
    return true;
  }

  const stops = [
    ...(routeDestination?.boardingStops ?? []),
    routeDestination?.alightingStop
  ].filter(Boolean);
  const searchValues = [
    destination.nameJa,
    destination.nameEn,
    destination.alightingNameJa,
    destination.alightingNameRomanized,
    ...stops.flatMap((stop) => [
      stop.nameJa,
      stop.nameEn,
      stop.nameRomanized
    ])
  ];
  const normalizedValues = searchValues
    .filter((value) => typeof value === "string")
    .map(normalizeSearchText);

  return queryTokens.every((token) =>
    normalizedValues.some((value) => value.includes(token))
  );
}

/**
 * 路線データ内の全停留所を停車順に並べ、目的地まで乗車可能かを付けます。
 *
 * @param {object} route 選択中の路線
 * @param {object} routeDestination 選択中の目的地に対応する検証済みデータ
 * @returns {Array<{stop: object, isAvailable: boolean}>} 路線上の全停留所と乗車可否
 */
export function getBoardingStopOptions(route, routeDestination) {
  const allStops = new Map();
  for (const destination of route.destinations) {
    for (const boardingStop of destination.boardingStops) {
      allStops.set(boardingStop.stopId, allStops.get(boardingStop.stopId) ?? boardingStop);
      for (const stop of boardingStop.itineraryStops) {
        allStops.set(stop.stopId, allStops.get(stop.stopId) ?? stop);
      }
    }
  }

  const availableStops = new Map(
    routeDestination.boardingStops.map((stop) => [stop.stopId, stop])
  );
  return [...allStops.values()]
    .sort((first, second) => first.stopSequence - second.stopSequence)
    .map((stop) => ({
      stop: availableStops.get(stop.stopId) ?? stop,
      isAvailable: availableStops.has(stop.stopId)
    }));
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
 * GTFSの停留所間所要時間を、バス確認画面を開いた時刻に加えます。
 * 所要時間や基準時刻が無効な場合は、到着時刻を推測せずnullを返します。
 *
 * @param {number | null} estimatedRideMinutes GTFSから算出した所要時間（分）
 * @param {Date} [currentTime] 到着時刻の基準となる現在時刻
 * @returns {Date | null} 計算した到着予定時刻
 */
export function getEstimatedArrivalTime(estimatedRideMinutes, currentTime = new Date()) {
  if (!Number.isFinite(estimatedRideMinutes) || estimatedRideMinutes <= 0
    || !(currentTime instanceof Date) || !Number.isFinite(currentTime.getTime())) {
    return null;
  }

  return new Date(currentTime.getTime() + estimatedRideMinutes * 60_000);
}
