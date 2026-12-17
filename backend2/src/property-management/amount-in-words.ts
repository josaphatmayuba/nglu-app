// Montant en toutes lettres (francais) pour les modeles de contrat. Les centimes ne sont jamais arrondis.
const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const TENS = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"];

function below100(n: number): string {
  if (n <= 16) return UNITS[n];
  if (n < 20) return `dix-${UNITS[n - 10]}`;
  if (n < 70) {
    const u = n % 10;
    const t = TENS[Math.floor(n / 10)];
    if (!u) return t;
    return u === 1 ? `${t} et un` : `${t}-${UNITS[u]}`;
  }
  if (n < 80) return n === 71 ? "soixante et onze" : `soixante-${below100(n - 60)}`;
  return n === 80 ? "quatre-vingts" : `quatre-vingt-${below100(n - 80)}`;
}

// final = false : devant « mille », « cent » et « vingt » restent invariables.
function below1000(n: number, final: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  let out = "";
  if (h) out = h === 1 ? "cent" : `${UNITS[h]} cent${!r && final ? "s" : ""}`;
  if (r) {
    const rest = below100(r);
    out = `${out} ${!final && r === 80 ? "quatre-vingt" : rest}`.trim();
  }
  return out;
}

function integerInWords(n: number): string {
  if (n === 0) return UNITS[0];
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  if (millions) parts.push(`${integerInWords(millions)} million${millions > 1 ? "s" : ""}`);
  if (thousands) parts.push(thousands === 1 ? "mille" : `${below1000(thousands, false)} mille`);
  if (rest) parts.push(below1000(rest, true));
  return parts.join(" ");
}

export function amountInWords(value: string | number | null | undefined): string {
  if (value == null || value === "") return "";
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match || Number(value) <= 0) return "";
  const words = integerInWords(Number(match[1]));
  const cents = (match[2] ?? "").replace(/0+$/, "");
  return cents ? `${words} virgule ${cents.padEnd(2, "0")}` : words;
}
