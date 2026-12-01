const form = document.querySelector("#unlock-form");
const passcodeInput = document.querySelector("#passcode");
const status = document.querySelector("#unlock-status");
const openButton = form.querySelector("button");
const endpoint = "https://fgomaujsdblpzxhnnqrg.supabase.co/rest/v1/rpc/unlock_serenade_map";
const publishableKey = "sb_publishable_JOUqLZDnfGu_yCa6k6FVDQ_AYwpr72i";

form.addEventListener("submit", async event => {
  event.preventDefault();
  openButton.disabled = true;
  status.textContent = "Checking passcode…";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: passcodeInput.value }),
      cache: "no-store",
      credentials: "omit"
    });
    if (!response.ok) throw new Error("Map service unavailable");
    const result = await response.json();
    if (result.status !== "ok") {
      status.textContent = result.status === "limited"
        ? "Too many attempts. Try again in five minutes."
        : "That passcode is incorrect.";
      passcodeInput.select();
      return;
    }
    passcodeInput.value = "";
    document.querySelector("#map-content").hidden = false;
    renderMap(result.data.stops, result.data.driveTimes);
    document.querySelector("#unlock").hidden = true;
    document.querySelector("#reset").focus();
  } catch {
    document.querySelector("#map-content").hidden = true;
    status.textContent = "The map could not load. Try again.";
  } finally {
    openButton.disabled = false;
  }
});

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
        L.maplibreGL({ style: new URL("./basemap-without-cities.json", document.baseURI).href }).addTo(map);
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
      const icon = L.divIcon({
        className: "pin",
        html: `<span style="--stop-color:${group.color}">${group.stops.length > 1 ? group.stops.length : ""}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -11]
      });
      group.marker = L.marker([first.lat, first.lon], { icon, title: names, alt: names })
        .addTo(map)
        .bindPopup(content);
      const bubble = document.createElement("span");
      for (const stop of group.stops) {
        const line = document.createElement("span");
        line.textContent = stop.bubbleName;
        bubble.append(line);
      }
      bubble.className = "stop-bubble";
      group.bubble = bubble;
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

    addStopLabelLayout(map, [...groupedStops.values()]);
    reset.addEventListener("click", showAll);
    map.on("resize", fitAllStops);
    showAll();
  }
}

function placeStopLabels(stops, width, height) {
  const gap = 4;
  const markerRadius = 16;
  const overlaps = (a, b) =>
    a.left < b.right + gap && a.right > b.left - gap &&
    a.top < b.bottom + gap && a.bottom > b.top - gap;

  const occupied = stops.map(({ x, y }) => ({
    left: x - markerRadius, right: x + markerRadius,
    top: y - markerRadius, bottom: y + markerRadius
  }));
  const directions = [
    [1, 0], [-1, 0], [0, -1], [0, 1],
    [1, -1], [-1, -1], [1, 1], [-1, 1]
  ];
  const nearby = stops.map((stop, index) => {
    const sideCandidates = [];
    const candidates = [];
    if (stop.x >= 0 && stop.x <= width && stop.y >= 0 && stop.y <= height) {
      for (let distance = markerRadius + gap; distance <= 140; distance += 8) {
        for (const [dx, dy] of directions) {
          const left = Math.round(stop.x + dx * distance - stop.width * (1 - dx) / 2);
          const top = Math.round(stop.y + dy * distance - stop.height * (1 - dy) / 2);
          const box = { left, top, right: left + stop.width, bottom: top + stop.height };
          if (box.left >= gap && box.top >= gap && box.right <= width - gap &&
              box.bottom <= height - gap && !occupied.some(marker => overlaps(box, marker))) {
            const isNearSide = dy === 0 && distance <= markerRadius + gap + 16;
            (isNearSide ? sideCandidates : candidates).push(box);
          }
        }
      }
    }
    return { index, candidates: [...sideCandidates, ...candidates] };
  });

  const result = stops.map(() => null);
  nearby.sort((a, b) => a.candidates.length - b.candidates.length);
  for (const { index, candidates } of nearby) {
    const box = candidates.find(candidate => !occupied.some(other => overlaps(candidate, other)));
    if (box) {
      occupied.push(box);
      result[index] = box;
    }
  }
  return result;
}

function addStopLabelLayout(map, groups) {
  const layer = document.createElement("div");
  layer.className = "stop-label-layer";
  layer.setAttribute("aria-hidden", "true");
  map.getContainer().append(layer);
  for (const group of groups) layer.append(group.bubble);

  let frame = null;
  function update() {
    frame = null;
    const { x: width, y: height } = map.getSize();
    const stops = groups.map(({ marker, bubble }) => {
      const { x, y } = map.latLngToContainerPoint(marker.getLatLng());
      return { x, y, width: bubble.offsetWidth, height: bubble.offsetHeight };
    });
    const positions = placeStopLabels(stops, width, height);
    groups.forEach(({ bubble }, index) => {
      const position = positions[index];
      bubble.style.visibility = position ? "visible" : "hidden";
      if (position) bubble.style.transform = "translate(" + position.left + "px," + position.top + "px)";
    });
  }

  function scheduleUpdate() {
    if (frame === null) frame = requestAnimationFrame(update);
  }

  map.on("move zoomend resize", scheduleUpdate);
  scheduleUpdate();
}
