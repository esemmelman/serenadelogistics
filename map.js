const form = document.querySelector("#unlock-form");
const passcodeInput = document.querySelector("#passcode");
const status = document.querySelector("#unlock-status");
const retry = document.querySelector("#unlock-retry");
const openButton = form.querySelector("button");
const rpcBase = "https://fgomaujsdblpzxhnnqrg.supabase.co/rest/v1/rpc/";
const publishableKey = "sb_publishable_JOUqLZDnfGu_yCa6k6FVDQ_AYwpr72i";
const storageKey = "serenade-browser-token";

function rememberedToken() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function rememberToken(token) {
  try {
    if (token) localStorage.setItem(storageKey, token);
    else localStorage.removeItem(storageKey);
  } catch {
    // The map still works in browsers that block local storage.
  }
}

async function requestMap(operation, credentials) {
  const response = await fetch(rpcBase + operation, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
    cache: "no-store",
    credentials: "omit"
  });
  if (!response.ok) throw new Error("Map service unavailable");
  return response.json();
}

function openMap(data) {
  document.querySelector("#map-content").hidden = false;
  renderMap(data.stops, data.driveTimes);
  document.querySelector("#unlock").hidden = true;
  document.querySelector("#reset").focus();
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  openButton.disabled = true;
  status.textContent = "Checking passcode…";
  try {
    const result = await requestMap("unlock_serenade_map", { passcode: passcodeInput.value });
    if (result.status !== "ok") {
      status.textContent = result.status === "limited"
        ? "Too many attempts. Try again in five minutes."
        : "That passcode is incorrect.";
      passcodeInput.select();
      return;
    }
    passcodeInput.value = "";
    if (result.token) rememberToken(result.token);
    openMap(result.data);
  } catch {
    document.querySelector("#map-content").hidden = true;
    status.textContent = "The map could not load. Try again.";
  } finally {
    openButton.disabled = false;
  }
});

async function restoreMap() {
  const token = rememberedToken();
  if (!token) return;

  form.hidden = true;
  status.textContent = "Opening the map…";
  try {
    const result = await requestMap("resume_serenade_map", { browser_token: token });
    if (result.status === "ok") {
      openMap(result.data);
      return;
    }
    rememberToken(null);
    form.hidden = false;
    status.textContent = "";
  } catch {
    document.querySelector("#map-content").hidden = true;
    status.textContent = "The map could not load.";
    retry.hidden = false;
  }
}

retry.addEventListener("click", () => location.reload());
restoreMap();

function renderMap(stops, driveTimes) {
  let previous = null;
  const groupedStops = new Map();
  const pinColors = [
    "#1966a6", "#a34224", "#08745f", "#753daf", "#a53064", "#576c19",
    "#4051a5", "#9a5b00", "#09718a", "#9b3037", "#536578", "#703d26"
  ];
  const list = document.querySelector("#stops");
  const hint = document.querySelector("#hint");
  const reset = document.querySelector("#reset");
  
  for (const stop of stops) {
    const key = [stop.lat, stop.lon].join(",");
    if (!groupedStops.has(key)) groupedStops.set(key, { stops: [], buttons: [], color: pinColors[groupedStops.size % pinColors.length] });
    groupedStops.get(key).stops.push(stop);
  }
  
  const map = window.L && L.map("map", { scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 19 }).setView([33.7, -117.9], 10);
  if (map) {
    if (L.maplibreGL) {
      try {
        L.maplibreGL({ style: new URL("./basemap-with-cities.json", document.baseURI).href }).addTo(map);
        map.attributionControl.addAttribution(
          '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
        );
      } catch {
        hint.textContent = "The street layer could not load. The stop points are still available.";
      }
    } else {
      hint.textContent = "The street layer could not load. The stop points are still available.";
    }
  } else {
    hint.textContent = "The street map could not load. The addresses are listed below.";
    reset.disabled = true;
    document.querySelector("#map").hidden = true;
  }
  
  const labelMeasure = map ? document.createElement("canvas").getContext("2d") : null;
  function measureLabel(name, fontSize = 12) {
    if (!labelMeasure) return name.length * fontSize * 0.67;
    labelMeasure.font = "700 " + fontSize + "px system-ui";
    return labelMeasure.measureText(name).width;
  }
  const maxCircle = stopCircleDiameter(["Rubin"], measureLabel);

  for (const group of groupedStops.values()) {
    const first = group.stops[0];
    const names = group.stops.map(stop => stop.label).join(" / ");
    if (map) {
      const content = document.createElement("div");
      const label = document.createElement("strong");
      label.textContent = names;
      const time = document.createElement("p");
      time.setAttribute("aria-live", "polite");
      content.append(label, document.createTextNode(first.address), time);
      const surnames = document.createElement("span");
      surnames.className = "pin-names";
      surnames.style.setProperty("--stop-color", group.color);
      const shortNames = group.stops.map(stop => stop.bubbleName);
      const { diameter, lines, fontSize, lineHeight } = fitStopCircle(shortNames, measureLabel, maxCircle);
      surnames.style.fontSize = fontSize + "px";
      surnames.style.lineHeight = lineHeight + "px";
      for (const name of lines) {
        const line = document.createElement("span");
        line.textContent = name;
        surnames.append(line);
      }
      const radius = diameter / 2;
      const icon = L.divIcon({
        className: "pin",
        html: surnames,
        iconSize: [diameter, diameter],
        iconAnchor: [radius, radius],
        popupAnchor: [0, -radius]
      });
      group.marker = L.marker([first.lat, first.lon], { icon, title: names, alt: names })
        .addTo(map)
        .bindPopup(content);
      function selectStop() {
        const current = stops.indexOf(first);
        const minutes = previous === null ? null : driveTimes[previous][current] ?? 0;
        time.textContent = minutes === null
          ? "Select another stop to see the drive time."
          : "Estimated drive from " + stops[previous].label + ": " + minutes + " min";
        previous = current;
      }
      group.select = selectStop;
      group.marker.on("click", selectStop);
      group.marker.on("popupopen popupclose", event => {
        const active = event.type === "popupopen";
        group.marker.getElement()?.classList.toggle("selected", active);
        for (const button of group.buttons) button.setAttribute("aria-pressed", String(active));
      });
    }
  }
  
  for (const stop of stops) {
    const group = groupedStops.get([stop.lat, stop.lon].join(","));
    const item = document.createElement("li");
    const entry = document.createElement(map ? "button" : "div");
    entry.className = "stop";
    const name = document.createElement("strong");
    name.textContent = stop.label;
    const address = document.createElement("small");
    address.textContent = stop.address;
    const swatch = document.createElement("span");
    swatch.className = "stop-swatch";
    swatch.style.setProperty("--stop-color", group.color);
    swatch.setAttribute("aria-hidden", "true");
    const details = document.createElement("span");
    details.append(name, address);
    entry.append(swatch, details);
    item.append(entry);
    list.append(item);
    if (map) {
      entry.type = "button";
      entry.setAttribute("aria-pressed", "false");
      group.buttons.push(entry);
      entry.addEventListener("click", () => {
        map.setView(group.marker.getLatLng(), Math.max(map.getZoom(), 14));
        group.select();
        group.marker.openPopup();
      });
    }
  }
  
  if (map) {
    const bounds = L.latLngBounds([...groupedStops.values()].map(group => group.marker.getLatLng()));
    function fitAllStops() {
      const width = map.getSize().x;
      const side = Math.max(36, Math.min(110, Math.round(width * 0.17)));
      map.fitBounds(bounds, {
        paddingTopLeft: [side, 72],
        paddingBottomRight: [side, 52],
        maxZoom: 14,
        animate: false
      });
    }

    function showAll() {
      previous = null;
      map.closePopup();
      fitAllStops();
    }

    reset.addEventListener("click", showAll);
    map.on("resize", fitAllStops);
    showAll();
  }
}

function stopCircleDiameter(names, measure) {
  const width = Math.max(...names.map(name => measure(name)));
  const height = names.length * 14;
  return Math.max(32, 2 * Math.ceil(Math.hypot(width + 10, height + 8) / 2));
}

function wrapStopName(name, maxWidth, measure) {
  const lines = [];
  let line = "";
  for (const character of name) {
    if (line && measure(line + character) > maxWidth) {
      lines.push(line);
      line = "";
    }
    line += character;
  }
  if (line) lines.push(line);
  return lines;
}

function fitStopCircle(names, measure, maxCircle) {
  const naturalSize = stopCircleDiameter(names, measure);
  if (naturalSize <= maxCircle) {
    return { diameter: naturalSize, lines: names, fontSize: 12, lineHeight: 14 };
  }

  const diameter = maxCircle;
  const innerDiameter = diameter - 6;
  for (let fontSize = 12; fontSize >= 7; fontSize--) {
    const textWidth = text => measure(text, fontSize);
    const lineHeight = fontSize;
    for (let maxLines = names.length; maxLines * lineHeight < innerDiameter; maxLines++) {
      const maxWidth = Math.sqrt(innerDiameter ** 2 - (maxLines * lineHeight) ** 2);
      const lines = names.flatMap(name => wrapStopName(name, maxWidth, textWidth));
      if (lines.length <= maxLines && lines.every(line => textWidth(line) <= maxWidth)) {
        return { diameter, lines, fontSize, lineHeight };
      }
    }
  }

  return { diameter, lines: names, fontSize: 7, lineHeight: 7 };
}
