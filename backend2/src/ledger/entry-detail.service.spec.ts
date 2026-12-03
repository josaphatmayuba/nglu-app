import { currencies, journalEntries, subAccounts } from "../database/schema";
import { EntryDetailService } from "./entry-detail.service";

function fakeDb(data: Map<unknown, any[]>) {
  return {
    select: () => ({
      from: (table: unknown) => {
        const chain: any = {
          where: () => chain, leftJoin: () => chain, orderBy: () => chain, limit: () => chain,
          then: (res: any, rej: any) => Promise.resolve(data.get(table) ?? []).then(res, rej),
        };
        return chain;
      },
    }),
  } as any;
}

describe("EntryDetailService", () => {
  it("lignes avec compte, devise DB, montants exacts, contre-passation liee", async () => {
    const ledger: any = {
      findOne: jest.fn().mockResolvedValue({
        entry: { id: 20, date: "2026-12-01", reference: "R1", particulars: "Retenue", status: "posted", currencyId: 1, reversalOfId: 19, reversedById: null, createdBy: null, sourceModule: null, relatedId: null },
        lines: [
          { id: 1, accountId: 5, side: "DEBIT", amount: "6400.00" },
          { id: 2, accountId: 6, side: "CREDIT", amount: "6400.00" },
        ],
      }),
    };
    const db = fakeDb(new Map<unknown, any[]>([
      [subAccounts, [{ id: 5, name: "Caution", parent: "Liability" }, { id: 6, name: "Loyers", parent: "Revenue" }]],
      [currencies, [{ id: 1, currencyCode: "USD", currencySymbol: "$" }]],
      [journalEntries, [{ id: 19, reference: "R0", particulars: "Origine", status: "reversed" }]],
    ]));
    const r = await new EntryDetailService(db, ledger).detail(20, 3, 1);
    expect(ledger.findOne).toHaveBeenCalledWith(20, 3, 1);
    expect(r.entry.currency).toEqual({ id: 1, code: "USD", symbol: "$" });
    expect(r.lines[0]).toMatchObject({ accountName: "Caution", amount: "6400.00" });
    expect(r.totalDebit).toBe("6400.00");
    expect(r.reverses).toMatchObject({ id: 19, reference: "R0" });
    expect(r.reversedBy).toBeNull();
  });
});
