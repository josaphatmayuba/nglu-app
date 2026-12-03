// Filtre Libres / Occupes / En preavis pour les biens et unites (Domus).
export const OCCUPANCY_FILTERS = [
  { key: "all", label: "Tous" },
  { key: "free", label: "Libres" },
  { key: "occupied", label: "Occupés" },
  { key: "ending", label: "En préavis" },
];
export const ENDING_WINDOW_DAYS = 60;

function toDay(value) {
  if (!value) return null;
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Bail actif a la date du jour : statut actif (ou vide), debut <= aujourd'hui,
// pas de fin / terminaison deja passee.
export function isLeaseActiveToday(lease, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const status = String(lease?.status || "active").toLowerCase();
  if (status !== "active") return false;
  const start = toDay(lease.startDate);
  if (start && start > today) return false;
  const end = toDay(lease.terminationDate) || toDay(lease.endDate);
  if (end && end < today) return false;
  return true;
}

// Bail se terminant : terminaison planifiee, ou fin de bail dans les 60 jours.
export function isLeaseEnding(lease, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = toDay(lease.terminationDate) || toDay(lease.endDate);
  if (!end) return false;
  const limit = new Date(today); limit.setDate(limit.getDate() + ENDING_WINDOW_DAYS);
  return end >= today && end <= limit;
}

// Map unitId -> "occupied" | "ending" ; absent = libre.
export function buildOccupancyByUnit(leases, now = new Date()) {
  const map = new Map();
  (leases || []).forEach((lease) => {
    if (!lease?.unitId || !isLeaseActiveToday(lease, now)) return;
    const key = String(lease.unitId);
    const state = isLeaseEnding(lease, now) ? "ending" : "occupied";
    if (map.get(key) !== "occupied") map.set(key, state);
  });
  return map;
}

export function unitOccupancy(unitId, occupancyByUnit) {
  return occupancyByUnit.get(String(unitId)) || "free";
}

export function unitMatchesOccupancy(state, filter) {
  if (filter === "all") return true;
  if (filter === "free") return state === "free";
  if (filter === "occupied") return state !== "free";
  return state === "ending";
}

export function countByOccupancy(states) {
  const c = { all: states.length, free: 0, occupied: 0, ending: 0 };
  states.forEach((s) => { if (s === "free") c.free += 1; else { c.occupied += 1; if (s === "ending") c.ending += 1; } });
  return c;
}

export function readStoredFilter(key) {
  try {
    const v = localStorage.getItem(key);
    return OCCUPANCY_FILTERS.some((f) => f.key === v) ? v : "all";
  } catch { return "all"; }
}
export function storeFilter(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}
