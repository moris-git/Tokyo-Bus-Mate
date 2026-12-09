// 乗り場ごとに共有された地図と、徒歩案内に使うGTFS座標を登録します。
const stopMaps = {
  "0131-02": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d202.47386551155273!2d139.77680586122824!3d35.71190631589928!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188e9ec17dad9f%3A0x44408b5e02e76a89!2z5LiK6YeO6aeF5YmN!5e0!3m2!1sja!2sjp!4v1796740749671!5m2!1sja!2sjp",
    latitude: 35.711829,
    longitude: 139.776905
  },
  "0131-05": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d202.4751216450574!2d139.77520368108372!3d35.71141185631152!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188e9ee1a4335d%3A0xdef79296d3afa637!2z5LiK6YeO6aeF5YmN!5e0!3m2!1sja!2sjp!4v1796744347950!5m2!1sja!2sjp",
    latitude: 35.711432,
    longitude: 139.775325
  },
  "2000-07": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d202.48642363557977!2d139.77238541313235!3d35.70696271699131!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188c2001f06955%3A0x25f3b3855cd1af2e!2z5LiK6YeO5p2-5Z2C5bGL5YmN!5e0!3m2!1sja!2sjp!4v1796741254493!5m2!1sja!2sjp",
    latitude: 35.706982,
    longitude: 139.772549
  },
  "0133-08": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d404.95130621518655!2d139.77387701113955!3d35.71120265164488!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188e9e6cd2d017%3A0x81afeec452f40a9!2z5LiK6YeO5YWs5ZyS5bGx5LiL!5e0!3m2!1sja!2sjp!4v1796742057644!5m2!1sja!2sjp",
    latitude: 35.711238,
    longitude: 139.77408
  },
  "0133-09": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d240.78615185919693!2d139.77415657348044!3d35.71098267152194!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188e9e6a86ac6f%3A0x19e58e381264942d!2z5LiK6YeO5YWs5ZyS5bGx5LiL!5e0!3m2!1sja!2sjp!4v1796744199328!5m2!1sja!2sjp",
    latitude: 35.711093,
    longitude: 139.774292
  },
  "0601-02": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d404.94954202885145!2d139.78076283120402!3d35.71154987780934!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188e985c8d2bf7%3A0xf42cd268f615afcd!2z5LiL6LC356We56S-5YmN!5e0!3m2!1sja!2sjp!4v1796742367019!5m2!1sja!2sjp",
    latitude: 35.711714,
    longitude: 139.781069
  },
  "0601-01": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d404.94954202885145!2d139.78076283120402!3d35.71154987780934!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188e985d950967%3A0x73a2691af22418a1!2z5LiL6LC356We56S-5YmN!5e0!3m2!1sja!2sjp!4v1796742664118!5m2!1sja!2sjp",
    latitude: 35.711519,
    longitude: 139.780958
  },
  "1268-01": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d1982.7164351727104!2d139.7823270448594!3d35.711680050967466!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebd686921e3%3A0xb20ae71791947d67!2z5p2x5LiK6YeO5YWt5LiB55uu!5e0!3m2!1sja!2sjp!4v1796742964938!5m2!1sja!2sjp",
    latitude: 35.711094,
    longitude: 139.784514
  },
  "1268-02": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d1362.091644749248!2d139.78275733573668!3d35.71101319394669!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebd56a59147%3A0x5e2756914d1ec70d!2z5p2x5LiK6YeO5YWt5LiB55uu!5e0!3m2!1sja!2sjp!4v1796742915781!5m2!1sja!2sjp",
    latitude: 35.711077,
    longitude: 139.783444
  },
  "0396-01": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d340.5248752064242!2d139.78706001121134!3d35.71055349082841!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebc32c34e4d%3A0x4b534cbc279be852!2z6I-K5bGL5qmL!5e0!3m2!1sja!2sjp!4v1796743163810!5m2!1sja!2sjp",
    latitude: 35.71056,
    longitude: 139.787442
  },
  "0396-02": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d481.5754152352154!2d139.78741485598516!3d35.7104676925349!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebc31fb4667%3A0x891f14409034c906!2z4pGyLTIg6I-K5bGL5qmL!5e0!3m2!1sja!2sjp!4v1796743185532!5m2!1sja!2sjp",
    latitude: 35.710337,
    longitude: 139.787516
  },
  "0035-06": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d572.6959501503533!2d139.79089171447302!3d35.710044605092676!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebf31c46be5%3A0x82645c675eddf9b8!2z5rWF6I2J5a-_55S6!5e0!3m2!1sja!2sjp!4v1796743444570!5m2!1sja!2sjp",
    latitude: 35.710312,
    longitude: 139.791459
  },
  "0035-10": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d963.1620058757034!2d139.79012431467018!3d35.70954287036445!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebed4436d47%3A0xc327e7b66906cc26!2z5rWF6I2J5a-_55S6!5e0!3m2!1sja!2sjp!4v1796743462261!5m2!1sja!2sjp",
    latitude: 35.709704,
    longitude: 139.790545
  },
  "0038-02": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d809.9007190859543!2d139.79240985281888!3d35.711388975501826!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebf429309b5%3A0x9e74042527e29407!2z5rWF6I2J5LiA5LiB55uu!5e0!3m2!1sja!2sjp!4v1796743645047!5m2!1sja!2sjp",
    latitude: 35.711437,
    longitude: 139.792595
  },
  "0038-03": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d340.52255711334226!2d139.7929577000019!3d35.71109606882039!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ebf153affaf%3A0x7df395ff722be580!2z5rWF6I2J5LiA5LiB55uu!5e0!3m2!1sja!2sjp!4v1796743660887!5m2!1sja!2sjp",
    latitude: 35.711159,
    longitude: 139.793215
  },
  "0032-04": {
    embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d481.57395548053967!2d139.79526851755173!3d35.710709293503875!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x60188ec725dc6865%3A0x4ce17343a7a05844!2z5rWF6I2J6Zu36ZaA!5e0!3m2!1sja!2sjp!4v1796744007778!5m2!1sja!2sjp",
    latitude: 35.710902,
    longitude: 139.795536
  }
};

// 出発地は渡さず、Googleマップ側で現在地または手入力を選べるようにします。
export function getStopNavigation(stopId) {
  const stop = stopMaps[stopId];
  if (!stop) {
    return null;
  }

  const directions = new URL("https://www.google.com/maps/dir/");
  directions.searchParams.set("api", "1");
  directions.searchParams.set("destination", `${stop.latitude},${stop.longitude}`);
  directions.searchParams.set("travelmode", "walking");
  return { embedUrl: stop.embedUrl, directionsUrl: directions.href };
}

export function getWalkingRouteEmbedUrl(stopId, location, apiKey, language) {
  const stop = stopMaps[stopId];
  if (!stop) {
    throw new Error("Unknown boarding stop");
  }
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new Error("Maps Embed API key is missing");
  }
  if (!Number.isFinite(location?.latitude) || Math.abs(location.latitude) > 90
    || !Number.isFinite(location?.longitude) || Math.abs(location.longitude) > 180) {
    throw new Error("Invalid location");
  }
  const url = new URL("https://www.google.com/maps/embed/v1/directions");
  url.searchParams.set("key", apiKey.trim());
  url.searchParams.set("origin", `${location.latitude},${location.longitude}`);
  url.searchParams.set("destination", `${stop.latitude},${stop.longitude}`);
  url.searchParams.set("mode", "walking");
  url.searchParams.set("language", language);
  return url.href;
}
