const input = document.querySelector("#stop-file");
const status = document.querySelector("#file-status");

input.addEventListener("change", async () => {
  if (!input.files.length) return;
  try {
    const { stops, driveTimes } = JSON.parse(await input.files[0].text());
    const validStops = Array.isArray(stops) && stops.length > 0 && stops.every(stop =>
      stop && typeof stop.label === "string" && typeof stop.address === "string"
      && Number.isFinite(stop.lat) && Math.abs(stop.lat) <= 90
      && Number.isFinite(stop.lon) && Math.abs(stop.lon) <= 180
    );
    const validTimes = validStops && Array.isArray(driveTimes) && driveTimes.length === stops.length
      && driveTimes.every(row => Array.isArray(row) && row.length === stops.length
        && row.every(value => value === null || (Number.isFinite(value) && value >= 0)));
    if (!validTimes) throw new Error("Invalid stop file");
    renderMap(stops, driveTimes);
    input.disabled = true;
    status.textContent = stops.length + " entries loaded.";
  } catch {
    status.textContent = "Choose the JSON stop file downloaded from the private map.";
  }
});

function renderMap(stops, driveTimes) {
  let previous = null;
  const groupedStops = new Map();
  const list = document.querySelector("#stops");
  const hint = document.querySelector("#hint");
  const reset = document.querySelector("#reset");
  
  for (const stop of stops) {
    const key = [stop.lat, stop.lon].join(",");
    if (!groupedStops.has(key)) groupedStops.set(key, { stops: [], buttons: [] });
    groupedStops.get(key).stops.push(stop);
  }
  
  document.querySelector("#map").hidden = false;
  reset.disabled = false;
  const map = window.L && L.map("map", { scrollWheelZoom: false });
  if (map) {
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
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
        html: group.stops.length > 1 ? String(group.stops.length) : "",
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -11]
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
    entry.append(name, address);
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
    function showAll() {
      previous = null;
      map.closePopup();
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 14 });
    }
    reset.addEventListener("click", showAll);
    showAll();
  }
  
}