
import exifr from "https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/full.esm.mjs";

// Set up the map
const map = L.map("map").setView([20, 0], 2);

L.tileLayer(
  "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19
  }
).addTo(map);

// Local photo database
const request = indexedDB.open("WorldlyDB", 1);

request.onupgradeneeded = (event) => {
  const db = event.target.result;
  db.createObjectStore("photos", { keyPath: "id" });
};

let db;

request.onsuccess = async (event) => {
  db = event.target.result;
  await loadPhotos();
};

request.onerror = () => {
  document.getElementById("status").textContent =
    "Unable to open local photo storage.";
};

// Calculate distance between two GPS points
function distance(a, b) {
  const R = 6371000;
  const rad = value => value * Math.PI / 180;

  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);

  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) *
    Math.cos(rad(b.lat)) *
    Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(x));
}

// Group photographs taken near each other
function createClusters(photos) {
  const clusters = [];

  for (const photo of photos) {
    let cluster = clusters.find(c =>
      distance(c.center, photo) <= 150
    );

    if (!cluster) {
      cluster = {
        center: { lat: photo.lat, lon: photo.lon },
        photos: []
      };
      clusters.push(cluster);
    }

    cluster.photos.push(photo);
  }

  return clusters;
}

// Draw explored locations
function drawMap(photos) {
  map.eachLayer(layer => {
    if (layer instanceof L.Circle ||
        layer instanceof L.Marker) {
      map.removeLayer(layer);
    }
  });

  const clusters = createClusters(photos);

  clusters.forEach(cluster => {
    const count = cluster.photos.length;

    const radius = Math.min(
      100 + (count - 1) * 35,
      500
    );

    const dates = cluster.photos
      .map(p => p.date)
      .filter(Boolean);

    const latestDate = dates.length
      ? new Date(Math.max(...dates.map(d => new Date(d).getTime())))
          .toLocaleDateString()
      : "Unknown";

    L.circle(
      [cluster.center.lat, cluster.center.lon],
      {
        radius,
        color: "#a6d6ae",
        fillColor: "#a6d6ae",
        fillOpacity: 0.3,
        weight: 2
      }
    )
    .bindPopup(
      `<strong>${count} photographs</strong><br>
       Exploration radius: ${radius}m<br>
       Latest photo: ${latestDate}`
    )
    .addTo(map);

    L.marker([
      cluster.center.lat,
      cluster.center.lon
    ])
    .bindPopup(`${count} photographs`)
    .addTo(map);
  });

  // Update statistics
  document.getElementById("photoCount").textContent =
    photos.length;

  document.getElementById("locationCount").textContent =
    clusters.length;

  // Approximate total circle area, not unique territory
  const area = clusters.reduce((sum, cluster) => {
    const radius = Math.min(
      100 + (cluster.photos.length - 1) * 35,
      500
    );

    return sum + Math.PI * radius * radius;
  }, 0);

  document.getElementById("exploredArea").textContent =
    (area / 1000000).toFixed(2);
}

// Import photographs
document.getElementById("photoInput")
  .addEventListener("change", async event => {

    const files = Array.from(event.target.files);

    if (!db) {
      document.getElementById("status").textContent =
        "Photo storage is still loading. Try again shortly.";
      return;
    }

    let imported = 0;
    let missingGPS = 0;

    for (const file of files) {
      try {
        const gps = await exifr.gps(file);
        const metadata = await exifr.parse(file);

        if (!gps ||
            !Number.isFinite(gps.latitude) ||
            !Number.isFinite(gps.longitude)) {
          missingGPS++;
          continue;
        }

        const photo = {
          id: crypto.randomUUID(),
          name: file.name,
          lat: gps.latitude,
          lon: gps.longitude,
          date: metadata?.DateTimeOriginal ||
                metadata?.CreateDate ||
                null,
          blob: file
        };

        await new Promise((resolve, reject) => {
          const transaction = db.transaction(
            ["photos"], "readwrite"
          );

          transaction.objectStore("photos").put(photo);

          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(transaction.error);
        });

        imported++;

      } catch (error) {
        console.error("Photo import error:", file.name, error);
      }
    }

    await loadPhotos();

    document.getElementById("status").textContent =
      `${imported} photos imported. ${missingGPS} photos had no GPS data.`;

    event.target.value = "";
  });

// Load saved photographs
async function loadPhotos() {
  const photos = await new Promise((resolve, reject) => {
    const transaction = db.transaction(
      ["photos"], "readonly"
    );

    const request = transaction.objectStore("photos").getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  drawMap(photos);
}

// Enable offline app shell
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js")
    .catch(error => console.log("Offline setup:", error));
}
