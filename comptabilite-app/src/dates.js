// Helper unique d'affichage des dates comptables : JJ/MM/AAAA, sans heure, sans décalage de fuseau.
// Une chaîne ISO (« 2026-11-22T00:00:00.000Z », « 2026-11-28 20:46:23 », « 2026-11-22 ») garde le jour
// écrit : on lit AAAA-MM-JJ tel quel, on ne passe jamais par un Date local (sinon le 22 devient le 21).
export function fmtDate(value, empty = "—") {
  if (value == null || value === "") return empty;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return empty;
    const p = (n) => String(n).padStart(2, "0");
    return `${p(value.getUTCDate())}/${p(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : empty;
}
