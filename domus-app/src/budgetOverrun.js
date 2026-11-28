// Budget d'un ticket de maintenance : estime vs depense, PAR devise (rapprochement par currencyId,
// jamais par symbole, jamais de somme inter-devises). Tous les montants sont manipules en centimes entiers.

// Montants a 2 decimales : conversion en centimes entiers (pas un arrondi metier).
export const toCents = (value) => Math.round(Number(value || 0) * 100);

// Centimes entiers -> chaine "-12.34" (sans passer par un flottant).
export function fromCents(cents) {
  const c = Math.trunc(Number(cents || 0));
  const abs = Math.abs(c);
  return `${c < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

// Chaine decimale -> BigInt mis a l'echelle 10^decimals (null si invalide). Au-dela, arrondi a la decimale suivante.
export function parseScaled(value, decimals) {
  const s = String(value ?? "").trim().replace(",", ".");
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const frac = m[2] || "";
  const kept = frac.slice(0, decimals).padEnd(decimals, "0");
  const up = frac.length > decimals && frac[decimals] >= "5" ? 1n : 0n;
  return BigInt(`${m[1] || "0"}${kept}`) + up;
}

// Montant d'origine / taux (1 devise du ticket = taux devises d'origine) en centimes entiers (BigInt, taux a 10 decimales).
// null si saisie invalide ou taux nul.
export function convertCents(originalAmount, rate) {
  const o = parseScaled(originalAmount, 2);
  const r = parseScaled(rate, 10);
  if (o === null || r === null || o <= 0n || r <= 0n) return null;
  const num = o * 10n ** 10n;
  return Number((2n * num + r) / (2n * r));
}

// Cle de devise : currencyId si connu, sinon symbole (dernier recours, anciennes donnees).
export function currencyKey(currencyId, symbol) {
  return currencyId !== null && currencyId !== undefined && currencyId !== "" ? `id:${Number(currencyId)}` : `sym:${symbol || ""}`;
}

// Regroupe [{currencyId, symbol, <champ>}] par devise ; somme en centimes de chaque champ de `fields`.
export function groupByCurrency(list, fields) {
  const map = new Map();
  (list || []).forEach((item) => {
    const key = currencyKey(item.currencyId, item.symbol);
    const cur = map.get(key) || { key, currencyId: item.currencyId ?? null, symbol: item.symbol || "" };
    fields.forEach((f) => { cur[f] = (cur[f] || 0) + toCents(item[f]); });
    if (!cur.symbol && item.symbol) cur.symbol = item.symbol;
    map.set(key, cur);
  });
  return [...map.values()];
}

// none : pas d'estime ; ok : < 80 % ; warn : >= 80 % ; over : > 100 %.
export function budgetStatus(estimatedCents, spentCents) {
  if (!(estimatedCents > 0)) return "none";
  if (spentCents > estimatedCents) return "over";
  if (spentCents * 100 >= estimatedCents * 80) return "warn";
  return "ok";
}

// Ratio en % (1 decimale max) : c'est un ratio, pas de l'argent.
const pct1 = (num, den) => Math.round((num * 1000) / den) / 10;

export function formatPercent(p) {
  return Number(p).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

// Lignes de budget par devise d'un ticket.
// ticket : { estimatedCost } ; ticketCurrencyId / ticketSymbol : devise propre du ticket ;
// spent : [{ currencyId, symbol, amount }] (currencyId absent => devise du ticket).
export function ticketBudgetRows({ estimatedCost, ticketCurrencyId, ticketSymbol, spent }) {
  const entries = [{ currencyId: ticketCurrencyId ?? null, symbol: ticketSymbol, estimated: estimatedCost, spent: 0 }];
  (spent || []).forEach((e) => entries.push({
    currencyId: e.currencyId ?? ticketCurrencyId ?? null,
    symbol: e.symbol || ticketSymbol,
    estimated: 0,
    spent: e.amount,
  }));
  return groupByCurrency(entries, ["estimated", "spent"])
    .filter((row) => row.estimated || row.spent)
    .map((row) => {
      const status = budgetStatus(row.estimated, row.spent);
      const diff = row.spent - row.estimated;
      return {
        key: row.key,
        currencyId: row.currencyId,
        symbol: row.symbol,
        estimatedCents: row.estimated,
        spentCents: row.spent,
        diffCents: diff,
        status,
        percent: status === "none" ? null : pct1(row.spent, row.estimated),
        overPercent: status === "over" ? pct1(diff, row.estimated) : null,
      };
    });
}

// Cumul de plusieurs listes de lignes (resume global) : une ligne par devise, ecart recalcule.
export function sumBudgetRows(rowLists) {
  const flat = [];
  (rowLists || []).forEach((rows) => (rows || []).forEach((r) => flat.push({
    currencyId: r.currencyId, symbol: r.symbol, estimated: r.estimatedCents / 100, spent: r.spentCents / 100,
  })));
  return groupByCurrency(flat, ["estimated", "spent"]).map((row) => {
    const status = budgetStatus(row.estimated, row.spent);
    return {
      key: row.key, currencyId: row.currencyId, symbol: row.symbol,
      estimatedCents: row.estimated, spentCents: row.spent, diffCents: row.spent - row.estimated, status,
      percent: status === "none" ? null : pct1(row.spent, row.estimated),
      overPercent: status === "over" ? pct1(row.spent - row.estimated, row.estimated) : null,
    };
  }).filter((r) => r.estimatedCents || r.spentCents);
}

// Avertissement a la saisie d'un cout : prevu du nouveau cout + deja depense > estime (meme devise). null sinon.
export function costOverrunWarning({ estimatedCents, spentCents, plannedCents }) {
  if (!(estimatedCents > 0) || !(plannedCents > 0)) return null;
  const total = (spentCents || 0) + plannedCents;
  return total > estimatedCents ? { overCents: total - estimatedCents, estimatedCents } : null;
}
