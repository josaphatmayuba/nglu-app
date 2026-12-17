import { amountInWords } from "./amount-in-words";

describe("amountInWords", () => {
  it.each([
    ["3000.00", "trois mille"],
    ["300", "trois cents"],
    ["71", "soixante et onze"],
    ["80", "quatre-vingts"],
    ["80000", "quatre-vingt mille"],
    ["200000", "deux cent mille"],
    ["1250.5", "mille deux cent cinquante virgule 50"],
    ["0", ""],
  ])("%s", (input, expected) => {
    expect(amountInWords(input)).toBe(expected);
  });
});
