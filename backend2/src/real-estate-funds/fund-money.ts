// Montants exacts en centimes entiers (BigInt) : jamais de flottant ni d arrondi.

/** Parse "12.50" | 12.5 | "-3" en centimes. Refuse plus de 2 decimales (jamais d arrondi silencieux). */
export function toCents(value: number | string | null | undefined): bigint {
  if (value === null || value === undefined || value === "") return BigInt(0);
  const raw = typeof value === "number" ? value.toFixed(2) : String(value).trim();
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!m) throw new Error(`Montant invalide: ${raw}`);
  const frac = m[3] ?? "";
  if (/[1-9]/.test(frac.slice(2))) throw new Error(`Montant invalide (plus de 2 decimales): ${raw}`);
  const cents = BigInt(m[2]) * BigInt(100) + BigInt((frac + "00").slice(0, 2));
  return m[1] ? -cents : cents;
}

/** Centimes -> "12.50" (toujours 2 decimales). */
export function fromCents(cents: bigint): string {
  const neg = cents < BigInt(0);
  const abs = neg ? -cents : cents;
  const s = `${abs / BigInt(100)}.${(abs % BigInt(100)).toString().padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}
