import { writeFile } from "node:fs/promises";

const stations = [
  { id: "46224", name: "Oceanside Offshore" },
  { id: "46266", name: "Del Mar Nearshore" },
  { id: "46225", name: "Torrey Pines Outer" },
  { id: "46258", name: "Mission Bay West" },
];

async function fetchText(url) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "SurfJournal/1.1 (NOAA NDBC public data reader)" },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } catch (error) {
    console.warn(`Could not retrieve ${url}: ${error.message}`);
    return "";
  }
}

const records = await Promise.all(stations.map(async (station) => {
  const base = `https://www.ndbc.noaa.gov/data/realtime2/${station.id}`;
  const [spec, met] = await Promise.all([
    fetchText(`${base}.spec`),
    fetchText(`${base}.txt`),
  ]);
  return [station.id, { stationName: station.name, spec, met }];
}));

const available = records.filter(([, value]) => value.spec || value.met).length;
if (available === 0) {
  throw new Error("NOAA NDBC returned no buoy feeds; refusing to publish an empty snapshot.");
}

const payload = {
  source: "NOAA National Data Buoy Center",
  generatedAt: new Date().toISOString(),
  stations: Object.fromEntries(records),
};

await writeFile("public/buoy-data.json", JSON.stringify(payload));
console.log(`Prepared NOAA buoy snapshot for ${available} of ${stations.length} stations.`);
