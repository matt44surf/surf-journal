import { useEffect, useMemo, useState, type FormEvent } from "react";

type Swell = {
  direction: string;
  period: string;
  height: string;
};
type TideSnapshot = {
  stationId: string;
  stationName: string;
  observedAt: string;
  predictionFor: string;
  heightFt: number | null;
  trend: string;
  nextEvent: string;
  nextEventTime: string;
};
type Session = {
  id: string;
  surfedAt: string;
  spot: string;
  duration: number;
  waves: number | null;
  board: string;
  rating: string;
  notes: string;
  primarySwell: Swell;
  secondarySwell: Swell;
  windDirection: string;
  windSpeed: string;
  tide: TideSnapshot | null;
};
type Settings = { journalName: string; displayName: string };
type TideStation = { id: string; name: string };
type Spot = { name: string; region: string; station: TideStation };

const DB_NAME = "surf-journal-local";
const DB_VERSION = 1;
const STORE = "sessions";
const SETTINGS_KEY = "surf-journal-settings-v1";

const SD: TideStation = { id: "9410170", name: "San Diego (Broadway)" };
const LJ: TideStation = { id: "9410230", name: "La Jolla" };
const SC: TideStation = { id: "TWC0419", name: "San Clemente (NOAA subordinate prediction)" };
const SPOTS: Spot[] = [
  { name: "Trestles", region: "San Clemente", station: SC },
  { name: "Ocean Beach", region: "San Diego", station: SD },
  { name: "La Jolla Shores", region: "La Jolla", station: LJ },
  { name: "Pacific Beach", region: "San Diego", station: SD },
  { name: "Mission Beach", region: "San Diego", station: SD },
  { name: "Sunset Cliffs", region: "San Diego", station: SD },
  { name: "Black's Beach", region: "La Jolla", station: LJ },
  { name: "Torrey Pines", region: "La Jolla", station: LJ },
  { name: "Cardiff", region: "North County", station: LJ },
  { name: "Terramar", region: "North County", station: LJ },
  { name: "San Onofre State Beach", region: "San Clemente", station: SC },
  { name: "Doheny State Beach", region: "Dana Point", station: SC },
  { name: "Law Street", region: "Pacific Beach", station: SD },
  { name: "Old Man's at Tourmaline", region: "Pacific Beach", station: SD },
  { name: "Pacific Beach Point", region: "Pacific Beach", station: SD },
];

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function getSessions(): Promise<Session[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as Session[]).sort((a, b) => b.surfedAt.localeCompare(a.surfedAt)));
    request.onerror = () => reject(request.error);
  });
}
async function saveSession(session: Session) {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).put(session);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
async function replaceSessions(sessions: Session[]) {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.clear();
    sessions.forEach((session) => store.put(session));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
function readSettings(): Settings {
  try {
    return { journalName: "Surf Journal", displayName: "", ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { journalName: "Surf Journal", displayName: "" };
  }
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
function dateInputValue() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
async function fetchTide(station: TideStation): Promise<TideSnapshot> {
  const now = new Date();
  const end = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const params = new URLSearchParams({
    product: "predictions", application: "SurfJournal", begin_date: fmt(now), end_date: fmt(end),
    datum: "MLLW", station: station.id, time_zone: "lst_ldt", units: "english", interval: "6", format: "json",
  });
  const response = await fetch(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?${params}`);
  if (!response.ok) throw new Error("NOAA tide service is unavailable.");
  const payload = await response.json();
  const rows: { t: string; v: string }[] = payload.predictions || [];
  if (!rows.length) throw new Error("No tide predictions were returned for this station.");
  const points = rows.map((r) => ({ time: new Date(r.t), height: Number(r.v) })).filter((p) => Number.isFinite(p.height));
  if (!points.length) throw new Error("NOAA returned no usable tide predictions.");
  let nearest = points[0];
  for (const point of points) if (Math.abs(point.time.getTime() - now.getTime()) < Math.abs(nearest.time.getTime() - now.getTime())) nearest = point;
  const next = points.filter((p) => p.time > now);
  let nextEvent = "Prediction available";
  let nextEventTime = "";
  for (let i = 1; i < next.length - 1; i++) {
    const before = next[i - 1].height, current = next[i].height, after = next[i + 1].height;
    if ((current > before && current > after) || (current < before && current < after)) {
      nextEvent = current > before ? "High tide" : "Low tide";
      nextEventTime = next[i].time.toISOString();
      break;
    }
  }
  const later = points.find((p) => p.time.getTime() > nearest.time.getTime() + 5 * 60000);
  const trend = later ? (later.height > nearest.height ? "Rising" : later.height < nearest.height ? "Falling" : "Near steady") : "Unavailable";
  return {
    stationId: station.id, stationName: station.name, observedAt: now.toISOString(),
    predictionFor: nearest.time.toISOString(), heightFt: nearest.height, trend, nextEvent, nextEventTime,
  };
}

const inputClass = "w-full rounded-xl border border-[#dfe4da] bg-white px-3 py-3 text-sm text-[#26362a] outline-none focus:border-[#71866a] focus:ring-2 focus:ring-[#e4ebdf]";
const labelClass = "mb-1.5 block text-xs font-semibold text-[#667064]";

function App() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [settings, setSettings] = useState<Settings>(readSettings);
  const [tab, setTab] = useState<"Today" | "Journal" | "You">("Today");
  const [showForm, setShowForm] = useState(false);
  const [spot, setSpot] = useState(SPOTS[0].name);
  const [tide, setTide] = useState<TideSnapshot | null>(null);
  const [tideStatus, setTideStatus] = useState("Loading tide predictions…");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const selectedSpot = SPOTS.find((s) => s.name === spot) || SPOTS[0];
  const todaySessions = sessions.filter((s) => new Date(s.surfedAt).toDateString() === new Date().toDateString());
  const totalWaves = todaySessions.reduce((sum, s) => sum + (s.waves || 0), 0);
  const latest = sessions[0];

  useEffect(() => {
    getSessions().then(setSessions).catch(() => setMessage("Could not open local storage. Please use a current version of Safari or Chrome."));
  }, []);
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);
  useEffect(() => {
    let active = true;
    setTide(null);
    setTideStatus("Loading NOAA tide predictions…");
    fetchTide(selectedSpot.station).then((value) => {
      if (active) { setTide(value); setTideStatus("NOAA tide prediction"); }
    }).catch(() => {
      if (active) setTideStatus("Tide feed unavailable — you can still log manually");
    });
    return () => { active = false; };
  }, [selectedSpot.station.id]);

  const weekSummary = useMemo(() => {
    const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return sessions.filter((s) => new Date(s.surfedAt).getTime() >= since).length;
  }, [sessions]);

  async function submitSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const session: Session = {
      id: crypto.randomUUID(),
      surfedAt: new Date(String(data.get("surfedAt"))).toISOString(),
      spot: String(data.get("spot")),
      duration: Number(data.get("duration") || 0),
      waves: data.get("waves") === "" ? null : Number(data.get("waves")),
      board: String(data.get("board") || ""),
      rating: String(data.get("rating") || "Good"),
      notes: String(data.get("notes") || ""),
      primarySwell: {
        direction: String(data.get("primaryDirection") || ""),
        period: String(data.get("primaryPeriod") || ""),
        height: String(data.get("primaryHeight") || ""),
      },
      secondarySwell: {
        direction: String(data.get("secondaryDirection") || ""),
        period: String(data.get("secondaryPeriod") || ""),
        height: String(data.get("secondaryHeight") || ""),
      },
      windDirection: String(data.get("windDirection") || ""),
      windSpeed: String(data.get("windSpeed") || ""),
      tide,
    };
    setBusy(true);
    try {
      await saveSession(session);
      setSessions((current) => [session, ...current].sort((a, b) => b.surfedAt.localeCompare(a.surfedAt)));
      setShowForm(false);
      setMessage("Session saved on this device.");
    } catch {
      setMessage("Could not save this session. Check available device storage.");
    } finally {
      setBusy(false);
    }
  }

  function exportBackup() {
    const payload = { format: "surf-journal-backup", version: 1, exportedAt: new Date().toISOString(), settings, sessions };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `surf-journal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  async function importBackup(file?: File) {
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      if (payload.format !== "surf-journal-backup" || !Array.isArray(payload.sessions)) throw new Error("This file is not a Surf Journal backup.");
      if (!window.confirm(`Import ${payload.sessions.length} sessions? This replaces the sessions currently stored on this device.`)) return;
      await replaceSessions(payload.sessions);
      setSessions(payload.sessions);
      if (payload.settings) setSettings({ ...settings, ...payload.settings });
      setMessage("Backup imported successfully.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not import that backup.");
    }
  }

  return (
    <main className="min-h-screen bg-[#e9e9e5] text-[#20231f]">
      <div className="mx-auto min-h-screen max-w-[520px] bg-[#f8f8f4] pb-28 shadow-[0_0_60px_rgba(20,25,18,0.08)]">
        <header className="px-5 pb-5 pt-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#8b8f87]">{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date())}</p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight">{settings.journalName || "Surf Journal"}</h1>
              <p className="mt-1 text-sm text-[#838a80]">{settings.displayName ? `Welcome, ${settings.displayName}` : "Your sessions, your notes, your local journal."}</p>
            </div>
            <div className="grid size-11 shrink-0 place-items-center rounded-full bg-[#d9e3d4] text-[#3c5235]"><span aria-hidden="true">〰</span></div>
          </div>
        </header>

        {message && <div role="status" className="mx-5 mb-4 rounded-xl bg-[#edf2e8] px-4 py-3 text-sm text-[#4f6548]">{message}<button className="float-right font-bold" onClick={() => setMessage("")} aria-label="Dismiss">×</button></div>}

        <section className="px-5">
          {tab === "Today" && <>
            <div className="mb-4 grid grid-cols-2 gap-3">
              <article className="rounded-3xl bg-[#26362a] p-5 text-white">
                <p className="text-xs text-white/65">SESSIONS TODAY</p><p className="mt-3 text-4xl font-semibold">{todaySessions.length}</p><p className="mt-1 text-xs text-white/65">{totalWaves} waves logged</p>
              </article>
              <article className="rounded-3xl bg-[#ece4d4] p-5">
                <p className="text-xs font-semibold text-[#8b7a5c]">LAST 7 DAYS</p><p className="mt-3 text-4xl font-semibold">{weekSummary}</p><p className="mt-1 text-xs text-[#8d8577]">sessions recorded</p>
              </article>
            </div>
            <article className="mb-5 rounded-3xl border border-[#e8e8e1] bg-white p-4">
              <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Tide reference</h2><span className="text-[10px] font-semibold uppercase tracking-wide text-[#71816b]">{tide ? "NOAA" : "LIVE LOOKUP"}</span></div>
              <label className={`${labelClass} mt-3`}>Selected surf spot</label>
              <select className={inputClass} value={spot} onChange={(e) => setSpot(e.target.value)}>{SPOTS.map((s) => <option key={s.name}>{s.name}</option>)}</select>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#f3f5f0] p-3"><p className="text-[10px] text-[#899185]">PREDICTED HEIGHT</p><p className="mt-1 text-xl font-semibold">{tide?.heightFt == null ? "—" : `${tide.heightFt.toFixed(2)} ft`}</p></div>
                <div className="rounded-2xl bg-[#f3f5f0] p-3"><p className="text-[10px] text-[#899185]">TIDE TREND</p><p className="mt-1 text-xl font-semibold">{tide?.trend || "—"}</p></div>
              </div>
              <p className="mt-3 text-xs text-[#7e8679]">{tideStatus}{tide ? ` · ${tide.stationName} (${tide.stationId}) · MLLW · prediction for ${dateLabel(tide.predictionFor)} · fetched ${dateLabel(tide.observedAt)}` : ""}</p>
              {tide && <p className="mt-1 text-xs text-[#7e8679]">{tide.nextEvent}{tide.nextEventTime ? ` · ${dateLabel(tide.nextEventTime)}` : ""}</p>}
              <p className="mt-2 text-[11px] leading-5 text-[#999f95]">Tide is a NOAA prediction from a nearby reference station, not a measurement at the break. Refreshes when you change spots.</p>
            </article>
            <div className="mb-3 flex items-end justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#9a9d96]">Your activity</p><h2 className="mt-1 text-xl font-semibold">Recent sessions</h2></div><button onClick={() => setTab("Journal")} className="text-xs font-semibold text-[#61735d]">View journal →</button></div>
            {sessions.length === 0 ? <div className="rounded-3xl border border-dashed border-[#d8ddd3] bg-white/70 px-5 py-10 text-center"><div className="text-3xl">🌊</div><h3 className="mt-3 font-semibold">Your journal starts here</h3><p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-[#858a81]">No sample sessions or made-up conditions. Log a surf and build your own history.</p><button onClick={() => setShowForm(true)} className="mt-5 rounded-full bg-[#c8e26b] px-5 py-3 text-sm font-bold text-[#25301f]">Log your first session</button></div> : <div className="space-y-3">{sessions.slice(0, 5).map((s) => <SessionCard key={s.id} session={s} />)}</div>}
          </>}

          {tab === "Journal" && <>
            <div className="mb-4 flex items-end justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#9a9d96]">Your history</p><h2 className="mt-1 text-2xl font-semibold">Surf journal</h2></div><span className="text-xs text-[#899185]">{sessions.length} entries</span></div>
            {sessions.length === 0 ? <p className="rounded-2xl bg-white p-6 text-center text-sm text-[#858a81]">Your saved sessions will appear here.</p> : <div className="space-y-3">{sessions.map((s) => <SessionCard key={s.id} session={s} />)}</div>}
          </>}

          {tab === "You" && <>
            <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#9a9d96]">Personalize</p><h2 className="mt-1 text-2xl font-semibold">Your journal</h2>
            <div className="mt-5 space-y-4 rounded-3xl border border-[#e8e8e1] bg-white p-5">
              <label className="block"><span className={labelClass}>Journal name</span><input className={inputClass} value={settings.journalName} onChange={(e) => setSettings({ ...settings, journalName: e.target.value })} placeholder="Surf Journal" /></label>
              <label className="block"><span className={labelClass}>Your display name (optional)</span><input className={inputClass} value={settings.displayName} onChange={(e) => setSettings({ ...settings, displayName: e.target.value })} placeholder="What should the journal call you?" /></label>
              <div className="border-t border-[#edf0e9] pt-4"><h3 className="font-semibold">Backup and restore</h3><p className="mt-1 text-xs leading-5 text-[#858a81]">Export a JSON backup regularly. It contains your sessions and journal settings. Keep it somewhere safe.</p><div className="mt-3 flex flex-wrap gap-2"><button onClick={exportBackup} className="rounded-full bg-[#26362a] px-4 py-2.5 text-xs font-bold text-white">Export backup</button><label className="cursor-pointer rounded-full border border-[#dfe4da] px-4 py-2.5 text-xs font-bold text-[#42523e]">Import backup<input className="hidden" type="file" accept="application/json,.json" onChange={(e) => importBackup(e.target.files?.[0])} /></label></div></div>
              <div className="border-t border-[#edf0e9] pt-4"><h3 className="font-semibold">Privacy</h3><p className="mt-1 text-xs leading-5 text-[#858a81]">Sessions are stored in IndexedDB on this browser and device. They are not sent to an account or uploaded to GitHub. Anyone using this same browser profile may be able to access them.</p></div>
            </div>
          </>}
        </section>

        <button onClick={() => setShowForm(true)} className="fixed bottom-[86px] left-1/2 z-20 -translate-x-1/2 rounded-full bg-[#c8e26b] px-6 py-3.5 text-sm font-bold text-[#25301f] shadow-lg">＋ Log surf</button>
        <nav className="fixed bottom-0 left-1/2 z-10 flex h-[72px] w-full max-w-[520px] -translate-x-1/2 justify-around border-t border-[#e4e5de] bg-[#fbfbf8]/95 px-3 pt-3 backdrop-blur-xl">
          {(["Today", "Journal", "You"] as const).map((name) => <button key={name} onClick={() => setTab(name)} className={`flex w-20 flex-col items-center gap-1 text-xs font-semibold ${tab === name ? "text-[#26362a]" : "text-[#a0a49c]"}`}><span className="text-lg">{name === "Today" ? "⌂" : name === "Journal" ? "▤" : "◉"}</span>{name}</button>)}
        </nav>

        {showForm && <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#1d211d]/40 px-2 backdrop-blur-sm" onClick={() => setShowForm(false)}>
          <form onSubmit={submitSession} onClick={(e) => e.stopPropagation()} className="mb-2 max-h-[94dvh] w-full max-w-[500px] overflow-y-auto rounded-[28px] bg-[#fbfbf7] p-5 shadow-2xl">
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-[#d7d9d2]" /><p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#91958d]">New entry</p><h2 className="mt-1 text-2xl font-semibold">Log a surf session</h2>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <label className="col-span-2"><span className={labelClass}>Surf spot</span><select name="spot" className={inputClass} defaultValue={spot} onChange={(e) => setSpot(e.target.value)}>{SPOTS.map((s) => <option key={s.name}>{s.name}</option>)}</select></label>
              <label className="col-span-2"><span className={labelClass}>Date and time</span><input name="surfedAt" type="datetime-local" defaultValue={dateInputValue()} required className={inputClass} /></label>
              <label><span className={labelClass}>Duration (minutes)</span><input name="duration" type="number" min="1" defaultValue="60" required className={inputClass} /></label>
              <label><span className={labelClass}>Waves caught (optional)</span><input name="waves" type="number" min="0" placeholder="—" className={inputClass} /></label>
              <label><span className={labelClass}>Board</span><input name="board" placeholder="Board used" className={inputClass} /></label>
              <label><span className={labelClass}>Session rating</span><select name="rating" className={inputClass}><option>Good</option><option>Great</option><option>Epic</option><option>Average</option><option>Not great</option></select></label>
            </div>
            <div className="mt-5 rounded-2xl bg-[#eef2e9] p-4"><h3 className="text-sm font-semibold">Swell details</h3><p className="mb-3 mt-1 text-[11px] text-[#7c8676]">Record swell direction and period. Height is optional and should be treated as offshore context, not exact breaking-wave height.</p>
              <div className="grid grid-cols-3 gap-2"><label><span className={labelClass}>Primary dir.</span><input name="primaryDirection" placeholder="e.g. WNW" className={inputClass} /></label><label><span className={labelClass}>Period (sec)</span><input name="primaryPeriod" type="number" min="0" step="0.1" placeholder="12" className={inputClass} /></label><label><span className={labelClass}>Height (ft)</span><input name="primaryHeight" type="number" min="0" step="0.1" placeholder="—" className={inputClass} /></label></div>
              <div className="mt-3 grid grid-cols-3 gap-2"><label><span className={labelClass}>Secondary dir.</span><input name="secondaryDirection" placeholder="e.g. S" className={inputClass} /></label><label><span className={labelClass}>Period (sec)</span><input name="secondaryPeriod" type="number" min="0" step="0.1" placeholder="—" className={inputClass} /></label><label><span className={labelClass}>Height (ft)</span><input name="secondaryHeight" type="number" min="0" step="0.1" placeholder="—" className={inputClass} /></label></div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3"><label><span className={labelClass}>Wind direction</span><input name="windDirection" placeholder="e.g. E" className={inputClass} /></label><label><span className={labelClass}>Wind speed (kt)</span><input name="windSpeed" type="number" min="0" step="0.1" placeholder="—" className={inputClass} /></label></div>
            <label className="mt-4 block"><span className={labelClass}>Session notes</span><textarea name="notes" rows={3} placeholder="Crowd, waves, what worked, what you want to remember…" className={inputClass} /></label>
            <div className="mt-4 rounded-xl bg-white px-3 py-3 text-[11px] leading-5 text-[#7c8676]">Tide snapshot: {tide ? `${tide.heightFt?.toFixed(2)} ft · ${tide.trend} · ${tide.stationName} · ${tide.stationId}` : "Unavailable; you can still save your session."} Predictions are saved with the session and include the source and timestamp.</div>
            <button disabled={busy} type="submit" className="mt-4 w-full rounded-2xl bg-[#26362a] py-4 text-sm font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Save session to this device"}</button>
            <button type="button" onClick={() => setShowForm(false)} className="mt-2 w-full py-3 text-sm font-semibold text-[#858981]">Cancel</button>
          </form>
        </div>}
      </div>
    </main>
  );
}

function SessionCard({ session }: { session: Session }) {
  const p = session.primarySwell;
  return <article className="rounded-2xl border border-[#ebebe5] bg-white p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-[#92988e]">{dateLabel(session.surfedAt)}</p><h3 className="mt-1 font-semibold">{session.spot}</h3></div><span className="rounded-full bg-[#eef2e9] px-3 py-1 text-xs font-semibold text-[#56684f]">{session.rating}</span></div>
    <p className="mt-2 text-xs text-[#858a81]">{session.duration} min{session.waves == null ? "" : ` · ${session.waves} waves`}{session.board ? ` · ${session.board}` : ""}</p>
    {(p.direction || p.period || p.height) && <p className="mt-2 text-xs text-[#65735f]">Primary swell: {[p.direction, p.period && `${p.period}s`, p.height && `${p.height}ft (offshore)`].filter(Boolean).join(" · ")}</p>}
    {session.tide && <p className="mt-1 text-xs text-[#65735f]">Tide: {session.tide.heightFt?.toFixed(2)} ft · {session.tide.trend} · NOAA {session.tide.stationId}</p>}
    {session.notes && <p className="mt-3 whitespace-pre-wrap text-sm leading-5 text-[#6f776c]">{session.notes}</p>}
  </article>;
}

export default App;
