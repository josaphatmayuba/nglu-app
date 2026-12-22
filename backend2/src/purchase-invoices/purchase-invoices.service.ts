import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { and, asc, count, desc, eq, gte, isNull, like, lte, or, sql, sum } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import {
  accounts,
  appSettings,
  currencies,
  journalEntries,
  ledgerPendingEntries,
  subAccounts,
  paymentPurchaseInvoices,
  products,
  purchaseInvoiceProducts,
  purchaseInvoices,
  suppliers,
  transactions,
} from "../database/schema";
import type { Database } from "../database/types";
import { readOrgAppSetting } from "../app-settings/org-app-setting";
import { LedgerService, type LedgerLineInput } from "../ledger/ledger.service";
import { TreasuryResolver, type TreasuryMethod } from "../ledger/treasury-resolver";
import { treasuryMethodOf } from "../ledger/treasury-method";
import { WorkflowService } from "../workflow/workflow.service";
import { assertPaidWithinTotal, assertPaymentWithinDue, computePurchaseTotals, fromCents, money, toCents, weightedAvgUnitPrice } from "../common/invoice-money.util";
import {
  CreatePaymentPurchaseInvoiceDto,
  CreatePurchaseInvoiceDto,
  LegacySupplierPaymentDto,
} from "./dto/purchase-invoice.dto";

function generateInvoiceId(prefix: string, length = 13): string {
  const chars = "ABCDEFGHOPQRSTUYZ0123456IJKLMN789VWX";
  let id = prefix + "_";
  for (let i = 0; i < length; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}

@Injectable()
export class PurchaseInvoicesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly workflow: WorkflowService,
    // Sous-caisses : module "purchase" (sans route configuree = Cash/Bank/Mobile Money par nom).
    @Optional() private readonly treasuryResolver?: TreasuryResolver,
  ) {}

  private _treasury?: TreasuryResolver;
  private get treasury(): TreasuryResolver {
    return this.treasuryResolver ?? (this._treasury ??= new TreasuryResolver(this.db));
  }

  /**
   * Sous-compte actif `name` DE L ORG (le plus ancien), cree sous la racine `rootName` de l org si absent.
   * Jamais d id en dur ni d id d une autre org : 400 explicite si la racine manque.
   */
  private async resolveOrgSubAccount(orgId: number, name: string, rootName: "Asset" | "Liability"): Promise<number> {
    const found = await this.db
      .select({ id: subAccounts.id })
      .from(subAccounts)
      .where(and(eq(subAccounts.name, name), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
      .orderBy(asc(subAccounts.id))
      .limit(1);
    if (found.length) return Number(found[0].id);
    const roots = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.name, rootName), eq(accounts.organizationId, orgId)))
      .orderBy(asc(accounts.id))
      .limit(1);
    if (!roots.length) {
      throw new BadRequestException(
        `Compte racine ${rootName} introuvable pour l'organisation ${orgId} (necessaire pour le sous-compte ${name}).`,
      );
    }
    const [res] = await this.db.insert(subAccounts).values({
      organizationId: orgId,
      name,
      accountId: roots[0].id,
      status: "true",
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    } as any);
    return Number((res as any).insertId);
  }

  /**
   * Compte de tresorerie credite par un paiement fournisseur, toujours DE L ORG :
   * 1) paymentType = sous-compte actif de l org (Cash central -> route "purchase:cash" si configuree) ;
   *    codes historiques 1=Cash / 2=Bank resolus par nom ; autre id etranger -> 400 ;
   * 2) sinon paymentMethod (cash | bank | mobile_money, libelles UI acceptes) ;
   * 3) sinon Cash (comportement historique creditId 1), signale par defaulted=true.
   */
  async resolvePaymentAccount(
    orgId: number,
    paymentType?: number | null,
    paymentMethod?: string | null,
  ): Promise<{ id: number; method: TreasuryMethod | null; defaulted: boolean }> {
    const viaResolver = async (method: TreasuryMethod, defaulted = false) => ({
      id: await this.treasury.resolve(orgId, "purchase", method),
      method,
      defaulted,
    });
    if (paymentType != null) {
      const [own] = await this.db
        .select({ id: subAccounts.id })
        .from(subAccounts)
        .where(and(eq(subAccounts.id, Number(paymentType)), eq(subAccounts.organizationId, orgId), eq(subAccounts.status, "true")))
        .limit(1);
      if (own) {
        const central = await this.treasury.resolveByName(orgId, "cash");
        if (Number(own.id) === central) return viaResolver("cash");
        return { id: Number(own.id), method: null, defaulted: false };
      }
      if (Number(paymentType) === 1) return viaResolver("cash");
      if (Number(paymentType) === 2) return viaResolver("bank");
      throw new BadRequestException("Compte de paiement inconnu pour cette organisation.");
    }
    const method = treasuryMethodOf(paymentMethod);
    if (method) return viaResolver(method);
    return viaResolver("cash", true);
  }

  /** Soumet la facture d'achat au circuit d'approbation (no-op si pas de workflow). */
  private async submitForApproval(invoiceId: string, orgId: number, userId?: number) {
    try {
      await this.workflow.submit(
        { workflowKey: "exp_approval", entityType: "purchase", entityId: String(invoiceId) },
        orgId,
        userId,
      );
    } catch (err) {
      console.warn("[PurchaseInvoices] submitForApproval skipped:", (err as Error).message);
    }
  }

  /** Approuve une facture d'achat ; comptabilise l'ecriture en attente a l'approbation finale. */
  async approveInvoice(invoiceId: string, comment: string | undefined, orgId: number, userId?: number) {
    const instances = await this.workflow.listInstances(orgId, "pending");
    const inst = instances.find(
      (i: any) => i.entityType === "purchase" && i.entityId === String(invoiceId),
    );
    if (!inst) throw new NotFoundException("Aucune instance d'approbation en attente pour cette facture.");
    const result = await this.workflow.approve((inst as any).id, comment, orgId, userId);
    if (result.status === "approved") {
      await this.ledger.approveAndPost("purchase", String(invoiceId), orgId, userId);
    }
    return { invoiceId, approval: result };
  }

  async create(input: CreatePurchaseInvoiceDto, orgId: number) {
    // 1. Validate supplier
    const [supplier] = await this.db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, orgId)))
      .limit(1);

    if (!supplier) {
      throw new BadRequestException("Supplier not found.");
    }

    const invoiceProducts = input.purchaseInvoiceProduct ?? [];

    // 2. Calculate totals (bug #20 : en centimes entiers, chaque ligne arrondie
    // au centime exact, totaux = somme exacte des lignes ; colonnes DECIMAL(18,2)).
    const totals = computePurchaseTotals(invoiceProducts, input.paidAmount ?? []);
    const { totalPurchasePrice, totalTax, dueAmount } = totals;
    const totalPaidAmount = totals.paidAmount;
    assertPaidWithinTotal(totalPaidAmount, money(totalPurchasePrice + totalTax));

    // 3. Create invoice
    const invoiceId = generateInvoiceId("P");

    // Resolve currency: explicit input or fallback to app default
    let currencyId = input.currencyId ?? null;
    if (!currencyId) {
      const setting = await readOrgAppSetting(this.db, orgId, { currencyId: appSettings.currencyId });
      currencyId = (setting?.currencyId as number | null) ?? null;
    }

    // Comptes resolus PAR NOM dans l'org AVANT toute ecriture (plus d'ids 3/5/15/1 en dur) :
    // une racine manquante => 400 sans facture orpheline.
    const inventoryId = totalPurchasePrice > 0 ? await this.resolveOrgSubAccount(orgId, "Inventory", "Asset") : 0;
    const payableId = await this.resolveOrgSubAccount(orgId, "Accounts Payable", "Liability");
    const taxId = totalTax > 0 ? await this.resolveOrgSubAccount(orgId, "Tax", "Liability") : 0;
    const paymentAccounts: Array<{ amount: number; accountId: number }> = [];
    for (const payment of input.paidAmount ?? []) {
      if (payment.amount > 0) {
        const acc = await this.resolvePaymentAccount(orgId, payment.paymentType ?? null, null);
        paymentAccounts.push({ amount: payment.amount, accountId: acc.id });
      }
    }

    await this.db.insert(purchaseInvoices).values({
      id: invoiceId,
      organizationId: orgId,
      date: new Date(input.date),
      invoiceMemoNo: input.invoiceMemoNo ?? null,
      supplierMemoNo: input.supplierMemoNo ?? null,
      totalAmount: totalPurchasePrice,
      totalTax,
      paidAmount: totalPaidAmount,
      dueAmount,
      supplierId: input.supplierId,
      currencyId,
      note: input.note ?? null,
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    });

    // 4. Create invoice products
    for (let i = 0; i < invoiceProducts.length; i++) {
      const item = invoiceProducts[i];
      const { taxAmount, finalAmount } = totals.lines[i];

      await this.db.insert(purchaseInvoiceProducts).values({
        invoiceId,
        productId: item.productId,
        productQuantity: item.productQuantity,
        productUnitPurchasePrice: item.productUnitPurchasePrice,
        productFinalAmount: finalAmount,
        tax: item.tax ?? 0,
        taxAmount,
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      });
    }

    // 5. Create transactions
    if (totalPurchasePrice > 0) {
      await this.db.insert(transactions).values({
        date: sql`CURRENT_TIMESTAMP`,
        debitId: inventoryId,
        creditId: payableId,
        particulars: `Purchase invoice ${invoiceId}`,
        amount: totalPurchasePrice,
        currencyId,
        type: "purchase",
        relatedId: invoiceId,
        organizationId: orgId,
        status: "true",
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      });
    }

    if (totalTax > 0) {
      await this.db.insert(transactions).values({
        date: sql`CURRENT_TIMESTAMP`,
        debitId: taxId,
        creditId: payableId,
        particulars: `Tax for purchase invoice ${invoiceId}`,
        amount: totalTax,
        currencyId,
        type: "purchase",
        relatedId: invoiceId,
        organizationId: orgId,
        status: "true",
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      });
    }

    for (const payment of paymentAccounts) {
      await this.db.insert(transactions).values({
        date: sql`CURRENT_TIMESTAMP`,
        debitId: payableId,
        creditId: payment.accountId,
        particulars: `Payment for purchase invoice ${invoiceId}`,
        amount: payment.amount,
        currencyId,
        type: "purchase",
        relatedId: invoiceId,
        organizationId: orgId,
        status: "true",
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      });
    }

    // 5 bis. Ecriture comptable moderne (partie double) via LedgerService.
    // Dual-write strangler ; idempotent par facture. Lignes alignees sur les
    // transactions plates ci-dessus (achat: Inventory/Accounts Payable, tva: Tax/Accounts Payable,
    // paiement: Accounts Payable/tresorerie), comptes de l'org. Devise = devise de la facture.
    const ledgerLines: LedgerLineInput[] = [];
    if (totalPurchasePrice > 0) {
      ledgerLines.push(
        { accountId: inventoryId, side: "DEBIT", amount: totalPurchasePrice, description: `Inventory ${invoiceId}` },
        { accountId: payableId, side: "CREDIT", amount: totalPurchasePrice, description: `Purchase invoice ${invoiceId}` },
      );
    }
    if (totalTax > 0) {
      ledgerLines.push(
        { accountId: taxId, side: "DEBIT", amount: totalTax, description: `VAT input ${invoiceId}` },
        { accountId: payableId, side: "CREDIT", amount: totalTax, description: `Tax for purchase invoice ${invoiceId}` },
      );
    }
    for (const payment of paymentAccounts) {
      ledgerLines.push(
        { accountId: payableId, side: "DEBIT", amount: payment.amount, description: `Payment ${invoiceId}` },
        { accountId: payment.accountId, side: "CREDIT", amount: payment.amount, description: `Payment for purchase invoice ${invoiceId}` },
      );
    }
    if (ledgerLines.length >= 2) {
      await this.ledger.post(
        {
          // Bug #109 : date de la facture (sinon une facture approuvee plus tard est datee du jour d'approbation).
          date: new Date(input.date),
          reference: `PURCH-${invoiceId}`,
          particulars: `Purchase invoice ${invoiceId}`,
          sourceModule: "purchase",
          relatedId: invoiceId,
          currencyId: currencyId ?? undefined,
          idempotencyKey: `purchase:${invoiceId}`,
          lines: ledgerLines,
        },
        orgId,
      );
    }

    // 6. Update product stock (increase and recalculate avg purchase price)
    for (const item of invoiceProducts) {
      const [product] = await this.db
        .select({
          id: products.id,
          productQuantity: products.productQuantity,
          productPurchasePrice: products.productPurchasePrice,
        })
        .from(products)
        .where(eq(products.id, item.productId))
        .limit(1);

      if (product) {
        const currentQty = product.productQuantity ?? 0;
        const currentPrice = product.productPurchasePrice ?? 0;
        const totalQty = currentQty + item.productQuantity;
        const newAvgPrice = weightedAvgUnitPrice(
          currentQty,
          currentPrice,
          item.productQuantity,
          item.productUnitPurchasePrice,
        );

        await this.db
          .update(products)
          .set({
            productQuantity: totalQty,
            productPurchasePrice: newAvgPrice,
            ...(item.productUnitSalePrice !== undefined
              ? { productSalePrice: item.productUnitSalePrice }
              : {}),
            updatedAt: sql`CURRENT_TIMESTAMP`,
          })
          .where(eq(products.id, item.productId));
      }
    }

    // Soumet au circuit d'approbation (effectif si le module purchase est gate).
    await this.submitForApproval(invoiceId, orgId);

    return this.findOne(invoiceId, orgId);
  }

  async findAll(query: Record<string, string>, orgId: number) {
    if (query["query"] === "info") {
      const [row] = await this.db
        .select({
          totalCount: count(purchaseInvoices.id),
          totalAmount: sum(purchaseInvoices.totalAmount),
          totalPaidAmount: sum(purchaseInvoices.paidAmount),
          totalDueAmount: sum(purchaseInvoices.dueAmount),
        })
        .from(purchaseInvoices)
        .where(and(eq(purchaseInvoices.organizationId, orgId), eq(purchaseInvoices.status, "true")));

      return {
        _count: { id: Number(row.totalCount ?? 0) },
        _sum: {
          totalAmount: row.totalAmount ?? null,
          paidAmount: row.totalPaidAmount ?? null,
          dueAmount: row.totalDueAmount ?? null,
        },
      };
    }

    const { skip, limit } = this.pagination(query);
    const conditions = this.filterConditions(query, orgId);
    const where = conditions.length ? and(...conditions) : undefined;

    const rows = await this.db
      .select({
        id: purchaseInvoices.id,
        date: purchaseInvoices.date,
        invoiceMemoNo: purchaseInvoices.invoiceMemoNo,
        supplierMemoNo: purchaseInvoices.supplierMemoNo,
        totalAmount: purchaseInvoices.totalAmount,
        totalTax: purchaseInvoices.totalTax,
        paidAmount: purchaseInvoices.paidAmount,
        dueAmount: purchaseInvoices.dueAmount,
        supplierId: purchaseInvoices.supplierId,
        currencyId: purchaseInvoices.currencyId,
        note: purchaseInvoices.note,
        createdAt: purchaseInvoices.createdAt,
        updatedAt: purchaseInvoices.updatedAt,
        supplierName: suppliers.name,
        supplierPhone: suppliers.phone,
        currencyCode: currencies.currencyCode,
        currencyName: currencies.currencyName,
        currencySymbol: currencies.currencySymbol,
      })
      .from(purchaseInvoices)
      .leftJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .leftJoin(currencies, eq(currencies.id, purchaseInvoices.currencyId))
      .where(where)
      .orderBy(desc(purchaseInvoices.createdAt))
      .limit(limit)
      .offset(skip);

    const [{ total }] = await this.db
      .select({ total: count(purchaseInvoices.id) })
      .from(purchaseInvoices)
      .where(where);

    return { getAllPurchaseInvoice: rows, totalPurchaseInvoice: Number(total ?? 0) };
  }

  async findOne(id: string, orgId?: number) {
    const where = orgId !== undefined
      ? and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.organizationId, orgId), eq(purchaseInvoices.status, "true"))
      : and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.status, "true"));

    const rows = await this.db
      .select({
        id: purchaseInvoices.id,
        organizationId: purchaseInvoices.organizationId,
        date: purchaseInvoices.date,
        invoiceMemoNo: purchaseInvoices.invoiceMemoNo,
        supplierMemoNo: purchaseInvoices.supplierMemoNo,
        totalAmount: purchaseInvoices.totalAmount,
        totalTax: purchaseInvoices.totalTax,
        paidAmount: purchaseInvoices.paidAmount,
        dueAmount: purchaseInvoices.dueAmount,
        supplierId: purchaseInvoices.supplierId,
        currencyId: purchaseInvoices.currencyId,
        note: purchaseInvoices.note,
        status: purchaseInvoices.status,
        createdAt: purchaseInvoices.createdAt,
        updatedAt: purchaseInvoices.updatedAt,
        currency: {
          id: currencies.id,
          currencyCode: currencies.currencyCode,
          currencyName: currencies.currencyName,
          currencySymbol: currencies.currencySymbol,
          decimalPlaces: currencies.decimalPlaces,
          status: currencies.status,
        },
      })
      .from(purchaseInvoices)
      .leftJoin(currencies, eq(purchaseInvoices.currencyId, currencies.id))
      .where(where)
      .limit(1);

    if (!rows.length) {
      throw new NotFoundException("Purchase invoice not found.");
    }

    const invoiceProds = await this.db
      .select({
        id: purchaseInvoiceProducts.id,
        invoiceId: purchaseInvoiceProducts.invoiceId,
        productId: purchaseInvoiceProducts.productId,
        productQuantity: purchaseInvoiceProducts.productQuantity,
        productUnitPurchasePrice: purchaseInvoiceProducts.productUnitPurchasePrice,
        productFinalAmount: purchaseInvoiceProducts.productFinalAmount,
        tax: purchaseInvoiceProducts.tax,
        taxAmount: purchaseInvoiceProducts.taxAmount,
        productName: products.name,
      })
      .from(purchaseInvoiceProducts)
      .leftJoin(products, eq(products.id, purchaseInvoiceProducts.productId))
      .where(eq(purchaseInvoiceProducts.invoiceId, id));

    return {
      ...rows[0],
      purchaseInvoiceProduct: invoiceProds,
    };
  }

  // Payment purchase invoices
  async createPayment(input: CreatePaymentPurchaseInvoiceDto, orgId: number) {
    const [invoice] = await this.db
      .select({ id: purchaseInvoices.id, dueAmount: purchaseInvoices.dueAmount, currencyId: purchaseInvoices.currencyId })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.id, input.purchaseInvoiceId), eq(purchaseInvoices.status, "true"), eq(purchaseInvoices.organizationId, orgId)))
      .limit(1);

    if (!invoice) {
      throw new NotFoundException("Purchase invoice not found.");
    }

    const amount = money(input.amount);
    if (!(amount > 0)) throw new BadRequestException("Le montant du paiement doit etre strictement positif.");
    assertPaymentWithinDue(amount, invoice.dueAmount ?? 0);
    // Facture gatee non encore approuvee : son ecriture d'achat est en attente. Payer maintenant
    // laisserait Accounts Payable debiteur -> refus explicite.
    await this.assertNotPendingApproval(invoice.id, orgId);

    // Devise = devise de la facture (repli : devise par defaut de l'org, comme a la creation).
    let currencyId = invoice.currencyId ?? null;
    if (!currencyId) {
      const setting = await readOrgAppSetting(this.db, orgId, { currencyId: appSettings.currencyId });
      currencyId = (setting?.currencyId as number | null) ?? null;
    }

    // Comptes de l'org resolus avant toute ecriture (plus de debit 5 / credit 1 en dur).
    const payableId = await this.resolveOrgSubAccount(orgId, "Accounts Payable", "Liability");
    const treasury = await this.resolvePaymentAccount(orgId, input.paymentType ?? null, input.paymentMethod ?? null);
    const particulars = `Payment for purchase invoice ${input.purchaseInvoiceId}`;

    // Paiement + ecriture legacy + MAJ facture + grand livre dans UNE transaction : si le grand livre
    // refuse (periode cloturee...), rien n'est enregistre. Idempotence : une ecriture par paiement.
    const paymentId = await this.db.transaction(async (tx) => {
      // Concurrence : le reste du n'est decremente QUE s'il couvre encore le montant (meme transaction).
      const upd: any = await tx
        .update(purchaseInvoices)
        .set({
          paidAmount: sql`paidAmount + ${amount}`,
          dueAmount: sql`dueAmount - ${amount}`,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .where(and(
          eq(purchaseInvoices.id, input.purchaseInvoiceId),
          eq(purchaseInvoices.organizationId, orgId),
          eq(purchaseInvoices.status, "true"),
          gte(purchaseInvoices.dueAmount, sql`CAST(${amount.toFixed(2)} AS DECIMAL(18,2))`),
        ));
      const affected = Array.isArray(upd) ? upd[0]?.affectedRows : upd?.affectedRows;
      if (affected === 0) {
        throw new ConflictException("Le reste du de la facture ne couvre plus ce montant (paiement concurrent ?). Rechargez la facture.");
      }

      const [res] = await tx.insert(paymentPurchaseInvoices).values({
        organizationId: orgId,
        date: new Date(input.date),
        amount,
        purchaseInvoiceId: input.purchaseInvoiceId,
        note: input.note ?? null,
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      });
      const id = Number((res as any).insertId);

      // Table plate conservee (rapports CRM), comptes de l'org.
      await tx.insert(transactions).values({
        organizationId: orgId,
        date: sql`CURRENT_TIMESTAMP`,
        debitId: payableId,
        creditId: treasury.id,
        particulars,
        amount,
        currencyId,
        type: "purchase_payment",
        relatedId: input.purchaseInvoiceId,
        status: "true",
        createdAt: sql`CURRENT_TIMESTAMP`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      });

      await this.ledger.post(
        {
          date: new Date(input.date),
          reference: `PURCH-PAY-${id}`,
          particulars,
          sourceModule: "purchase_payment",
          relatedId: input.purchaseInvoiceId,
          currencyId: currencyId ?? undefined,
          idempotencyKey: `purchase_payment:${id}`,
          lines: [
            { accountId: payableId, side: "DEBIT", amount, description: `Supplier payable ${input.purchaseInvoiceId}` },
            { accountId: treasury.id, side: "CREDIT", amount, description: particulars },
          ],
        },
        orgId,
      );
      return id;
    });

    return {
      message: "Payment recorded successfully.",
      paymentId,
      treasuryAccountId: treasury.id,
      // true = aucun moyen fourni : sortie imputee a la caisse "Cash" (comportement historique).
      treasuryDefaultedToCash: treasury.defaulted,
    };
  }

  /** 409 si l'ecriture d'achat de la facture attend encore l'approbation (ledger_pending_entries). */
  private async assertNotPendingApproval(invoiceId: string, orgId: number) {
    const [pending] = await this.db
      .select({ id: ledgerPendingEntries.id })
      .from(ledgerPendingEntries)
      .where(and(
        eq(ledgerPendingEntries.organizationId, orgId),
        eq(ledgerPendingEntries.sourceModule, "purchase"),
        eq(ledgerPendingEntries.relatedId, invoiceId),
        eq(ledgerPendingEntries.status, "pending"),
      ))
      .limit(1);
    if (pending) {
      throw new ConflictException(`Facture ${invoiceId} en attente d'approbation : paiement impossible tant qu'elle n'est pas approuvee.`);
    }
  }

  /**
   * Chemin CRM historique : POST /payment-purchase-invoice { purchaseInvoiceNo, date, paidAmount: [{ amount, paymentType }] }.
   * Delegue a createPayment : UNE ecriture (grand livre + legacy + reste du) par element de paidAmount,
   * meme facture donc meme devise et meme org. Le total est controle contre le reste du AVANT le 1er paiement.
   */
  async createPaymentsFromLegacy(body: LegacySupplierPaymentDto, orgId: number) {
    const invoiceId = String(body.purchaseInvoiceId ?? body.purchaseInvoiceNo ?? "").trim();
    if (!invoiceId) throw new BadRequestException("purchaseInvoiceNo (ou purchaseInvoiceId) est obligatoire.");
    const items = (Array.isArray(body.paidAmount) && body.paidAmount.length
      ? body.paidAmount
      : body.amount != null ? [{ amount: body.amount, paymentType: body.paymentType }] : []
    ).filter((p) => money(p?.amount) > 0);
    if (!items.length) throw new BadRequestException("Aucun montant de paiement strictement positif.");

    const [invoice] = await this.db
      .select({ id: purchaseInvoices.id, dueAmount: purchaseInvoices.dueAmount })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.id, invoiceId), eq(purchaseInvoices.status, "true"), eq(purchaseInvoices.organizationId, orgId)))
      .limit(1);
    if (!invoice) throw new NotFoundException("Purchase invoice not found.");
    const totalCents = items.reduce((s, p) => s + toCents(p.amount), 0);
    assertPaymentWithinDue(fromCents(totalCents), invoice.dueAmount ?? 0);

    const date = body.date ? new Date(body.date as any) : new Date();
    if (Number.isNaN(date.getTime())) throw new BadRequestException("Date de paiement invalide.");
    const payments = [];
    for (const p of items) {
      payments.push(await this.createPayment({
        date: date.toISOString(),
        amount: money(p.amount),
        purchaseInvoiceId: invoiceId,
        note: body.note,
        paymentType: p.paymentType ?? undefined,
        paymentMethod: body.paymentMethod,
      }, orgId));
    }
    return { message: "Payment recorded successfully.", purchaseInvoiceId: invoiceId, payments };
  }

  /** Ecritures grand livre actives (ni contre-passees ni contre-passations) d'une facture : achat + paiements. */
  private async activeInvoiceEntries(invoiceId: string, orgId: number) {
    return this.db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(
        eq(journalEntries.organizationId, orgId),
        or(
          and(eq(journalEntries.sourceModule, "purchase"), eq(journalEntries.idempotencyKey, `purchase:${invoiceId}`)),
          and(eq(journalEntries.sourceModule, "purchase_payment"), eq(journalEntries.relatedId, invoiceId), like(journalEntries.idempotencyKey, "purchase_payment:%")),
        ),
        eq(journalEntries.status, "posted"),
        isNull(journalEntries.reversedById),
        isNull(journalEntries.reversalOfId),
      ))
      .orderBy(desc(journalEntries.id));
  }

  async updateStatus(id: string, status: string, orgId: number) {
    const rows = await this.db
      .select({ id: purchaseInvoices.id })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.organizationId, orgId)))
      .limit(1);

    if (!rows.length) {
      throw new NotFoundException("Purchase invoice not found.");
    }

    // Suppression (soft delete) : contre-passation des ecritures purchase:<id> et purchase_payment:<paymentId>
    // actives AVANT de marquer la facture (si le grand livre refuse, rien n'est supprime). Jamais de DELETE.
    if (String(status) !== "true") {
      for (const entry of await this.activeInvoiceEntries(id, orgId)) {
        await this.ledger.reverse(Number(entry.id), `Suppression de la facture d'achat ${id}`, orgId);
      }
    }

    await this.db
      .update(purchaseInvoices)
      .set({ status, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.organizationId, orgId)));

    await this.db
      .update(transactions)
      .set({ status, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(and(eq(transactions.relatedId, id), eq(transactions.organizationId, orgId)));

    return { message: "Purchase invoice deleted successfully." };
  }

  async findAllPayments(query: Record<string, string>, org: number) {
    const orgFilter = eq(paymentPurchaseInvoices.organizationId, org);
    if (query["query"] === "all") {
      return this.db
        .select()
        .from(paymentPurchaseInvoices)
        .where(orgFilter)
        .orderBy(desc(paymentPurchaseInvoices.id));
    }

    if (query["query"] === "info") {
      const [row] = await this.db
        .select({
          total: sum(paymentPurchaseInvoices.amount),
          cnt: count(paymentPurchaseInvoices.id),
        })
        .from(paymentPurchaseInvoices)
        .where(orgFilter);
      return { _count: { id: Number(row.cnt ?? 0) }, _sum: { amount: row.total ?? null } };
    }

    const { skip, limit } = this.pagination(query);

    const rows = await this.db
      .select()
      .from(paymentPurchaseInvoices)
      .where(orgFilter)
      .orderBy(desc(paymentPurchaseInvoices.id))
      .limit(limit)
      .offset(skip);

    const [{ total }] = await this.db
      .select({ total: count(paymentPurchaseInvoices.id) })
      .from(paymentPurchaseInvoices)
      .where(orgFilter);

    return { getAllPayment: rows, totalPayment: Number(total ?? 0) };
  }

  private filterConditions(query: Record<string, string>, orgId: number) {
    const conditions = [eq(purchaseInvoices.organizationId, orgId), eq(purchaseInvoices.status, "true")];

    if (query["startDate"]) {
      conditions.push(gte(purchaseInvoices.date, new Date(query["startDate"])));
    }
    if (query["endDate"]) {
      conditions.push(lte(purchaseInvoices.date, new Date(query["endDate"])));
    }
    if (query["supplierId"]) {
      conditions.push(eq(purchaseInvoices.supplierId, Number(query["supplierId"])));
    }

    return conditions;
  }

  private pagination(q: Record<string, string>) {
    const page = Number(q["page"] ?? 1);
    const cnt = Number(q["count"] ?? 10);
    return { skip: (page - 1) * cnt, limit: cnt };
  }
}
