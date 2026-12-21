import {
  getBoardingStopOptions,
  getBusGuide,
  getDistanceToStop,
  hasBoardingStopOption,
  getNearestBoardingStop,
  getNextScheduledBus,
  loadBusScheduleData,
  loadBusData,
  matchesBoardingStopQuery,
  matchesDestinationQuery
} from "./busService.js";
import { getStopPhotoDescription, getTranslation } from "./translations.js";
import { getStopNavigation, getWalkingRouteEmbedUrl } from "./stopNavigation.js";
import { createRideLocationTracker } from "./rideLocation.js";

// HTMLに定義した要素を取得し、画面更新とユーザー操作で共有します。
const page = document.querySelector(".page");
const homeBranding = document.querySelector("#home-branding");
const flowHeader = document.querySelector("#flow-header");
const backButton = document.querySelector("#back-button");
const welcomeActionButton = document.querySelector("#welcome-action-button");
const destinationSearch = document.querySelector("#destination-search");
const destinationSearchBox = document.querySelector("#destination-search-box");
const destinationSearchLabel = document.querySelector("#destination-search-label");
const homeHero = document.querySelector(".home-hero");
const boardingSearchSlot = document.querySelector("#boarding-search-slot");
const destinationList = document.querySelector("#destination-list");
const destinationCount = document.querySelector("#destination-count");
const stopDestinationSection = document.querySelector("#stop-destination-section");
const stopDestinationList = document.querySelector("#stop-destination-list");
const stopDestinationCount = document.querySelector("#stop-destination-count");
const emptyDestinations = document.querySelector("#empty-destinations");
const boardingStopList = document.querySelector("#boarding-stop-list");
const nearestStopDisplay = document.querySelector("#nearest-stop-display");
const emptyBoardingStops = document.querySelector("#empty-boarding-stops");
const nearbyStopsButton = document.querySelector("#nearby-stops-button");
const nearbyStopsStatus = document.querySelector("#nearby-stops-status");
const statusMessage = document.querySelector("#status-message");
const homeActionButton = document.querySelector("#home-action-button");
const flowActionButton = document.querySelector("#flow-action-button");
const flowActionLabel = document.querySelector("#flow-action-label");
const nextBusButtons = [
  document.querySelector("#next-bus-button")
];
const previousBusButtons = [
  document.querySelector("#previous-bus-button")
];
const speakAlightingSoundwave = document.querySelector("#speak-alighting-soundwave");
const speechStatus = document.querySelector("#speech-status");
const rideGuideDialog = document.querySelector("#ride-guide-dialog");
const rideGuideCloseButton = document.querySelector("#ride-guide-close");
const screenNames = ["welcome", "home", "boarding", "stop-directions", "check", "aboard"];
const stepByScreen = { home: 1, boarding: 2, "stop-directions": 3, check: 4, aboard: 5 };
const destinationArt = {
  "ueno-zoo": "🐼",
  "ueno-station": "🚉",
  ameyoko: "🛍️",
  "asakusa-shrine": "⛩️",
  kaminarimon: "🏮"
};
const stopImageById = {
  "0032-04": "09_asakusa-raimon/A_horizontal_01.jpg",
  "0038-03": "08_asakusa-1/A_horizontal_02.jpg",
  "0035-10": "07_asakusa-kotobukicho/A_horizontal_01.jpg",
  "0396-02": "06_kikuyabashi/A_horizontal_01.jpg",
  "1268-02": "05_higashi-ueno-6/A_horizontal_01.jpg",
  "0601-01": "04_shitaya-jinja/A_horizontal_01.jpg",
  "0133-09": "02_ueno-koen-yamashita/A_vertical_01.jpg",
  "2000-10": "01_ueno-matsuzakaya/A_horizontal_01.jpg",
  "2000-07": "01_ueno-matsuzakaya/B_vertical_01.jpg",
  "0133-08": "02_ueno-koen-yamashita/B_vertical_01.jpg",
  "0131-02": "03_ueno-station/B_vertical_01.jpg",
  "0601-02": "04_shitaya-jinja/B_vertical_01.jpg",
  "1268-01": "05_higashi-ueno-6/B_vertical_01.jpg",
  "0396-01": "06_kikuyabashi/B_vertical_01.jpg",
  "0035-06": "07_asakusa-kotobukicho/A_horizontal_02.jpg",
  "0038-02": "08_asakusa-1/B_vertical_01.jpg",
  "0032-01": "09_asakusa-raimon/A_horizontal_02.jpg"
};
// 0131-05は写真の対応を確認中ですが、停留所の選択肢からは除外しません。
const stopImageIds = new Set([...Object.keys(stopImageById), "0131-05"]);
// 写真と選択した乗り場の対応を確認するまで注意を表示します。
const unverifiedPhotoStopIds = new Set([
  "0601-01", "0601-02", "1268-01", "1268-02", "0396-02", "0035-10", "0038-03",
  "0032-04", "0133-09"
]);
const actionLabels = {
  boarding: "confirmBoardingStop",
  "stop-directions": "stopDirectionsContinue",
  check: "foundMyBus",
  aboard: "returnHome"
};

// 読み込み済みデータ、選択内容、現在の案内画面を保持します。
let busData;
let currentLanguage = "en";
let currentScreen = "welcome";
let currentDestinationId = "";
let currentBoardingStopId = "";
let currentGuide = null;
let selectedNextBus = null;
let nextBusSearchAttempted = false;
let nextBusLoading = false;
let nextBusLoadFailed = false;
let nextBusRequestId = 0;
let previousArrivalStates = [];
let currentError = null;
let currentErrorIncludesServerHint = false;
let homeSearchQuery = "";
let boardingStopOptions = [];
let currentLocation = null;
let nearbyStopsStatusKey = "";
let nearbyStopsRequestId = 0;
let walkingRouteRequestId = 0;
let walkingRouteStatusKey = "";
let activeWalkingRoute = null;
let rideLocationState = { active: false, statusKey: "rideLocationIdle", index: null };
const rideLocationTracker = createRideLocationTracker(navigator.geolocation, (state) => {
  rideLocationState = state;
  renderRideLocation();
});

// 選択中の言語で翻訳文を取得します。
function text(key, values = {}) {
  return getTranslation(currentLanguage, key, values);
}

function updateSelectionIndicator(indicator, isSelected) {
  indicator.classList.toggle("is-selected", isSelected);
  indicator.replaceChildren();
  if (isSelected) {
    const check = document.createElement("span");
    check.className = "selection-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    indicator.append(check);
  }

  const label = document.createElement("span");
  label.textContent = text(isSelected ? "selected" : "choose");
  indicator.append(label);
}

function createSelectionIndicator(isSelected) {
  const indicator = document.createElement("span");
  indicator.className = "selection-indicator";
  updateSelectionIndicator(indicator, isSelected);
  return indicator;
}

function renderNearbyStopsStatus() {
  nearbyStopsStatus.textContent = nearbyStopsStatusKey
    ? text(nearbyStopsStatusKey)
    : "";
}

function resetNearbyStops() {
  nearbyStopsRequestId += 1;
  currentLocation = null;
  nearbyStopsStatusKey = "";
  nearbyStopsButton.disabled = false;
  nearestStopDisplay.replaceChildren();
  nearestStopDisplay.hidden = true;
  renderNearbyStopsStatus();
}

function formatStopDistance(distance) {
  if (distance < 1000) {
    return text("stopDistanceMeters", {
      distance: Math.round(distance).toLocaleString(currentLanguage === "ja" ? "ja-JP" : "en-GB")
    });
  }

  return text("stopDistanceKilometers", {
    distance: (distance / 1000).toLocaleString(
      currentLanguage === "ja" ? "ja-JP" : "en-GB",
      { maximumFractionDigits: 1 }
    )
  });
}

function formatClockTime(date) {
  return new Intl.DateTimeFormat(currentLanguage === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(date);
}

function formatScheduledDate(date, now = new Date()) {
  const locale = currentLanguage === "ja" ? "ja-JP" : "en-GB";
  const dateFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
  });
  if (dateFormat.format(date) === dateFormat.format(now)) {
    return "";
  }
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Tokyo", year: "numeric", month: "short", day: "numeric"
  }).format(date);
}

// HTMLの翻訳対象、入力ヒント、アクセシビリティラベルを選択言語に更新します。
function updateStaticText(language) {
  currentLanguage = language;
  document.documentElement.lang = language;
  document.title = text("pageTitle");

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = text(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.setAttribute("placeholder", text(element.dataset.i18nPlaceholder));
  });
  document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
    element.setAttribute("aria-label", text(element.dataset.i18nAriaLabel));
  });
  document.querySelectorAll("[data-language]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.language === language));
  });

  renderDestinations();
  if (busData && currentScreen === "boarding") {
    populateBoardingStops(currentBoardingStopId);
  }
  renderNearbyStopsStatus();
  renderStatusMessage();
  renderCurrentScreen();
  updateSpeechSupportStatus();
}

// 英語表示ではGTFSの英訳から説明語を除いたローマ字を優先して停留所名を表示します。
function getRomanizedStopName(stop) {
  return stop.nameRomanized
    || stop.nameEn?.split(/\s+\(/, 1)[0].trim()
    || stop.nameJa;
}

// 既存の確認・完了画面では、日本語名とGTFS英訳の表示を従来どおり維持します。
function displayStopName(stop) {
  return currentLanguage === "en" && stop.nameEn ? stop.nameEn : stop.nameJa;
}

// 音声合成と日本語用の発話オブジェクトが両方利用できるブラウザーか確認します。
function supportsSpeechSynthesis() {
  return typeof window.speechSynthesis?.speak === "function"
    && typeof window.SpeechSynthesisUtterance === "function";
}

// 非対応環境ではボタンを無効にし、理由を読み上げ可能なステータス欄へ表示します。
function updateSpeechSupportStatus() {
  const isSupported = supportsSpeechSynthesis();
  speakAlightingSoundwave.disabled = !isSupported;
  if (!isSupported) {
    speechStatus.textContent = text("speechNotSupported");
  }
}

// 選択中の降車停留所の日本語名を、利用者のクリックを受けて一度だけ読み上げます。
function readAlightingStop() {
  if (!supportsSpeechSynthesis()) {
    updateSpeechSupportStatus();
    return;
  }

  if (!currentGuide?.alightingStop?.nameJa) {
    speechStatus.textContent = text("speechStopUnavailable");
    return;
  }

  // 連続操作で発話が重ならないよう、前の読み上げを止めてから新しい発話を開始します。
  window.speechSynthesis.cancel();
  const utterance = new window.SpeechSynthesisUtterance(currentGuide.alightingStop.nameJa);
  utterance.lang = "ja-JP";
  utterance.rate = 0.9;
  utterance.onstart = () => {
    speechStatus.textContent = text("speechPlaying", {
      stopName: currentGuide.alightingStop.nameJa
    });
  };
  utterance.onend = () => {
    speechStatus.textContent = text("speechFinished", {
      stopName: currentGuide.alightingStop.nameJa
    });
  };
  utterance.onerror = (event) => {
    // 利用者の再操作や画面移動による停止は通常操作なので、再生エラーとして扱いません。
    if (event.error === "canceled" || event.error === "interrupted") {
      return;
    }

    speechStatus.textContent = text("speechError", {
      error: event.error || "unknown"
    });
  };
  window.speechSynthesis.speak(utterance);
}

// 目的地名と乗降停留所名を使い、検索語の順序や表記ゆれを許容して絞り込みます。
function destinationMatchesQuery(destination, query) {
  const { routeDestination } = getRouteDestination(destination);
  return matchesDestinationQuery(destination, routeDestination, query);
}

function selectDestination(destination) {
  const isSelected = currentDestinationId === destination.id;
  currentDestinationId = isSelected ? "" : destination.id;
  currentBoardingStopId = "";
  currentGuide = null;
  renderDestinations();
  updateActionState();
}

function createDestinationCard(destination) {
  const isSelected = destination.id === currentDestinationId;
  const isStop = destination.type === "stop";
  const nearestStopName = !isStop
    ? currentLanguage === "en"
      ? destination.alightingNameRomanized || destination.alightingNameJa
      : destination.alightingNameJa
    : "";
  const card = document.createElement("button");
  card.type = "button";
  card.className = isStop ? "destination-card stop-destination-card" : "destination-card";
  card.setAttribute("aria-pressed", String(isSelected));
  const ariaLabelParts = [
    destination.nameEn || destination.nameJa,
    destination.nameJa
  ];
  if (nearestStopName) {
    ariaLabelParts.push(text("destinationNearestStop", { stopName: nearestStopName }));
  }
  if (isStop && destination.directionNameJa) {
    ariaLabelParts.push(text("stopDestinationDirection", { direction: destination.directionNameJa }));
  }
  ariaLabelParts.push(isSelected ? text("selected") : text("choose"));
  card.setAttribute("aria-label", ariaLabelParts.join(", "));
  card.addEventListener("click", () => selectDestination(destination));

  if (isStop) {
    const icon = document.createElement("span");
    icon.className = "stop-destination-icon";
    icon.textContent = "🚏";
    icon.setAttribute("aria-hidden", "true");
    card.append(icon);
  } else {
    const image = document.createElement("img");
    image.className = "destination-image";
    image.src = `./${destination.image}`;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.setAttribute("aria-hidden", "true");
    card.append(image);
  }

  const content = document.createElement("span");
  content.className = "destination-card-content";
  const japaneseName = document.createElement("span");
  japaneseName.className = "destination-name-ja";
  japaneseName.textContent = destination.nameJa;
  const englishName = document.createElement("span");
  englishName.className = "destination-name-en";
  englishName.textContent = destination.nameEn || destination.nameJa;
  content.append(japaneseName, englishName);
  if (nearestStopName) {
    const nearestStop = document.createElement("span");
    nearestStop.className = "destination-nearest-stop";
    nearestStop.textContent = text("destinationNearestStop", { stopName: nearestStopName });
    content.append(nearestStop);
  }
  if (isStop && destination.directionNameJa) {
    const direction = document.createElement("span");
    direction.className = "destination-direction";
    direction.textContent = text("stopDestinationDirection", {
      direction: destination.directionNameJa
    });
    content.append(direction);
  }
  card.append(content, createSelectionIndicator(isSelected));
  return card;
}

// 検索結果を観光地と降車停留所に分け、どちらも選択可能なカードとして表示します。
function renderDestinations() {
  if (!busData) {
    return;
  }

  const query = destinationSearch.value.trim().toLocaleLowerCase();
  const selectableDestinations = busData.destinations.filter((destination) => {
    if (destination.type !== "stop") {
      return true;
    }
    const { routeDestination } = getRouteDestination(destination);
    return hasBoardingStopOption(routeDestination, stopImageIds);
  });
  const matches = selectableDestinations.filter((destination) =>
    destinationMatchesQuery(destination, query)
  );
  const places = matches.filter((destination) => destination.type !== "stop");
  const stops = query ? matches.filter((destination) => destination.type === "stop") : [];
  stopDestinationSection.hidden = !query;
  destinationList.replaceChildren(...places.map(createDestinationCard));
  stopDestinationList.replaceChildren(...stops.map(createDestinationCard));

  destinationCount.textContent = text("placeCount", {
    count: places.length
  });
  stopDestinationCount.textContent = text("placeCount", {
    count: stops.length
  });
  emptyDestinations.hidden = query.length === 0 || matches.length > 0;
  updateActionState();
}

// 選択中の目的地と、それに対応する検証済み路線情報を取得します。
function getSelectedDestination() {
  return busData?.destinations.find((destination) => destination.id === currentDestinationId);
}

function getRouteDestination(destination) {
  const route = busData?.routes.find((item) => item.routeId === destination?.routeId);
  const routeDestination = route?.destinations.find(
    (item) => item.destinationId === destination?.id
  );
  return { route, routeDestination };
}

// 選択した目的地まで乗車できる停留所だけを表示します。
function populateBoardingStops(selectedStopId = "") {
  const destination = getSelectedDestination();
  const { route, routeDestination } = getRouteDestination(destination);
  if (!destination || !route || !routeDestination) {
    const error = new Error("destinationRouteMissing");
    error.code = "destinationRouteMissing";
    throw error;
  }

  document.querySelector("#boarding-destination-name").textContent =
    currentLanguage === "en" ? destination.nameEn : destination.nameJa;
  const destinationArtElement = document.querySelector("#boarding-destination-art");
  destinationArtElement.className = `mini-art destination-art--${destination.id}`;
  destinationArtElement.textContent = destinationArt[destination.id] ?? "📍";
  boardingStopList.replaceChildren();
  nearestStopDisplay.replaceChildren();
  const stopsInRouteOrder = getBoardingStopOptions(routeDestination, stopImageIds);
  const nearestStop = getNearestBoardingStop(
    { boardingStops: stopsInRouteOrder },
    currentLocation
  );
  boardingStopOptions = stopsInRouteOrder;
  for (const stop of stopsInRouteOrder) {
    const isUenoZooStationPhoto = destination.id === "ueno-zoo" && stop.stopId === "0131-05";
    const imagePath = isUenoZooStationPhoto
      ? "03_ueno-station/A_horizontal_01.jpg"
      : stopImageById[stop.stopId];
    const card = document.createElement("div");
    card.className = "boarding-stop-card";
    const isNearestStop = stop.stopId === nearestStop?.stopId;
    if (isNearestStop) {
      card.classList.add("is-nearest");
    }
    const option = document.createElement("button");
    option.type = "button";
    option.className = "boarding-stop-option";
    option.dataset.stopId = stop.stopId;
    option.setAttribute("aria-pressed", String(stop.stopId === selectedStopId));
    option.addEventListener("click", () => {
      currentBoardingStopId = currentBoardingStopId === stop.stopId ? "" : stop.stopId;
      currentGuide = null;
      renderBoardingStops();
    });

    if (imagePath) {
      const thumbnail = document.createElement("img");
      thumbnail.className = "stop-thumbnail";
      thumbnail.src = `./images/stops/${imagePath}`;
      thumbnail.alt = "";
      thumbnail.loading = "lazy";
      thumbnail.decoding = "async";
      thumbnail.setAttribute("aria-hidden", "true");
      option.append(thumbnail);
    }
    const copy = document.createElement("span");
    copy.className = "stop-copy";
    if (isNearestStop) {
      const nearestBadge = document.createElement("span");
      nearestBadge.className = "nearest-stop-badge";
      nearestBadge.textContent = text("nearestStop");
      copy.append(nearestBadge);
    }
    const romanizedName = document.createElement("strong");
    romanizedName.textContent = `${stop.nameJa} (${getRomanizedStopName(stop)})`;
    copy.append(romanizedName);
    if (!imagePath) {
      const photoStatus = document.createElement("small");
      photoStatus.className = "stop-photo-status";
      photoStatus.textContent = text("photoComingSoon");
      copy.append(photoStatus);
    } else if (destination.id !== "ueno-zoo" && unverifiedPhotoStopIds.has(stop.stopId)) {
      const photoStatus = document.createElement("small");
      photoStatus.className = "stop-photo-status";
      photoStatus.textContent = text("stopPhotoUnverifiedShort");
      copy.append(photoStatus);
    }
    if (isNearestStop && currentLocation) {
      const distance = getDistanceToStop(currentLocation, stop);
      if (distance !== null) {
        const distanceLabel = document.createElement("small");
        distanceLabel.className = "stop-distance";
        distanceLabel.textContent = formatStopDistance(distance);
        copy.append(distanceLabel);
      }
    }
    option.append(copy);
    option.append(createSelectionIndicator(stop.stopId === selectedStopId));

    const locationHint = document.createElement("div");
    locationHint.className = "stop-location-hint";
    locationHint.hidden = !imagePath;
    const locationToggle = document.createElement("button");
    locationToggle.type = "button";
    locationToggle.className = "stop-location-toggle";
    const zoomIcon = document.createElement("span");
    zoomIcon.className = "stop-zoom-icon";
    zoomIcon.setAttribute("aria-hidden", "true");
    zoomIcon.textContent = "+";
    locationToggle.append(zoomIcon);
    locationToggle.setAttribute("aria-label",
      text("stopLocationToggleLabel", { stopName: stop.nameJa })
    );
    locationToggle.addEventListener("click", () => {
      const modal = document.createElement("dialog");
      modal.className = "stop-image-modal";
      modal.setAttribute("aria-labelledby", "stop-image-modal-title");

      const modalContent = document.createElement("div");
      modalContent.className = "stop-image-modal-content";
      const heading = document.createElement("div");
      heading.className = "stop-image-modal-heading";
      const title = document.createElement("h2");
      title.id = "stop-image-modal-title";
      title.textContent = currentLanguage === "en"
        ? `${getRomanizedStopName(stop)} (${stop.nameJa})`
        : stop.nameJa;
      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "stop-image-modal-close";
      closeButton.textContent = "×";
      closeButton.setAttribute("aria-label", text("stopPhotoClose"));
      closeButton.addEventListener("click", () => modal.close());
      heading.append(title, closeButton);

      const img = document.createElement("img");
      img.src = `./images/stops/${imagePath}`;
      img.alt = stop.nameJa;
      modalContent.append(heading, img);
      const description = getStopPhotoDescription(currentLanguage, stop.stopId);
      if (description) {
        const descriptionElement = document.createElement("p");
        descriptionElement.className = "stop-image-description";
        descriptionElement.textContent = description;
        modalContent.append(descriptionElement);
      }

      modal.append(modalContent);
      document.body.append(modal);
      modal.addEventListener("close", () => modal.remove());
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.close();
      });
      modal.showModal();
    });
    locationHint.append(locationToggle);

    card.append(option, locationHint);
    if (stop.stopId === nearestStop?.stopId) {
      nearestStopDisplay.append(card);
    } else {
      boardingStopList.append(card);
    }
  }
  nearestStopDisplay.hidden = !nearestStop;

  currentBoardingStopId = stopsInRouteOrder.some((stop) =>
    stop.stopId === selectedStopId
  ) ? selectedStopId : "";
  renderBoardingStops();
}

// 停留所候補の選択状態を、現在選ばれているIDに合わせて表示します。
function renderBoardingStops() {
  const cards = [
    ...nearestStopDisplay.querySelectorAll(".boarding-stop-card"),
    ...boardingStopList.querySelectorAll(".boarding-stop-card")
  ];
  const stopsById = new Map(
    boardingStopOptions.map((stop) => [stop.stopId, stop])
  );
  let visibleCount = 0;
  let visibleColumnIndex = 0;
  cards.forEach((card) => {
    const button = card.querySelector(".boarding-stop-option");
    const stop = stopsById.get(button.dataset.stopId);
    const matches = stop && matchesBoardingStopQuery(stop, destinationSearch.value);
    card.hidden = !matches;
    const isNearestStop = card.classList.contains("is-nearest");
    card.classList.toggle(
      "is-right-column",
      Boolean(matches && !isNearestStop && visibleColumnIndex % 2 === 1)
    );
    if (matches) {
      visibleCount += 1;
      if (!isNearestStop) {
        visibleColumnIndex += 1;
      }
    }
    button.setAttribute("aria-pressed", String(button.dataset.stopId === currentBoardingStopId));
    updateSelectionIndicator(
      button.querySelector(".selection-indicator"),
      button.dataset.stopId === currentBoardingStopId
    );
  });
  nearestStopDisplay.hidden = !nearestStopDisplay.querySelector(
    ".boarding-stop-card:not([hidden])"
  );
  if (currentBoardingStopId) {
    const selectedStop = stopsById.get(currentBoardingStopId);
    if (!selectedStop || !matchesBoardingStopQuery(selectedStop, destinationSearch.value)) {
      currentBoardingStopId = "";
    }
  }
  emptyBoardingStops.hidden = visibleCount > 0;
  updateActionState();
}

function renderScheduledTimes(boardingStop, alightingStop) {
  const now = new Date();
  for (const [selector, date] of [
    ["#departure-date", selectedNextBus?.departureTime],
    ["#arrival-date", selectedNextBus?.arrivalTime]
  ]) {
    const dateElement = document.querySelector(selector);
    dateElement.textContent = date ? formatScheduledDate(date, now) : "";
    dateElement.hidden = !dateElement.textContent;
  }
  document.querySelector("#departure-time").textContent = selectedNextBus
    ? formatClockTime(selectedNextBus.departureTime) : "--:--";
  document.querySelector("#arrival-time").textContent = selectedNextBus
    ? formatClockTime(selectedNextBus.arrivalTime) : "--:--";
  document.querySelector("#departure-stop-name").textContent = displayStopName(boardingStop);
  document.querySelector("#arrival-stop-name").textContent = displayStopName(alightingStop);
  document.querySelector("#arrival-time-note").textContent = nextBusLoading
    ? text("nextBusLoading")
    : nextBusLoadFailed
      ? text("timetableLoadFailed")
      : selectedNextBus
        ? text("timetableNote")
        : nextBusSearchAttempted
          ? text("nextBusUnavailableNote")
          : text("nextBusLoading");
}

function renderFare(fare) {
  const locale = currentLanguage === "ja" ? "ja-JP" : "en-US";
  const amount = `￥${fare.price.toLocaleString(locale)}`;
  const note = fare.icPrice === null
    ? text("fareNotSpecified")
    : text("icFare", { fare: fare.icPrice.toLocaleString(locale) });
  document.querySelector("#check-fare-amount").textContent = amount;
  document.querySelector("#check-fare-note").textContent = note;
}

function renderDestinationPhoto(destination) {
  const art = document.querySelector("#aboard-destination-art");
  art.hidden = destination.type === "stop";
  if (art.hidden) {
    art.removeAttribute("src");
    art.alt = "";
    return;
  }
  art.src = `./${destination.image}`;
  art.alt = currentLanguage === "en"
    ? `${destination.nameEn} photo`
    : `${destination.nameJa}の写真`;
}

// 選択内容から案内を組み立て、バス確認・降車案内・旅程画面へ反映します。
function renderGuide() {
  if (!currentGuide) {
    return;
  }

  const {
    destination,
    route,
    headsignJa,
    boardingStop,
    alightingStop
  } = currentGuide;
  if (currentScreen === "stop-directions") {
    renderStopDirections(boardingStop);
  }
  // 停留所を切り替えたとき、前の停留所名に関する再生結果を残さないようにします。
  speechStatus.textContent = supportsSpeechSynthesis()
    ? ""
    : text("speechNotSupported");
  document.querySelector("#boarding-destination-name").textContent =
    currentLanguage === "en" ? destination.nameEn : destination.nameJa;
  const boardingArt = document.querySelector("#boarding-destination-art");
  boardingArt.className = `mini-art destination-art--${destination.id}`;
  boardingArt.textContent =
    destinationArt[destination.id] ?? "📍";
  document.querySelector("#route-number").textContent = route.routeShortName;
  document.querySelector("#bus-headsign").textContent = headsignJa;
  renderScheduledTimes(boardingStop, alightingStop);
  previousBusButtons.forEach((button) => {
    button.disabled = nextBusLoading || previousArrivalStates.length === 0;
  });
  renderDestinationPhoto(destination);
  const primaryAlightingName = currentLanguage === "en"
    ? getRomanizedStopName(alightingStop)
    : alightingStop.nameJa;
  const secondaryAlightingName = currentLanguage === "en"
    ? alightingStop.nameJa
    : getRomanizedStopName(alightingStop);
  const aboardHeading = document.querySelector("#aboard-heading");
  aboardHeading.textContent = primaryAlightingName;
  aboardHeading.lang = currentLanguage;
  const alightingNameSecondary = document.querySelector("#alighting-name-secondary");
  alightingNameSecondary.textContent = secondaryAlightingName;
  alightingNameSecondary.lang = currentLanguage === "en" ? "ja" : "en";

  renderFare(currentGuide.fare);

  renderRouteStops(document.querySelector("#route-stop-list"));
  renderRideLocation();
}

// 登録済みの乗り場だけ、写真とGoogleマップの固定地図・徒歩ルートを表示します。
function renderStopDirections(stop) {
  const navigation = getStopNavigation(stop.stopId);
  const available = document.querySelector("#stop-directions-available");
  const unavailable = document.querySelector("#stop-directions-unavailable");
  const map = document.querySelector("#stop-directions-map");
  const mapUnavailable = document.querySelector("#stop-directions-map-unavailable");
  const photo = document.querySelector("#stop-directions-photo");
  const photoUnavailable = document.querySelector("#stop-directions-photo-unavailable");
  const photoWarning = document.querySelector("#stop-directions-photo-warning");
  const link = document.querySelector("#stop-directions-link");
  const walkingRouteButton = document.querySelector("#walking-route-button");
  document.querySelector("#walking-route-status").textContent =
    walkingRouteStatusKey ? text(walkingRouteStatusKey) : "";
  document.querySelector("#stop-directions-name").textContent =
    currentLanguage === "en" ? `${getRomanizedStopName(stop)} (${stop.nameJa})` : stop.nameJa;
  available.hidden = !navigation;
  unavailable.hidden = Boolean(navigation);
  if (!navigation) {
    map.removeAttribute("src");
    photo.removeAttribute("src");
    link.removeAttribute("href");
    return;
  }
  walkingRouteButton.textContent = text(
    activeWalkingRoute?.stopId === stop.stopId
      ? "refreshWalkingRoute"
      : "showWalkingRoute"
  );
  const photoPath = stopImageById[stop.stopId];
  photo.hidden = !photoPath;
  photoUnavailable.hidden = Boolean(photoPath);
  if (photoPath) {
    photo.src = `./images/stops/${photoPath}`;
  } else {
    photo.removeAttribute("src");
  }
  photo.alt = text("stopDirectionsPhotoAlt", { stopName: stop.nameJa });
  photoWarning.hidden = !photoPath || !unverifiedPhotoStopIds.has(stop.stopId);
  map.title = text("stopDirectionsMapTitle", { stopName: stop.nameJa });
  const mapUrl = activeWalkingRoute?.stopId === stop.stopId
    ? activeWalkingRoute.url
    : navigation.embedUrl;
  map.hidden = !mapUrl;
  mapUnavailable.hidden = Boolean(mapUrl);
  if (!mapUrl) {
    map.removeAttribute("src");
  } else if (map.getAttribute("src") !== mapUrl) {
    map.src = mapUrl;
  }
  link.href = navigation.directionsUrl;
}

// 乗車停留所から降車停留所までの経路を、停車順に一覧表示します。
function renderRouteStops(routeStops, nearbyIndex = null) {
  routeStops.replaceChildren();
  currentGuide.boardingStop.itineraryStops.forEach((stop, index, stops) => {
    const item = document.createElement("li");
    const isBoardingStop = index === 0;
    const isAlightingStop = index === stops.length - 1;
    item.className = [
      "route-stop",
      isBoardingStop ? "is-boarding" : "",
      isAlightingStop ? "is-alighting" : "",
      index === nearbyIndex ? "is-nearby" : ""
    ].filter(Boolean).join(" ");
    const marker = document.createElement("span");
    marker.className = "route-stop-marker";
    marker.setAttribute("aria-hidden", "true");
    const copy = document.createElement("span");
    copy.className = "route-stop-copy";
    const name = document.createElement("span");
    name.className = "route-stop-name";
    name.textContent = displayStopName(stop);
    copy.append(name);

    // 日本語表示には英語名、英語表示には日本語名を添えて停留所を見分けやすくします。
    const secondaryName = currentLanguage === "en"
      ? stop.nameJa
      : stop.nameEn || getRomanizedStopName(stop);
    if (secondaryName && secondaryName !== name.textContent) {
      const translation = document.createElement("span");
      translation.className = "route-stop-translation";
      translation.textContent = secondaryName;
      copy.append(translation);
    }

    if (isBoardingStop || isAlightingStop) {
      const status = document.createElement("strong");
      status.className = "route-stop-status";
      status.textContent = text(isBoardingStop ? "boardAt" : "getOffAt");
      copy.append(status);
    }
    if (index === nearbyIndex) {
      const nearby = document.createElement("strong");
      nearby.className = "route-stop-nearby";
      nearby.textContent = text("rideLocationNearby");
      copy.append(nearby);
    }

    item.append(marker, copy);
    routeStops.append(item);
  });
}

function renderRideLocation() {
  const button = document.querySelector("#ride-location-button");
  button.textContent = text(rideLocationState.active ? "rideLocationStop" : "rideLocationStart");
  document.querySelector("#ride-location-status").textContent = text(rideLocationState.statusKey);
  const summary = document.querySelector("#ride-location-summary");
  const stops = currentGuide?.boardingStop?.itineraryStops;
  const index = rideLocationState.index;
  summary.hidden = !stops || index === null;
  if (!summary.hidden) {
    document.querySelector("#ride-location-remaining").textContent =
      text("rideLocationRemaining", { count: stops.length - index - 1 });
    document.querySelector("#ride-location-next").textContent = index + 1 < stops.length
      ? text("rideLocationNext", { stopName: displayStopName(stops[index + 1]) })
      : text("rideLocationDestinationNearby");
  }
  const list = document.querySelector("#ride-location-stops");
  if (stops) {
    renderRouteStops(list, index);
  } else {
    list.replaceChildren();
  }
}

// 必須の選択やバス一致確認の状態に応じて、次へ進むボタンを有効化します。
function updateActionState() {
  const selectedDestinationIsVisible =
    document.querySelector(
      '#destination-list .destination-card[aria-pressed="true"], '
      + '#stop-destination-list .destination-card[aria-pressed="true"]'
    ) !== null;
  homeActionButton.disabled = !busData || !currentDestinationId ||
    (currentScreen === "home" && !selectedDestinationIsVisible);
  welcomeActionButton.disabled = !busData;
  const enabled = currentScreen === "boarding"
    ? Boolean(currentBoardingStopId)
    : true;
  flowActionButton.disabled = !enabled;
}

// 画面表示、進捗、次の操作ボタンを現在のステップに合わせて更新します。
function renderCurrentScreen() {
  const isWelcomeScreen = currentScreen === "welcome";
  page.classList.toggle("is-welcome", currentScreen === "welcome");
  page.classList.toggle("is-home", currentScreen === "home");
  page.classList.toggle("is-aboard", currentScreen === "aboard");
  homeBranding.hidden = !isWelcomeScreen;
  flowHeader.hidden = isWelcomeScreen;
  welcomeActionButton.hidden = currentScreen !== "welcome";
  homeActionButton.hidden = currentScreen !== "home";
  flowActionButton.hidden = isWelcomeScreen || currentScreen === "home";
  // 目的地画面ではホームアイコンを表示し、それ以降では前画面へ戻る矢印を表示します。
  backButton.textContent = currentScreen === "home" ? "⌂" : "‹";
  backButton.setAttribute(
    "aria-label",
    text(currentScreen === "home" ? "returnHome" : "goBack")
  );

  for (const screenName of screenNames) {
    document.querySelector(`#screen-${screenName}`).hidden = screenName !== currentScreen;
  }

  if (currentScreen === "boarding") {
    boardingSearchSlot.append(destinationSearchBox);
  } else if (currentScreen === "home") {
    homeHero.append(destinationSearchBox);
  }
  const isBoardingSearch = destinationSearchBox.parentElement === boardingSearchSlot;
  const searchLabelKey = isBoardingSearch ? "boardingStopSearchLabel" : "searchLabel";
  const searchPlaceholderKey = isBoardingSearch
    ? "boardingStopSearchPlaceholder"
    : "searchPlaceholder";
  destinationSearchLabel.dataset.i18n = searchLabelKey;
  destinationSearchLabel.textContent = text(searchLabelKey);
  destinationSearch.dataset.i18nPlaceholder = searchPlaceholderKey;
  destinationSearch.placeholder = text(searchPlaceholderKey);

  if (currentScreen === "home") {
    document.querySelector("#home-note").textContent =
      text(busData ? "homeReady" : "homeNote");
  }

  if (!isWelcomeScreen) {
    const step = stepByScreen[currentScreen];
    document.querySelector("#step-count").textContent = `${step}/5`;
    document.querySelectorAll("[data-progress-bar]").forEach((bar) => {
      bar.classList.toggle("is-complete", Number(bar.dataset.progressBar) <= step);
    });
    if (currentScreen !== "home") {
      flowActionLabel.textContent = text(actionLabels[currentScreen]);
    }
    if (currentGuide) {
      renderGuide();
    }
  }

  updateActionState();
}

// 既知のエラーだけを翻訳して表示し、内部情報を画面へ出さないようにします。
function renderStatusMessage() {
  if (!currentError) {
    statusMessage.textContent = "";
    return;
  }

  const knownErrorCodes = [
    "destinationLoadError",
    "routeDataLoadError",
    "nextBusDataLoadError",
    "invalidDataFormat",
    "destinationMissing",
    "routeMissing",
    "destinationRouteMissing",
    "destinationNotVerified",
    "boardingStopNotVerified",
    "invalidStopOrder",
    "tripHeadsignMissing"
  ];
  const errorCode = knownErrorCodes.includes(currentError.code)
    ? currentError.code
    : "unexpectedError";
  statusMessage.textContent = text(errorCode, currentError.details ?? {});
  if (currentErrorIncludesServerHint) {
    statusMessage.textContent += ` ${text("localServerHint")}`;
  }
}

// エラーを保持し、必要ならローカルサーバー起動の案内も添えて表示します。
function showError(error, includeLocalServerHint = false) {
  currentError = error;
  currentErrorIncludesServerHint = includeLocalServerHint;
  renderStatusMessage();
}

function navigationState(screenName) {
  return {
    ...window.history.state,
    busMateNavigation: {
      screenName,
      destinationId: currentDestinationId,
      boardingStopId: currentBoardingStopId
    }
  };
}

// 指定画面へ移動し、進捗表示を更新して見出しへフォーカスを移します。
function setScreen(screenName, moveFocus = true, recordHistory = true) {
  if (!screenNames.includes(screenName)) {
    throw new Error(`画面が見つかりません: ${screenName}`);
  }

  if (currentScreen !== screenName) {
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  }
  if (currentScreen === "boarding" && screenName !== "boarding") {
    nearbyStopsRequestId += 1;
    nearbyStopsButton.disabled = false;
  }
  if (currentScreen === "stop-directions" && screenName !== "stop-directions") {
    walkingRouteRequestId += 1;
    walkingRouteStatusKey = "";
    activeWalkingRoute = null;
    document.querySelector("#walking-route-button").disabled = false;
    document.querySelector("#stop-directions-map").removeAttribute("src");
  }
  if (currentScreen === "aboard" && screenName !== "aboard") {
    rideLocationTracker.stop();
  }
  if (screenName === "home") {
    resetNearbyStops();
  }
  if (screenName === "welcome" && currentScreen !== "welcome") {
    nextBusRequestId += 1;
    nextBusLoading = false;
    homeSearchQuery = "";
    destinationSearch.value = "";
    currentDestinationId = "";
    currentBoardingStopId = "";
    currentGuide = null;
  }

  // 降車画面を離れたら、読み上げが画面外で続かないよう音声キューを停止します。
  if (currentScreen === "aboard" && screenName !== "aboard" && supportsSpeechSynthesis()) {
    window.speechSynthesis.cancel();
  }

  if (screenName === "home") {
    destinationSearch.value = homeSearchQuery;
  }

  currentScreen = screenName;
  renderCurrentScreen();
  if (screenName === "home") {
    renderDestinations();
  } else if (screenName === "boarding") {
    renderBoardingStops();
  }
  if (moveFocus) {
    document.querySelector(`#screen-${screenName} .screen-heading, #screen-${screenName} .home-heading`)
      ?.focus();
    window.scrollTo(0, 0);
  }
  if (recordHistory) {
    window.history.pushState(navigationState(screenName), "");
  }
}

// 目的地に紐づく停留所候補を用意して、乗車地点選択へ進みます。
function openBoardingScreen() {
  try {
    const { routeDestination } = getRouteDestination(getSelectedDestination());
    if (!routeDestination) {
      const error = new Error("destinationRouteMissing");
      error.code = "destinationRouteMissing";
      throw error;
    }
    currentError = null;
    homeSearchQuery = destinationSearch.value;
    destinationSearch.value = "";
    populateBoardingStops(currentBoardingStopId);
    renderNearbyStopsStatus();
    setScreen("boarding");
  } catch (error) {
    showError(error);
  }
}

// 乗降順を検証してから、乗り場までの案内へ進みます。
function openStopDirections() {
  try {
    nextBusRequestId += 1;
    nextBusLoading = false;
    nextBusLoadFailed = false;
    nextBusButtons.forEach((button) => { button.disabled = false; });
    currentGuide = getBusGuide(busData, currentDestinationId, currentBoardingStopId);
    selectedNextBus = null;
    nextBusSearchAttempted = false;
    previousArrivalStates = [];
    currentError = null;
    renderStatusMessage();
    setScreen("stop-directions");
  } catch (error) {
    currentGuide = null;
    selectedNextBus = null;
    nextBusSearchAttempted = false;
    previousArrivalStates = [];
    previousBusButtons.forEach((button) => {
      button.disabled = true;
    });
    showError(error);
  }
}

// バス確認画面で時刻表を読み込み、選択済みの便は維持します。
function openBusCheck() {
  setScreen("check");
  if (!nextBusSearchAttempted && !nextBusLoading) {
    showNextBus(true);
  }
}

// 画面上の戻るボタンと端末の戻る操作で同じ履歴を使います。
function goBack() {
  window.history.back();
}

function handleHistoryNavigation(event) {
  const saved = event.state?.busMateNavigation;
  let screenName = screenNames.includes(saved?.screenName) ? saved.screenName : "welcome";

  // 再読み込み後や選択変更後の古い履歴では、必要な選択からやり直します。
  if (!busData) {
    screenName = "welcome";
  } else if (screenName !== "welcome" && screenName !== "home"
    && (!currentDestinationId || saved.destinationId !== currentDestinationId)) {
    screenName = "home";
  } else if (["stop-directions", "check", "aboard"].includes(screenName)
    && (!currentGuide || saved.boardingStopId !== currentBoardingStopId)) {
    screenName = "boarding";
  }

  if (screenName === "boarding" && currentScreen === "home") {
    homeSearchQuery = destinationSearch.value;
    destinationSearch.value = "";
    populateBoardingStops(currentBoardingStopId);
  }
  setScreen(screenName, true, false);
  if (screenName !== saved?.screenName) {
    window.history.replaceState(navigationState(screenName), "");
  }
}

// 目的地・路線データを読み込み、利用可能になったらホームを更新します。
async function initialize() {
  try {
    busData = await loadBusData();
    renderDestinations();
    renderCurrentScreen();
  } catch (error) {
    showError(error, true);
  }
}

// 初期表示は英語にし、データ読み込み中は開始ボタンを無効にします。
window.history.replaceState(navigationState("welcome"), "");
window.addEventListener("popstate", handleHistoryNavigation);
window.addEventListener("pagehide", () => rideLocationTracker.stop());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && rideLocationState.active) {
    rideLocationTracker.stop("rideLocationPaused");
  }
});
updateStaticText(currentLanguage);
renderCurrentScreen();

// 言語を切り替えても、選択内容と現在の案内画面を維持します。
document.querySelectorAll("[data-language]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.language !== currentLanguage) {
      updateStaticText(button.dataset.language);
    }
  });
});

// 検索、画面遷移、バス一致確認などのユーザー操作を登録します。
destinationSearch.addEventListener("input", () => {
  if (currentScreen === "boarding") {
    renderBoardingStops();
  } else {
    renderDestinations();
  }
});
welcomeActionButton.addEventListener("click", () => {
  currentError = null;
  renderStatusMessage();
  setScreen("home");
});
homeActionButton.addEventListener("click", openBoardingScreen);
document.querySelector("#ride-location-button").addEventListener("click", () => {
  if (rideLocationState.active) {
    rideLocationTracker.stop();
  } else if (currentGuide && currentScreen === "aboard") {
    rideLocationTracker.start(currentGuide.boardingStop.itineraryStops);
  }
});
document.querySelector("#walking-route-button").addEventListener("click", async (event) => {
  if (!navigator.geolocation) {
    walkingRouteStatusKey = "walkingRouteUnavailable";
    renderStopDirections(currentGuide.boardingStop);
    return;
  }
  const requestId = ++walkingRouteRequestId;
  const stop = currentGuide.boardingStop;
  const button = event.currentTarget;
  button.disabled = true;
  walkingRouteStatusKey = "walkingRouteLoading";
  renderStopDirections(stop);
  let apiKey;
  try {
    const response = await fetch("./maps-config.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("Maps configuration unavailable");
    }
    const config = await response.json();
    if (typeof config.mapsEmbedApiKey !== "string" || !config.mapsEmbedApiKey.trim()) {
      throw new Error("Maps Embed API key is missing");
    }
    apiKey = config.mapsEmbedApiKey;
  } catch {
    if (requestId === walkingRouteRequestId) {
      walkingRouteStatusKey = "walkingRouteConfigError";
      button.disabled = false;
      renderStopDirections(stop);
    }
    return;
  }
  if (requestId !== walkingRouteRequestId) {
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (requestId !== walkingRouteRequestId) {
        return;
      }
      try {
        const url = getWalkingRouteEmbedUrl(stop.stopId, {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        }, apiKey, currentLanguage);
        activeWalkingRoute = { stopId: stop.stopId, url };
        walkingRouteStatusKey = "walkingRouteRequested";
      } catch {
        walkingRouteStatusKey = "walkingRouteLocationError";
      }
      button.disabled = false;
      renderStopDirections(stop);
    },
    () => {
      if (requestId !== walkingRouteRequestId) {
        return;
      }
      walkingRouteStatusKey = "walkingRouteLocationError";
      button.disabled = false;
      renderStopDirections(stop);
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 }
  );
});
nearbyStopsButton.addEventListener("click", () => {
  if (!navigator.geolocation) {
    nearbyStopsStatusKey = "geolocationUnsupported";
    renderNearbyStopsStatus();
    return;
  }

  const requestId = ++nearbyStopsRequestId;
  nearbyStopsButton.disabled = true;
  nearbyStopsStatusKey = "nearbyStopsLocating";
  renderNearbyStopsStatus();
  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (requestId !== nearbyStopsRequestId) {
        return;
      }
      currentLocation = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      };
      nearbyStopsStatusKey = "nearestStopShown";
      populateBoardingStops(currentBoardingStopId);
      renderNearbyStopsStatus();
      nearbyStopsButton.disabled = false;
    },
    (error) => {
      if (requestId !== nearbyStopsRequestId) {
        return;
      }
      nearbyStopsStatusKey = error.code === 1
        ? "geolocationPermissionDenied"
        : error.code === 3
          ? "geolocationTimedOut"
          : "geolocationUnavailable";
      renderNearbyStopsStatus();
      nearbyStopsButton.disabled = false;
    },
    {
      enableHighAccuracy: false,
      maximumAge: 60_000,
      timeout: 10_000
    }
  );
});
flowActionButton.addEventListener("click", () => {
  if (currentScreen === "boarding") {
    openStopDirections();
  } else if (currentScreen === "stop-directions") {
    openBusCheck();
  } else if (currentScreen === "check") {
    setScreen("aboard");
  } else if (currentScreen === "aboard") {
    setScreen("welcome");
  }
});
backButton.addEventListener("click", goBack);
async function showNextBus(isInitial = false) {
  if (nextBusLoading || !currentGuide) {
    return;
  }
  const requestId = ++nextBusRequestId;
  const guide = currentGuide;
  nextBusLoading = true;
  nextBusLoadFailed = false;
  nextBusButtons.forEach((button) => {
    button.disabled = true;
  });
  previousBusButtons.forEach((button) => {
    button.disabled = true;
  });
  document.querySelector("#arrival-time-note").textContent = text("nextBusLoading");
  try {
    const scheduleData = await loadBusScheduleData();
    const now = new Date();
    const nextBus = getNextScheduledBus(
      guide,
      scheduleData,
      now,
      selectedNextBus?.departureTime ?? now
    );
    if (requestId !== nextBusRequestId || currentGuide !== guide) {
      return;
    }
    if (!isInitial && nextBusSearchAttempted) {
      previousArrivalStates.push({ selectedNextBus, nextBusSearchAttempted });
    }
    selectedNextBus = nextBus;
    nextBusSearchAttempted = true;
    nextBusLoading = false;
    currentError = null;
    renderGuide();
    renderStatusMessage();
  } catch (error) {
    if (requestId !== nextBusRequestId || currentGuide !== guide) {
      return;
    }
    nextBusLoading = false;
    nextBusLoadFailed = true;
    showError(error);
    renderGuide();
  } finally {
    if (requestId === nextBusRequestId && currentGuide === guide) {
      nextBusButtons.forEach((button) => {
        button.disabled = false;
      });
      previousBusButtons.forEach((button) => {
        button.disabled = previousArrivalStates.length === 0;
      });
    }
  }
}

function showPreviousBus() {
  const previousState = previousArrivalStates.pop();
  if (!previousState) {
    return;
  }

  selectedNextBus = previousState.selectedNextBus;
  nextBusSearchAttempted = previousState.nextBusSearchAttempted;
  renderGuide();
}

nextBusButtons.forEach((button) => {
  button.addEventListener("click", () => showNextBus());
});
previousBusButtons.forEach((button) => {
  button.addEventListener("click", showPreviousBus);
});
document.querySelectorAll("[data-ride-guide-open]").forEach((button) => {
  button.addEventListener("click", () => rideGuideDialog.showModal());
});
rideGuideCloseButton.addEventListener("click", () => rideGuideDialog.close());
rideGuideDialog.addEventListener("click", (event) => {
  if (event.target !== rideGuideDialog) {
    return;
  }

  const bounds = rideGuideDialog.getBoundingClientRect();
  const clickedOutside =
    event.clientX < bounds.left
    || event.clientX > bounds.right
    || event.clientY < bounds.top
    || event.clientY > bounds.bottom;
  if (clickedOutside) {
    rideGuideDialog.close();
  }
});
speakAlightingSoundwave.addEventListener("click", readAlightingStop);

// アプリ起動時に、目的地と路線のデータを読み込みます。
initialize();
