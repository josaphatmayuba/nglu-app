import {
  bigint,
  boolean,
  date,
  datetime,
  decimal,
  double,
  index,
  json,
  mediumtext,
  mysqlEnum,
  int,
  mysqlTable,
  serial,
  text,
  timestamp,
  tinyint,
  unique,
  varchar,
} from "drizzle-orm/mysql-core";

// SCRUM-109: sessions table for JTI validation
// SCRUM-121: familyId links an access-token session to its refresh-token family
// so revoking a device/session also kills its outstanding access token.
export const sessions = mysqlTable("sessions", {
  jti:       varchar("jti", { length: 36 }).primaryKey(),
  userId:    bigint("user_id", { mode: "number" }).notNull(),
  roleId:    bigint("role_id", { mode: "number" }).notNull(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  familyId:  varchar("family_id", { length: 36 }),
  ip:        varchar("ip", { length: 100 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  revoked:   tinyint("revoked").default(0).notNull(),
});

// SCRUM-121: refresh-token rotation with reuse detection.
// Each login starts a "family" (familyId). Every refresh rotates the token:
// the used row gets rotatedAt + replacedByJti, a new leaf row is created. If a
// token that was already rotated (beyond the grace window) or revoked is reused,
// the whole family is revoked and the event is audited (token theft signal).
export const refreshTokens = mysqlTable("refresh_tokens", {
  jti:           varchar("jti", { length: 36 }).primaryKey(),
  familyId:      varchar("family_id", { length: 36 }).notNull(),
  userId:        bigint("user_id", { mode: "number" }).notNull(),
  tokenHash:     varchar("token_hash", { length: 255 }).notNull(),
  userAgent:     text("user_agent"),
  ip:            varchar("ip", { length: 100 }),
  createdAt:     timestamp("created_at").defaultNow().notNull(),
  expiresAt:     timestamp("expires_at").notNull(),
  rotatedAt:     timestamp("rotated_at"),
  replacedByJti: varchar("replaced_by_jti", { length: 36 }),
  revokedAt:     timestamp("revoked_at"),
  revokedReason: varchar("revoked_reason", { length: 100 }),
});

export const organizations = mysqlTable("organizations", {
  id: serial("id").primaryKey(),
  // Identifiant PUBLIC opaque hexa (ex: org_a3f90c2b4d1e) expose dans les URLs/API.
  // La PK entiere reste interne (perf, FK). Le client ne voit jamais le numero.
  publicId: varchar("public_id", { length: 24 }).unique(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  status: varchar("status", { length: 50 }).default("active").notNull(),
  // Plan d abonnement choisi a l inscription (free|starter|business|enterprise).
  plan: varchar("plan", { length: 30 }).default("free").notNull(),
  // Secteur choisi a l inscription (agri|immo|btp|commerce|autre) et pays ISO-2 (migration 0330).
  sector: varchar("sector", { length: 30 }),
  country: varchar("country", { length: 2 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const subAccounts = mysqlTable("subAccount", {
  id: serial("id").primaryKey(),
  // P2 multi-tenant : org denormalisee depuis le compte parent (migration 0176).
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  accountId: bigint("accountId", { mode: "number" }).notNull(),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const accounts = mysqlTable("account", {
  id: serial("id").primaryKey(),
  // P2 multi-tenant : plan comptable isole par organisation (migration 0176).
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 255 }).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const transactionTypes = mysqlTable("transaction_types", {
  id: serial("id").primaryKey(),
  // P2 multi-tenant : regles de transaction isolees par organisation (migration 0176).
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  debitAccountId: bigint("debit_account_id", { mode: "number" }).notNull(),
  creditAccountId: bigint("credit_account_id", { mode: "number" }).notNull(),
  description: text("description"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// === Coeur comptable moderne ERP/SIFA (migration 0105) ===
export const accountingPeriods = mysqlTable("accounting_periods", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 64 }).notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: varchar("status", { length: 16 }).default("open").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const journalEntries = mysqlTable("journal_entries", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  date: datetime("date").notNull(),
  reference: varchar("reference", { length: 64 }),
  particulars: varchar("particulars", { length: 255 }).notNull(),
  sourceModule: varchar("source_module", { length: 64 }),
  relatedId: varchar("related_id", { length: 255 }),
  status: varchar("status", { length: 16 }).default("posted").notNull(),
  reversalOfId: bigint("reversal_of_id", { mode: "number", unsigned: true }),
  reversedById: bigint("reversed_by_id", { mode: "number", unsigned: true }),
  reason: varchar("reason", { length: 255 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  exchangeRate: decimal("exchange_rate", { precision: 18, scale: 6 }),
  periodId: bigint("period_id", { mode: "number", unsigned: true }),
  idempotencyKey: varchar("idempotency_key", { length: 128 }),
  totalDebit: decimal("total_debit", { precision: 18, scale: 2 }).default("0").notNull(),
  totalCredit: decimal("total_credit", { precision: 18, scale: 2 }).default("0").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const journalEntryLines = mysqlTable("journal_entry_lines", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  entryId: bigint("entry_id", { mode: "number", unsigned: true }).notNull(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  accountId: bigint("account_id", { mode: "number" }).notNull(),
  side: varchar("side", { length: 6 }).notNull(),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  siteId: bigint("site_id", { mode: "number" }),
  departmentId: bigint("department_id", { mode: "number" }),
  projectId: bigint("project_id", { mode: "number" }),
  activityId: bigint("activity_id", { mode: "number" }),
  description: varchar("description", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Echange de devise (modele bancaire). Une operation = 2 ou 3 ecritures liees,
// chacune equilibree dans SA devise (pas de melange) : sortie devise source,
// entree devise cible, et frais optionnels. On stocke les VRAIS montants des
// deux cotes + le taux reel (jamais une valeur estimee). Le pont comptable est
// un sous-compte "Compte de change" par devise (l'ecart de change y apparait).
export const currencyExchanges = mysqlTable("currency_exchanges", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  date: datetime("date").notNull(),
  reference: varchar("reference", { length: 64 }),
  note: varchar("note", { length: 255 }),
  fromCurrencyId: bigint("from_currency_id", { mode: "number" }).notNull(),
  fromAccountId: bigint("from_account_id", { mode: "number" }).notNull(),
  fromAmount: decimal("from_amount", { precision: 18, scale: 2 }).notNull(),
  toCurrencyId: bigint("to_currency_id", { mode: "number" }).notNull(),
  toAccountId: bigint("to_account_id", { mode: "number" }).notNull(),
  toAmount: decimal("to_amount", { precision: 18, scale: 2 }).notNull(),
  rate: decimal("rate", { precision: 18, scale: 6 }).notNull(),
  feeAmount: decimal("fee_amount", { precision: 18, scale: 2 }).default("0").notNull(),
  feeCurrencyId: bigint("fee_currency_id", { mode: "number" }),
  feeAccountId: bigint("fee_account_id", { mode: "number" }),
  fromEntryId: bigint("from_entry_id", { mode: "number", unsigned: true }),
  toEntryId: bigint("to_entry_id", { mode: "number", unsigned: true }),
  feeEntryId: bigint("fee_entry_id", { mode: "number", unsigned: true }),
  idempotencyKey: varchar("idempotency_key", { length: 128 }),
  status: varchar("status", { length: 16 }).default("posted").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const transactionTypeRules = mysqlTable("transaction_type_rules", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  type: varchar("type", { length: 64 }).notNull(),
  role: varchar("role", { length: 64 }).notNull(),
  accountId: bigint("account_id", { mode: "number" }).notNull(),
  side: varchar("side", { length: 6 }).notNull(),
  formula: varchar("formula", { length: 255 }),
  sortOrder: int("sort_order").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// === Module Documents ERP/SIFA (migration 0114) ===
export const documents = mysqlTable("documents", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  type: varchar("type", { length: 64 }),
  name: varchar("name", { length: 255 }).notNull(),
  fileUrl: varchar("file_url", { length: 512 }),
  mimeType: varchar("mime_type", { length: 128 }),
  contentHash: varchar("content_hash", { length: 128 }),
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  uploadedBy: bigint("uploaded_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const documentLinks = mysqlTable("document_links", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  documentId: bigint("document_id", { mode: "number", unsigned: true }).notNull(),
  entityType: varchar("entity_type", { length: 64 }).notNull(),
  entityId: varchar("entity_id", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// === Module Projects ERP/SIFA (migration 0115) — axe analytique + bailleur ===
export const projects = mysqlTable("projects", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  code: varchar("code", { length: 64 }),
  name: varchar("name", { length: 255 }).notNull(),
  donor: varchar("donor", { length: 255 }),
  description: text("description"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  budgetAmount: decimal("budget_amount", { precision: 18, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  // Registre partage : source autoritaire du projet (principe SIFA). La future app de
  // gestion de projet posera source_system='project_mgmt' + external_ref = son id.
  sourceSystem: varchar("source_system", { length: 40 }).default("comptabilite").notNull(),
  externalRef: varchar("external_ref", { length: 120 }),
  status: varchar("status", { length: 32 }).default("active").notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// === Base de donnees de vaccins ANIMAUX FarmOS (migrations 0116/0117) ===
export const farmosVaccines = mysqlTable("farmos_vaccines", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  commercialNames: varchar("commercial_names", { length: 512 }),
  manufacturer: varchar("manufacturer", { length: 255 }),
  species: varchar("species", { length: 255 }),
  targetDiseases: varchar("target_diseases", { length: 512 }),
  vaccineType: varchar("vaccine_type", { length: 128 }),
  dose: varchar("dose", { length: 255 }),
  route: varchar("route", { length: 128 }),
  primoAge: varchar("primo_age", { length: 128 }),
  boosterSchedule: varchar("booster_schedule", { length: 512 }),
  protectionDuration: varchar("protection_duration", { length: 128 }),
  treatmentDuration: varchar("treatment_duration", { length: 255 }),
  withdrawalMeat: varchar("withdrawal_meat", { length: 128 }),
  withdrawalMilk: varchar("withdrawal_milk", { length: 128 }),
  withdrawalEggs: varchar("withdrawal_eggs", { length: 128 }),
  sideEffects: text("side_effects"),
  contraindications: text("contraindications"),
  precautions: text("precautions"),
  storage: varchar("storage", { length: 255 }),
  packaging: varchar("packaging", { length: 255 }),
  sourceUrl: varchar("source_url", { length: 512 }),
  registrationNo: varchar("registration_no", { length: 128 }),
  notes: text("notes"),
  isSeed: tinyint("is_seed").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// === Referentiel mondial de vaccins animaux (migrations 0119/0120) ===
export const vxSpecies = mysqlTable("vx_species", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  scientificName: varchar("scientific_name", { length: 150 }),
  commonNameEn: varchar("common_name_en", { length: 100 }),
  commonNameFr: varchar("common_name_fr", { length: 100 }),
  animalCategory: varchar("animal_category", { length: 30 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxPathogens = mysqlTable("vx_pathogens", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  name: varchar("name", { length: 150 }).notNull(),
  pathogenType: varchar("pathogen_type", { length: 20 }),
  diseaseNameEn: varchar("disease_name_en", { length: 150 }),
  diseaseNameFr: varchar("disease_name_fr", { length: 150 }),
  isZoonotic: tinyint("is_zoonotic").default(0).notNull(),
  omsaCode: varchar("omsa_code", { length: 40 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxRegions = mysqlTable("vx_regions", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  isoCode: varchar("iso_code", { length: 2 }),
  name: varchar("name", { length: 100 }).notNull(),
  regulatoryBody: varchar("regulatory_body", { length: 120 }),
  parentRegionId: bigint("parent_region_id", { mode: "number", unsigned: true }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxManufacturers = mysqlTable("vx_manufacturers", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  name: varchar("name", { length: 150 }).notNull(),
  hqRegionId: bigint("hq_region_id", { mode: "number", unsigned: true }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxAntigens = mysqlTable("vx_antigens", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  pathogenId: bigint("pathogen_id", { mode: "number", unsigned: true }).notNull(),
  strainName: varchar("strain_name", { length: 100 }),
  antigenForm: varchar("antigen_form", { length: 30 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxVaccines = mysqlTable("vx_vaccines", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  productName: varchar("product_name", { length: 200 }).notNull(),
  manufacturerId: bigint("manufacturer_id", { mode: "number", unsigned: true }),
  vaccineNature: varchar("vaccine_nature", { length: 30 }),
  physicalForm: varchar("physical_form", { length: 60 }),
  storageMinC: decimal("storage_min_c", { precision: 4, scale: 1 }),
  storageMaxC: decimal("storage_max_c", { precision: 4, scale: 1 }),
  sourceSystem: varchar("source_system", { length: 40 }),
  sourceUrl: varchar("source_url", { length: 400 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const vxVaccineAntigens = mysqlTable("vx_vaccine_antigens", {
  vaccineId: bigint("vaccine_id", { mode: "number", unsigned: true }).notNull(),
  antigenId: bigint("antigen_id", { mode: "number", unsigned: true }).notNull(),
  titerOrPotency: varchar("titer_or_potency", { length: 60 }),
});

export const vxVaccineSpecies = mysqlTable("vx_vaccine_species", {
  vaccineId: bigint("vaccine_id", { mode: "number", unsigned: true }).notNull(),
  speciesId: bigint("species_id", { mode: "number", unsigned: true }).notNull(),
});

export const vxRegistrations = mysqlTable("vx_registrations", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  vaccineId: bigint("vaccine_id", { mode: "number", unsigned: true }).notNull(),
  regionId: bigint("region_id", { mode: "number", unsigned: true }).notNull(),
  registrationNumber: varchar("registration_number", { length: 80 }),
  status: varchar("status", { length: 20 }).default("authorized").notNull(),
  authorizationDate: date("authorization_date"),
  expiryDate: date("expiry_date"),
  sourceSystem: varchar("source_system", { length: 40 }),
  sourceDocumentUrl: varchar("source_document_url", { length: 400 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxWithdrawalPeriods = mysqlTable("vx_withdrawal_periods", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  registrationId: bigint("registration_id", { mode: "number", unsigned: true }).notNull(),
  produceType: varchar("produce_type", { length: 20 }).notNull(),
  withdrawalDays: int("withdrawal_days"),
});

export const vxProtocols = mysqlTable("vx_protocols", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  vaccineId: bigint("vaccine_id", { mode: "number", unsigned: true }).notNull(),
  speciesId: bigint("species_id", { mode: "number", unsigned: true }).notNull(),
  sourceGuideline: varchar("source_guideline", { length: 40 }),
  protocolCategory: varchar("protocol_category", { length: 20 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vxProtocolSteps = mysqlTable("vx_protocol_steps", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  protocolId: bigint("protocol_id", { mode: "number", unsigned: true }).notNull(),
  stepOrder: int("step_order").default(1).notNull(),
  ageMinDays: int("age_min_days"),
  ageMaxDays: int("age_max_days"),
  intervalFromPrevDays: int("interval_from_prev_days"),
  doseAmount: decimal("dose_amount", { precision: 6, scale: 3 }),
  doseUnit: varchar("dose_unit", { length: 20 }),
  route: varchar("route", { length: 40 }),
});

export const vxConditions = mysqlTable("vx_conditions", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  conditionType: varchar("condition_type", { length: 30 }).notNull(),
  operator: varchar("operator", { length: 10 }).notNull(),
  expectedValue: varchar("expected_value", { length: 200 }),
});

export const vxProtocolStepConditions = mysqlTable("vx_protocol_step_conditions", {
  protocolStepId: bigint("protocol_step_id", { mode: "number", unsigned: true }).notNull(),
  conditionId: bigint("condition_id", { mode: "number", unsigned: true }).notNull(),
  isMandatory: tinyint("is_mandatory").default(1).notNull(),
  logicGroup: int("logic_group"),
});

export const vxSynonymMap = mysqlTable("vx_synonym_map", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  entityType: varchar("entity_type", { length: 20 }).notNull(),
  rawValue: varchar("raw_value", { length: 200 }).notNull(),
  sourceSystem: varchar("source_system", { length: 40 }),
  canonicalId: bigint("canonical_id", { mode: "number", unsigned: true }).notNull(),
  confidence: decimal("confidence", { precision: 3, scale: 2 }).default("1.00").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// === ETL : fouillage periodique des sources mondiales (migration 0125) ===
export const vxSyncRuns = mysqlTable("vx_sync_runs", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  sourceSystem: varchar("source_system", { length: 40 }).notNull(),
  status: varchar("status", { length: 20 }).default("running").notNull(),
  triggerMode: varchar("trigger_mode", { length: 20 }).default("manual").notNull(),
  rowsFetched: int("rows_fetched").default(0),
  rowsStaged: int("rows_staged").default(0),
  rowsUpserted: int("rows_upserted").default(0),
  rowsUnmapped: int("rows_unmapped").default(0),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
});

export const vxStagingProducts = mysqlTable("vx_staging_products", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  syncRunId: bigint("sync_run_id", { mode: "number", unsigned: true }).notNull(),
  sourceSystem: varchar("source_system", { length: 40 }).notNull(),
  sourceRef: varchar("source_ref", { length: 120 }),
  rawProductName: varchar("raw_product_name", { length: 300 }),
  rawManufacturer: varchar("raw_manufacturer", { length: 200 }),
  rawSpecies: varchar("raw_species", { length: 300 }),
  rawStatus: varchar("raw_status", { length: 60 }),
  rawPayload: json("raw_payload"),
  rowHash: varchar("row_hash", { length: 64 }).notNull(),
  processed: tinyint("processed").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// === Module Procurement + Stock ERP/SIFA (migration 0113) ===
export const warehouses = mysqlTable("warehouses", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  code: varchar("code", { length: 32 }),
  siteId: bigint("site_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const stockMovements = mysqlTable("stock_movements", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  warehouseId: bigint("warehouse_id", { mode: "number", unsigned: true }).notNull(),
  productId: bigint("product_id", { mode: "number" }).notNull(),
  movementType: varchar("movement_type", { length: 16 }).notNull(),
  quantity: decimal("quantity", { precision: 18, scale: 3 }).notNull(),
  unitCost: decimal("unit_cost", { precision: 18, scale: 2 }),
  reference: varchar("reference", { length: 64 }),
  sourceModule: varchar("source_module", { length: 64 }),
  relatedId: varchar("related_id", { length: 64 }),
  note: varchar("note", { length: 255 }),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const purchaseOrders = mysqlTable("purchase_orders", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  reference: varchar("reference", { length: 64 }),
  supplierId: bigint("supplier_id", { mode: "number" }),
  warehouseId: bigint("warehouse_id", { mode: "number", unsigned: true }),
  status: varchar("status", { length: 16 }).default("draft").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  totalAmount: decimal("total_amount", { precision: 18, scale: 2 }).default("0").notNull(),
  expectedDate: date("expected_date"),
  note: varchar("note", { length: 255 }),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const purchaseOrderLines = mysqlTable("purchase_order_lines", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  purchaseOrderId: bigint("purchase_order_id", { mode: "number", unsigned: true }).notNull(),
  productId: bigint("product_id", { mode: "number" }).notNull(),
  quantity: decimal("quantity", { precision: 18, scale: 3 }).notNull(),
  unitPrice: decimal("unit_price", { precision: 18, scale: 2 }).default("0").notNull(),
  receivedQuantity: decimal("received_quantity", { precision: 18, scale: 3 }).default("0").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const goodsReceipts = mysqlTable("goods_receipts", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  purchaseOrderId: bigint("purchase_order_id", { mode: "number", unsigned: true }).notNull(),
  warehouseId: bigint("warehouse_id", { mode: "number", unsigned: true }).notNull(),
  reference: varchar("reference", { length: 64 }),
  receivedBy: bigint("received_by", { mode: "number" }),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const goodsReceiptLines = mysqlTable("goods_receipt_lines", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  goodsReceiptId: bigint("goods_receipt_id", { mode: "number", unsigned: true }).notNull(),
  purchaseOrderLineId: bigint("purchase_order_line_id", { mode: "number", unsigned: true }),
  productId: bigint("product_id", { mode: "number" }).notNull(),
  quantity: decimal("quantity", { precision: 18, scale: 3 }).notNull(),
  unitCost: decimal("unit_cost", { precision: 18, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Ecritures comptables en attente d'approbation (migration 0112).
export const ledgerPendingEntries = mysqlTable("ledger_pending_entries", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  sourceModule: varchar("source_module", { length: 64 }).notNull(),
  relatedId: varchar("related_id", { length: 64 }).notNull(),
  payload: json("payload").notNull(),
  status: varchar("status", { length: 16 }).default("pending").notNull(),
  journalEntryId: bigint("journal_entry_id", { mode: "number", unsigned: true }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// Gate d'approbation centralisé (migration 0111) : modules exigeant une approbation workflow.
export const ledgerApprovalRequirements = mysqlTable("ledger_approval_requirements", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  sourceModule: varchar("source_module", { length: 64 }).notNull(),
  workflowKey: varchar("workflow_key", { length: 64 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// === Module Workflow ERP/SIFA (migration 0108) ===
export const workflows = mysqlTable("workflows", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  key: varchar("key", { length: 64 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  steps: json("steps").notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const workflowInstances = mysqlTable("workflow_instances", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  workflowId: bigint("workflow_id", { mode: "number", unsigned: true }).notNull(),
  entityType: varchar("entity_type", { length: 64 }).notNull(),
  entityId: varchar("entity_id", { length: 64 }).notNull(),
  currentStep: int("current_step").default(0).notNull(),
  status: varchar("status", { length: 16 }).default("pending").notNull(),
  submittedBy: bigint("submitted_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const workflowApprovals = mysqlTable("workflow_approvals", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  instanceId: bigint("instance_id", { mode: "number", unsigned: true }).notNull(),
  step: int("step").notNull(),
  approverId: bigint("approver_id", { mode: "number" }),
  decision: varchar("decision", { length: 16 }).notNull(),
  comment: varchar("comment", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// === Module Budget ERP/SIFA (migration 0109) ===
export const budgets = mysqlTable("budgets", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  periodId: bigint("period_id", { mode: "number", unsigned: true }),
  projectId: bigint("project_id", { mode: "number" }),
  currencyId: bigint("currency_id", { mode: "number" }),
  status: varchar("status", { length: 16 }).default("open").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const budgetLines = mysqlTable("budget_lines", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  budgetId: bigint("budget_id", { mode: "number", unsigned: true }).notNull(),
  accountId: bigint("account_id", { mode: "number" }).notNull(),
  siteId: bigint("site_id", { mode: "number" }),
  departmentId: bigint("department_id", { mode: "number" }),
  projectId: bigint("project_id", { mode: "number" }),
  activityId: bigint("activity_id", { mode: "number" }),
  plannedAmount: decimal("planned_amount", { precision: 18, scale: 2 }).default("0").notNull(),
  label: varchar("label", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const budgetConsumptions = mysqlTable("budget_consumptions", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  budgetLineId: bigint("budget_line_id", { mode: "number", unsigned: true }).notNull(),
  journalEntryId: bigint("journal_entry_id", { mode: "number", unsigned: true }),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  note: varchar("note", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const customers = mysqlTable("customer", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  profileImage: varchar("profileImage", { length: 255 }),
  firstName: varchar("firstName", { length: 255 }),
  lastName: varchar("lastName", { length: 255 }),
  username: varchar("username", { length: 255 }),
  email: varchar("email", { length: 255 }),
  googleId: varchar("googleId", { length: 255 }),
  phone: varchar("phone", { length: 255 }),
  address: varchar("address", { length: 255 }),
  password: varchar("password", { length: 255 }).notNull(),
  roleId: bigint("roleId", { mode: "number" }).default(3).notNull(),
  isLogin: varchar("isLogin", { length: 255 }).default("false").notNull(),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const tenantDetails = mysqlTable("tenant_details", {
  id: serial("id").primaryKey(),
  customerId: bigint("customer_id", { mode: "number" }).notNull().unique(),
  birthDate: date("birth_date", { mode: "string" }),
  sex: varchar("sex", { length: 10 }),
  nationality: varchar("nationality", { length: 255 }),
  maritalStatus: varchar("marital_status", { length: 255 }),
  originProvince: varchar("origin_province", { length: 255 }),
  // Pièce d'identité (type + numéro + copie scannée sur MinIO) — utilisée par le contrat de bail.
  idDocumentType: varchar("id_document_type", { length: 100 }),
  idNumber: varchar("id_number", { length: 100 }),
  idDocumentBucket: varchar("id_document_bucket", { length: 255 }),
  idDocumentKey: varchar("id_document_key", { length: 500 }),
  idDocumentMime: varchar("id_document_mime", { length: 100 }),
  idDocumentName: varchar("id_document_name", { length: 255 }),
  phone2: varchar("phone2", { length: 255 }),
  contactedPerson: varchar("contacted_person", { length: 255 }),
  contactedPersonPhoneNumber: varchar("contacted_person_phone_number", { length: 255 }),
  professionalStatus: varchar("prossional_status", { length: 255 }),
  mainActivity: varchar("main_activity", { length: 255 }),
  entityName: varchar("entity_name", { length: 255 }),
  entityAddress: varchar("entity_address", { length: 255 }),
  hiringDate: date("hiring_date", { mode: "string" }),
  contractType: varchar("contract_type", { length: 255 }),
  monthlyPay: decimal("monthly_pay", { precision: 15, scale: 2 }),
  salaryCurrencyId: bigint("salary_currency_id", { mode: "number" }),
  otherMonthlyIncome: decimal("other_monthly_income", { precision: 15, scale: 2 }),
  oldAddress: varchar("old_address", { length: 255 }),
  oldLessor: varchar("old_lessor", { length: 255 }),
  movingReason: varchar("moving_reason", { length: 255 }),
  occupantNumber: int("occupant_number"),
  partenairName: varchar("partenair_name", { length: 255 }),
  partenairNumber: varchar("partenair_number", { length: 255 }),
  childNumber: int("child_number").default(0).notNull(),
  childAges: text("child_ages"),
  // Locataire entreprise (migration 0318). Defaut 'individual' : les anciens dossiers restent des personnes.
  tenantType: varchar("tenant_type", { length: 20 }).default("individual").notNull(),
  companyName: varchar("company_name", { length: 255 }),
  legalForm: varchar("legal_form", { length: 100 }),
  rccm: varchar("rccm", { length: 100 }),
  companyNationalId: varchar("company_national_id", { length: 100 }),
  taxId: varchar("tax_id", { length: 100 }),
  companyAddress: varchar("company_address", { length: 500 }),
  representativeName: varchar("representative_name", { length: 255 }),
  representativeTitle: varchar("representative_title", { length: 255 }),
  representativePhone: varchar("representative_phone", { length: 50 }),
  representativeEmail: varchar("representative_email", { length: 255 }),
  representativeIdNumber: varchar("representative_id_number", { length: 100 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const tenantOnboardings = mysqlTable("tenant_onboardings", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  phone: varchar("phone", { length: 255 }).notNull(),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  token: varchar("token", { length: 128 }),
  status: varchar("status", { length: 50 }).default("sent").notNull(),
  data: text("data"),
  expiresAt: timestamp("expires_at").notNull(),
  submittedAt: timestamp("submitted_at"),
  validatedAt: timestamp("validated_at"),
  customerId: bigint("customer_id", { mode: "number" }),
  smsSentAt: timestamp("sms_sent_at"),
  emailSentAt: timestamp("email_sent_at"),
  smsSid: varchar("sms_sid", { length: 64 }),
  smsStatus: varchar("sms_status", { length: 32 }),
  smsDeliveredAt: timestamp("sms_delivered_at"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// ---------------------------------------------------------------------------
// Domus — enquête de prélocation (Québec)
// Module volontairement séparé de tenantOnboardings (flux RDC actuel) : cycle de
// vie, consentements et rétention légale propres.
// ---------------------------------------------------------------------------

// Réglages Domus par organisation : une seule ligne par org (unique).
// countryCode pilote le jeu de règles légales, prescreeningEnabled active le module.
export const domusOrgSettings = mysqlTable("domus_org_settings", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).notNull().unique(),
  countryCode: varchar("country_code", { length: 2 }).default("CD").notNull(),
  prescreeningEnabled: boolean("prescreening_enabled").default(false).notNull(),
  prescreeningRuleset: varchar("prescreening_ruleset", { length: 20 }).default("qc"),
  retentionMonthsRejected: int("retention_months_rejected").default(6).notNull(),
  defaultConsentTextVersion: varchar("default_consent_text_version", { length: 20 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Dossier candidat. tokenHash = hash du lien public envoyé par SMS/email.
// decision + decisionReasonCode tracent l'issue et sa justification (exigence
// CDPDJ pour un refus). retentionUntil/purgedAt pilotent la purge des refus.
export const tenantPrescreenings = mysqlTable("tenant_prescreenings", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  unitId: bigint("unit_id", { mode: "number" }),
  reference: varchar("reference", { length: 50 }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  token: varchar("token", { length: 128 }),
  status: varchar("status", { length: 50 }).default("sent").notNull(),
  phone: varchar("phone", { length: 255 }),
  email: varchar("email", { length: 255 }),
  firstName: varchar("first_name", { length: 255 }),
  lastName: varchar("last_name", { length: 255 }),
  isAdult: boolean("is_adult").default(false).notNull(),
  currentAddress: varchar("current_address", { length: 255 }),
  currentCity: varchar("current_city", { length: 255 }),
  currentPostalCode: varchar("current_postal_code", { length: 10 }),
  desiredMoveInDate: date("desired_move_in_date", { mode: "string" }),
  occupantCount: int("occupant_count"),
  hasPets: boolean("has_pets"),
  petsDescription: varchar("pets_description", { length: 255 }),
  smoker: boolean("smoker"),
  employmentStatus: varchar("employment_status", { length: 50 }),
  employerName: varchar("employer_name", { length: 255 }),
  employerContact: varchar("employer_contact", { length: 255 }),
  jobTitle: varchar("job_title", { length: 255 }),
  employmentStartDate: date("employment_start_date", { mode: "string" }),
  monthlyIncome: decimal("monthly_income", { precision: 15, scale: 2 }),
  otherMonthlyIncome: decimal("other_monthly_income", { precision: 15, scale: 2 }),
  incomeCurrencyId: bigint("income_currency_id", { mode: "number" }),
  incomeProofType: varchar("income_proof_type", { length: 50 }),
  rentToIncomeRatio: decimal("rent_to_income_ratio", { precision: 5, scale: 2 }),
  decision: varchar("decision", { length: 20 }),
  decisionReasonCode: varchar("decision_reason_code", { length: 50 }),
  decisionNote: text("decision_note"),
  decidedByUserId: bigint("decided_by_user_id", { mode: "number" }),
  decidedAt: timestamp("decided_at"),
  retentionUntil: date("retention_until", { mode: "string" }),
  purgedAt: timestamp("purged_at"),
  onboardingId: bigint("onboarding_id", { mode: "number" }),
  createdByUserId: bigint("created_by_user_id", { mode: "number" }),
  expiresAt: timestamp("expires_at").notNull(),
  submittedAt: timestamp("submitted_at"),
  smsSentAt: timestamp("sms_sent_at"),
  emailSentAt: timestamp("email_sent_at"),
  smsSid: varchar("sms_sid", { length: 64 }),
  smsStatus: varchar("sms_status", { length: 32 }),
  smsDeliveredAt: timestamp("sms_delivered_at"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Preuve de consentement. consentTextSnapshot fige le texte exact affiché au
// moment du clic : sans ce snapshot la preuve ne vaut rien si le texte évolue.
export const tenantPrescreeningConsents = mysqlTable("tenant_prescreening_consents", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  prescreeningId: bigint("prescreening_id", { mode: "number" }).notNull(),
  consentType: varchar("consent_type", { length: 50 }).notNull(),
  granted: boolean("granted").notNull(),
  consentTextVersion: varchar("consent_text_version", { length: 20 }).notNull(),
  consentTextSnapshot: text("consent_text_snapshot").notNull(),
  grantedAt: timestamp("granted_at").notNull(),
  revokedAt: timestamp("revoked_at"),
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: varchar("user_agent", { length: 255 }),
  locale: varchar("locale", { length: 10 }).default("fr-CA"),
  createdAt: timestamp("created_at"),
});

// Références de propriétaires antérieurs + suivi de la prise de contact.
// Suppression logique via status (règle soft delete du projet).
export const tenantPrescreeningReferences = mysqlTable("tenant_prescreening_references", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  prescreeningId: bigint("prescreening_id", { mode: "number" }).notNull(),
  landlordName: varchar("landlord_name", { length: 255 }),
  landlordPhone: varchar("landlord_phone", { length: 255 }),
  landlordEmail: varchar("landlord_email", { length: 255 }),
  propertyAddress: varchar("property_address", { length: 255 }),
  tenancyStartDate: date("tenancy_start_date", { mode: "string" }),
  tenancyEndDate: date("tenancy_end_date", { mode: "string" }),
  monthlyRent: decimal("monthly_rent", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  contactStatus: varchar("contact_status", { length: 30 }).default("not_contacted").notNull(),
  contactedAt: timestamp("contacted_at"),
  contactedByUserId: bigint("contacted_by_user_id", { mode: "number" }),
  feedbackOutcome: varchar("feedback_outcome", { length: 30 }),
  feedbackNote: text("feedback_note"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Catalogue des textes de consentement. organizationId NULL = texte par défaut
// global réutilisable par toute organisation ; renseigné = surcharge par org.
export const prescreeningConsentTexts = mysqlTable(
  "prescreening_consent_texts",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }),
    version: varchar("version", { length: 20 }).notNull(),
    locale: varchar("locale", { length: 10 }).default("fr-CA").notNull(),
    consentType: varchar("consent_type", { length: 50 }).notNull(),
    body: text("body").notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
  },
  (table) => ({
    versionUnique: unique("uq_prescreening_consent_texts_version").on(
      table.version,
      table.locale,
      table.consentType,
    ),
  }),
);

export const paymentMethods = mysqlTable("paymentMethod", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  subAccountId: bigint("subAccountId", { mode: "number" }).notNull(),
  methodName: varchar("methodName", { length: 255 }).notNull(),
  logo: varchar("logo", { length: 255 }),
  ownerAccount: varchar("ownerAccount", { length: 255 }),
  instruction: text("instruction"),
  isActive: varchar("isActive", { length: 255 }).default("true").notNull(),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const suppliers = mysqlTable("supplier", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 255 }).notNull(),
  address: varchar("address", { length: 255 }),
  email: varchar("email", { length: 255 }),
  partyType: varchar("party_type", { length: 20 }).default("company").notNull(),
  supplierType: varchar("supplier_type", { length: 50 }).default("general").notNull(),
  contactPerson: varchar("contact_person", { length: 255 }),
  // Metier de l artisan (plomberie, electricite...). Libre : la liste
  // proposee a l ecran guide la saisie sans interdire un metier hors liste.
  trade: varchar("trade", { length: 255 }),
  rccm: varchar("rccm", { length: 100 }),
  nationalId: varchar("national_id", { length: 100 }),
  taxId: varchar("tax_id", { length: 100 }),
  paymentTerms: varchar("payment_terms", { length: 100 }),
  notes: text("notes"),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Classement des tiers sur deux axes independants, tous deux multi-valeurs :
// axis="domain" (construction, real_estate...) decide dans quelles apps le tiers
// apparait ; axis="nature" (goods, subcontractor, service) decrit ce qu il fait.
// supplier.supplierType reste le domaine principal ; cette table porte le reste,
// ce qui permet a UN sous-traitant d etre vu dans BatiPro et Domus a la fois.
export const supplierTags = mysqlTable("supplier_tags", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  supplierId: bigint("supplier_id", { mode: "number" }).notNull(),
  axis: varchar("axis", { length: 20 }).notNull(),
  code: varchar("code", { length: 40 }).notNull(),
  createdAt: timestamp("created_at"),
});

export const currencies = mysqlTable("currency", {
  id: serial("id").primaryKey(),
  currencyCode: varchar("currencyCode", { length: 3 }),
  currencyName: varchar("currencyName", { length: 255 }).notNull(),
  currencySymbol: varchar("currencySymbol", { length: 255 }).notNull(),
  decimalPlaces: int("decimalPlaces").default(2),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const discounts = mysqlTable("discount", {
  id: serial("id").primaryKey(),
  value: varchar("value", { length: 255 }).notNull(),
  type: mysqlEnum("type", ["percentage", "flat", "flashSale"]).notNull(),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  startDate: date("startDate").notNull(),
  endDate: date("endDate").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const transactions = mysqlTable("transaction", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  date: datetime("date").notNull(),
  debitId: bigint("debitId", { mode: "number" }).notNull(),
  creditId: bigint("creditId", { mode: "number" }).notNull(),
  particulars: varchar("particulars", { length: 255 }).notNull(),
  amount: decimal("amount", { precision: 18, scale: 2, mode: "number" }).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  type: varchar("type", { length: 255 }),
  relatedId: varchar("relatedId", { length: 255 }),
  status: varchar("status", { length: 255 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Justificatifs (recus/factures scannes) lies a une ecriture de la table plate.
// Plusieurs pieces par transaction. Soft-delete via status (true/false).
export const transactionAttachments = mysqlTable("transaction_attachments", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  transactionId: bigint("transaction_id", { mode: "number" }).notNull(),
  url: varchar("url", { length: 255 }).notNull(),
  filename: varchar("filename", { length: 255 }),
  mimetype: varchar("mimetype", { length: 100 }),
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  status: varchar("status", { length: 16 }).default("true").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const realEstateOwners = mysqlTable("real_estate_owners", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  displayName: varchar("display_name", { length: 255 }).notNull(),
  ownerType: varchar("owner_type", { length: 20 }).default("individual").notNull(),
  firstName: varchar("first_name", { length: 255 }),
  lastName: varchar("last_name", { length: 255 }),
  companyName: varchar("company_name", { length: 255 }),
  representativeName: varchar("representative_name", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  phone2: varchar("phone2", { length: 50 }),
  email: varchar("email", { length: 255 }),
  address: varchar("address", { length: 500 }),
  city: varchar("city", { length: 255 }),
  country: varchar("country", { length: 255 }),
  idDocumentType: varchar("id_document_type", { length: 100 }),
  idNumber: varchar("id_number", { length: 100 }),
  taxId: varchar("tax_id", { length: 100 }),
  signature: text("signature"),
  notes: text("notes"),
  // Opt-out du SMS "depense enregistree sur votre bien" (1 = recoit, defaut).
  notifyExpenseSms: tinyint("notify_expense_sms").default(1).notNull(),
  // Remise au proprietaire (migration 0341) : 1 = biens du gestionnaire lui-meme (pas de remise).
  isSelfOwned: tinyint("is_self_owned").default(0).notNull(),
  // Debut du calcul du reste a remettre (NULL = date d activation) + solde d ouverture optionnel.
  mandateStartDate: date("mandate_start_date", { mode: "string" }),
  openingBalance: decimal("opening_balance", { precision: 15, scale: 2 }).default("0"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateProperties =mysqlTable("real_estate_properties", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  code: varchar("code", { length: 255 }),
  propertyType: varchar("property_type", { length: 255 }).default("building").notNull(),
  status: varchar("status", { length: 255 }).default("available").notNull(),
  address: varchar("address", { length: 255 }),
  city: varchar("city", { length: 255 }),
  country: varchar("country", { length: 255 }),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  floors: int("floors").default(1).notNull(),
  parkingSpaces: int("parking_spaces").default(0).notNull(),
  marketValue: decimal("market_value", { precision: 15, scale: 2 }).default("0").notNull(),
  defaultRent: decimal("default_rent", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  ownerId: bigint("owner_id", { mode: "number" }),
  description: text("description"),
  availableForBooking: tinyint("available_for_booking").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstatePropertyPhotos = mysqlTable("real_estate_property_photos", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  unitId: bigint("unit_id", { mode: "number" }),
  bucket: varchar("bucket", { length: 255 }).notNull(),
  objectKey: varchar("object_key", { length: 512 }).notNull(),
  originalName: varchar("original_name", { length: 255 }),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).default(0).notNull(),
  isPrimary: tinyint("is_primary").default(0).notNull(),
  sortOrder: int("sort_order").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const realEstateMaintenancePhotos = mysqlTable("real_estate_maintenance_photos", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  ticketId: bigint("ticket_id", { mode: "number" }).notNull(),
  photoType: varchar("photo_type", { length: 20 }).default("before").notNull(),
  bucket: varchar("bucket", { length: 255 }).notNull(),
  objectKey: varchar("object_key", { length: 512 }).notNull(),
  originalName: varchar("original_name", { length: 255 }),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).default(0).notNull(),
  isPrimary: tinyint("is_primary").default(0).notNull(),
  sortOrder: int("sort_order").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// Domus etats des lieux (migration 0310). type = entry|exit, status = draft|signed.
export const realEstateInspections = mysqlTable("real_estate_inspections", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  unitId: bigint("unit_id", { mode: "number" }),
  type: varchar("type", { length: 10 }).notNull(),
  status: varchar("status", { length: 20 }).default("draft").notNull(),
  inspectionDate: date("inspection_date"),
  generalNotes: text("general_notes"),
  meters: json("meters"),
  keysHanded: json("keys_handed"),
  entryInspectionId: bigint("entry_inspection_id", { mode: "number" }),
  landlordSignatureData: mediumtext("landlord_signature_data"),
  landlordSignerName: varchar("landlord_signer_name", { length: 255 }),
  landlordSignedAt: datetime("landlord_signed_at"),
  tenantSignatureData: mediumtext("tenant_signature_data"),
  tenantSignerName: varchar("tenant_signer_name", { length: 255 }),
  tenantSignedAt: datetime("tenant_signed_at"),
  tenantSignerIp: varchar("tenant_signer_ip", { length: 64 }),
  tenantSignerUa: varchar("tenant_signer_ua", { length: 512 }),
  createdBy: bigint("created_by", { mode: "number" }),
  isDeleted: tinyint("is_deleted").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// condition = new|good|fair|poor|damaged|na (mot reserve MySQL, Drizzle le quote).
export const realEstateInspectionItems = mysqlTable("real_estate_inspection_items", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  inspectionId: bigint("inspection_id", { mode: "number" }).notNull(),
  room: varchar("room", { length: 100 }).notNull(),
  element: varchar("element", { length: 150 }).notNull(),
  condition: varchar("condition", { length: 20 }).default("good").notNull(),
  remarks: text("remarks"),
  entryItemId: bigint("entry_item_id", { mode: "number" }),
  sortOrder: int("sort_order").default(0).notNull(),
  isDeleted: tinyint("is_deleted").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const realEstateInspectionPhotos = mysqlTable("real_estate_inspection_photos", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  inspectionId: bigint("inspection_id", { mode: "number" }).notNull(),
  itemId: bigint("item_id", { mode: "number" }),
  bucket: varchar("bucket", { length: 255 }).notNull(),
  objectKey: varchar("object_key", { length: 512 }).notNull(),
  originalName: varchar("original_name", { length: 255 }),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const realEstateUnits = mysqlTable("real_estate_units", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  unitType: varchar("unit_type", { length: 255 }).default("apartment").notNull(),
  status: varchar("status", { length: 255 }).default("vacant").notNull(),
  floor: varchar("floor", { length: 255 }),
  bedrooms: int("bedrooms").default(0).notNull(),
  bathrooms: int("bathrooms").default(0).notNull(),
  area: decimal("area", { precision: 12, scale: 2 }).default("0").notNull(),
  monthlyRent: decimal("monthly_rent", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  securityDeposit: decimal("security_deposit", { precision: 15, scale: 2 }).default("0").notNull(),
  amenities: text("amenities"),
  description: text("description"),
  availableForBooking: tinyint("available_for_booking").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateLeases = mysqlTable("real_estate_leases", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  reference: varchar("reference", { length: 255 }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  unitId: bigint("unit_id", { mode: "number" }).notNull(),
  tenantId: bigint("tenant_id", { mode: "number" }).notNull(),
  startDate: date("start_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }),
  nextInvoiceDate: date("next_invoice_date", { mode: "string" }),
  billingCycle: varchar("billing_cycle", { length: 255 }).default("monthly").notNull(),
  rentAmount: decimal("rent_amount", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  securityDeposit: decimal("security_deposit", { precision: 15, scale: 2 }).default("0").notNull(),
  moveInMeterReading: decimal("move_in_meter_reading", { precision: 12, scale: 2 }),
  moveInNotes: text("move_in_notes"),
  terms: text("terms"),
  // Ville de signature du contrat ("Fait à ...") — distincte de la ville du bien.
  signingCity: varchar("signing_city", { length: 255 }),
  status: varchar("status", { length: 255 }).default("draft").notNull(),
  // Taxe par bail (incluse/informative) — calculée sur le loyer au paiement.
  taxName: varchar("tax_name", { length: 255 }),
  taxType: varchar("tax_type", { length: 20 }),
  taxValue: decimal("tax_value", { precision: 15, scale: 4 }),
  taxApplyMode: varchar("tax_apply_mode", { length: 20 }).default("never").notNull(),
  // Period (next_invoice_date value) we last sent an overdue reminder for, to send once per period.
  lastOverdueReminderDate: date("last_overdue_reminder_date", { mode: "string" }),
  // Fin de bail deja annoncee (valeur = end_date couverte). Evite de renvoyer
  // le rappel chaque jour pendant les 90 jours precedant l'echeance ; une
  // prolongation change end_date et reouvre donc l'envoi.
  lastExpiryReminderDate: date("last_expiry_reminder_date", { mode: "string" }),
  // Preavis pour defaut de paiement notifie au locataire (action manuelle du
  // gestionnaire, reservee aux baux qui doivent plus d'un mois de loyer).
  // Date d'envoi = preuve que le locataire a ete averti ; on garde aussi le
  // nombre de mois dus a ce moment-la pour retrouver la situation exacte.
  defaultNoticeSentAt: timestamp("default_notice_sent_at"),
  defaultNoticeMonthsBehind: int("default_notice_months_behind"),
  // Prorata du loyer (opt-in par bail) : 0 = comportement historique inchange.
  rentProrationEnabled: tinyint("rent_proration_enabled").default(0).notNull(),
  // Resiliation de bail avec motif (migration 0315) : date effective, motif,
  // horodatage et utilisateur ayant resilie.
  terminationDate: date("termination_date", { mode: "string" }),
  terminationReason: text("termination_reason"),
  terminatedAt: timestamp("terminated_at"),
  terminatedBy: bigint("terminated_by", { mode: "number" }),
  // Migration 0332 : 1 = periode de sortie facturee en entier (historique), 0 = prorata des jours occupes.
  terminationFullPeriod: tinyint("termination_full_period").default(1).notNull(),
  // Registre des affectations (migration 0317) : date de bascule du bail sur le
  // modele 1 mois = 1 echeance = ses paiements. NULL = comportement historique.
  allocationLedgerAt: datetime("allocation_ledger_at"),
  // Bail d'origine quand ce bail est un renouvellement (migration 0327).
  renewedFromLeaseId: bigint("renewed_from_lease_id", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Resiliation programmee (migration 0319) : bail actif jusqu a effective_date, puis execute par le cron.
// status = scheduled | cancelled | executed | obsolete.
export const realEstateLeaseScheduledTerminations = mysqlTable("real_estate_lease_scheduled_terminations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  effectiveDate: date("effective_date", { mode: "string" }).notNull(),
  reason: text("reason"),
  notifyTenant: tinyint("notify_tenant").default(0).notNull(),
  // Migration 0332 : 1 = facturer la periode complete, 0 = prorata.
  fullPeriod: tinyint("full_period").default(1).notNull(),
  status: varchar("status", { length: 20 }).default("scheduled").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  cancelledBy: bigint("cancelled_by", { mode: "number" }),
  cancelledAt: timestamp("cancelled_at"),
  cancelReason: text("cancel_reason"),
  executedAt: timestamp("executed_at"),
  lastError: text("last_error"),
  attempts: int("attempts").default(0).notNull(),
  updatedAt: timestamp("updated_at"),
});

// Locataires supplementaires d'un bail (1..N personnes par bail). Le locataire
// principal reste real_estate_leases.tenant_id ; les autres sont ici (customer_id).
export const realEstateLeaseCotenants = mysqlTable("real_estate_lease_cotenants", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  customerId: bigint("customer_id", { mode: "number" }).notNull(),
  position: int("position").default(1).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Communiques SMS Domus (migration 0314). audience = 'property' (locataires du bien
// property_id) | 'selection' (liste libre, property_id NULL). status = queued|sending|done.
export const realEstateAnnouncements = mysqlTable("real_estate_announcements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  message: text("message").notNull(),
  audience: varchar("audience", { length: 20 }).default("property").notNull(),
  recipientsCount: int("recipients_count").default(0).notNull(),
  sentCount: int("sent_count").default(0).notNull(),
  failedCount: int("failed_count").default(0).notNull(),
  skippedCount: int("skipped_count").default(0).notNull(),
  status: varchar("status", { length: 20 }).default("queued").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// Bail signé à la main par le locataire, scanné/photographié et importé pour archivage + consultation.
export const realEstateLeaseDocuments = mysqlTable("real_estate_lease_documents", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  bucket: varchar("bucket", { length: 255 }).notNull(),
  objectKey: varchar("object_key", { length: 500 }).notNull(),
  originalName: varchar("original_name", { length: 255 }),
  mimeType: varchar("mime_type", { length: 100 }),
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  notes: varchar("notes", { length: 500 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateRentPayments = mysqlTable("real_estate_rent_payments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  transactionId: bigint("transaction_id", { mode: "number" }),
  paymentDate: date("payment_date", { mode: "string" }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  method: varchar("method", { length: 255 }).default("cash").notNull(),
  // 'paid' = paiement réellement encaissé (génère une transaction comptable),
  // 'pending' = échéance de loyer générée mais pas encore encaissée.
  status: varchar("status", { length: 20 }).default("paid").notNull(),
  reference: varchar("reference", { length: 255 }),
  // Nom de la personne ayant physiquement perçu l'argent (paiement en espèces).
  receivedBy: varchar("received_by", { length: 255 }),
  notes: text("notes"),
  // Part de taxe contenue dans ce paiement (informative, calculée depuis le bail).
  taxAmount: decimal("tax_amount", { precision: 15, scale: 2 }),
  taxName: varchar("tax_name", { length: 255 }),
  // Preuve de paiement (photo/scan recu, capture mobile money) — optionnelle.
  proofUrl: varchar("proof_url", { length: 500 }),
  // Nombre d'envois de preuve via le portail locataire (QR public) — plafonné à 2.
  proofUploadCount: int("proof_upload_count").default(0).notNull(),
  // Refus du justificatif par le gestionnaire : motif affiche au locataire (efface a son nouvel envoi).
  proofRejectedReason: varchar("proof_rejected_reason", { length: 500 }),
  proofRejectedAt: timestamp("proof_rejected_at"),
  // Periode de loyer couverte par ce paiement (optionnelle, NULL = historique).
  periodStart: date("period_start", { mode: "string" }),
  periodEnd: date("period_end", { mode: "string" }),
  // Registre des affectations (migration 0317) — caches, non lus pour l instant.
  // amountPaid = somme des affectations actives (ligne echeance).
  amountPaid: decimal("amount_paid", { precision: 15, scale: 2 }).default("0").notNull(),
  // pending | partially_paid | paid | voided (ligne echeance).
  dueStatus: varchar("due_status", { length: 20 }),
  // due | payment (NULL = ligne historique non classee).
  rowKind: varchar("row_kind", { length: 10 }),
  // Caution source quand ce paiement est une imputation de caution sur loyer (migration 0331).
  securityDepositId: bigint("security_deposit_id", { mode: "number", unsigned: true }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
}, (t) => ({
  securityDepositIdx: index("idx_rent_payments_security_deposit").on(t.securityDepositId),
}));

// Affectation d un encaissement a une echeance (migration 0317). payment_id et due_id
// pointent vers real_estate_rent_payments. source = auto|manual|backfill.
// Suppression logique : status 'true'/'false' + voided_at/void_reason.
export const realEstatePaymentAllocations = mysqlTable("real_estate_payment_allocations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  paymentId: bigint("payment_id", { mode: "number" }).notNull(),
  dueId: bigint("due_id", { mode: "number" }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  source: varchar("source", { length: 20 }).default("auto").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  voidReason: varchar("void_reason", { length: 500 }),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  voidedAt: timestamp("voided_at"),
});

// Remise des loyers encaisses au proprietaire (migration 0341). amount = montant remis,
// kept_amount = part gardee par le gestionnaire (maintenances). Suppression logique : status 'true'/'false'.
export const realEstateOwnerRemittances = mysqlTable("real_estate_owner_remittances", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  ownerId: bigint("owner_id", { mode: "number" }).notNull(),
  remittanceDate: date("remittance_date", { mode: "string" }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  keptAmount: decimal("kept_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  paymentMethod: varchar("payment_method", { length: 50 }).default("cash").notNull(),
  treasurySubAccountId: bigint("treasury_sub_account_id", { mode: "number" }),
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  note: text("note"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  orgOwnerIdx: index("idx_rer_org_owner").on(t.organizationId, t.ownerId),
}));

// Ventilation d une remise par bien (une remise peut couvrir plusieurs maisons).
export const realEstateOwnerRemittanceProperties = mysqlTable("real_estate_owner_remittance_properties", {
  id: serial("id").primaryKey(),
  remittanceId: bigint("remittance_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  remittanceIdx: index("idx_rerp_remittance").on(t.remittanceId),
  propertyIdx: index("idx_rerp_property").on(t.propertyId),
}));

// Solde d ouverture du reste a remettre, par proprietaire ET par devise (migration 0345).
// Remplace real_estate_owners.opening_balance (conservee, inutilisee).
export const realEstateOwnerOpeningBalances = mysqlTable("real_estate_owner_opening_balances", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  ownerId: bigint("owner_id", { mode: "number" }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).default("0").notNull(),
  asOfDate: date("as_of_date", { mode: "string" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  uqOwnerCurrency: unique("uq_reoob_owner_currency").on(t.ownerId, t.currencyId),
  orgOwnerIdx: index("idx_reoob_org_owner").on(t.organizationId, t.ownerId),
}));

// Fonds (cagnotte) par bien : syndic | owner | other (migration 0341).
// Migration 0344 : scope property | shared (fonds commun, property_id NULL, biens dans
// real_estate_fund_properties) ; allow_negative = 0 bloque un solde negatif par devise.
export const realEstatePropertyFunds = mysqlTable("real_estate_property_funds", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 20 }).default("syndic").notNull(),
  scope: varchar("scope", { length: 20 }).default("property").notNull(),
  treasurySubAccountId: bigint("treasury_sub_account_id", { mode: "number" }),
  counterpartSubAccountId: bigint("counterpart_sub_account_id", { mode: "number" }),
  allowNegative: tinyint("allow_negative").default(0).notNull(),
  // Gestionnaire syndic du fonds (migration 0348) ; une personne peut gerer plusieurs fonds.
  managerUserId: bigint("manager_user_id", { mode: "number" }),
  // Compte maintenance d un proprietaire : type = maintenance, owner_id renseigne (migration 0350).
  ownerId: bigint("owner_id", { mode: "number" }),
  // Declarations du gestionnaire soumises a approbation (migration 0348).
  requireApproval: tinyint("require_approval").default(1).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  orgPropertyIdx: index("idx_repf_org_property").on(t.organizationId, t.propertyId),
  managerIdx: index("idx_repf_manager").on(t.managerUserId),
}));

// Biens rattaches a un fonds commun (migration 0344). Desactivation logique via is_active.
export const realEstateFundProperties = mysqlTable("real_estate_fund_properties", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  fundId: bigint("fund_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  uqFundProperty: unique("uq_refp_fund_property").on(t.fundId, t.propertyId),
  orgFundIdx: index("idx_refp_org_fund").on(t.organizationId, t.fundId),
}));

// Mouvements d un fonds (migration 0344). Solde = SUM(credit) - SUM(debit) par currency_id, status 'true'.
// direction : credit | debit. source_type : lease_fee_payment | property_expense | maintenance_payment |
// payroll | opening | owner_deposit | adjustment | tenant_syndic | deposit_syndic (0348). Annulation logique : status 'false' + voided_*.
export const realEstateFundMovements = mysqlTable("real_estate_fund_movements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  fundId: bigint("fund_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  movementDate: date("movement_date", { mode: "string" }).notNull(),
  direction: varchar("direction", { length: 10 }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }).notNull(),
  paymentMethod: varchar("payment_method", { length: 30 }),
  sourceType: varchar("source_type", { length: 40 }).notNull(),
  sourceId: bigint("source_id", { mode: "number" }),
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  note: text("note"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  voidedAt: timestamp("voided_at"),
  voidReason: varchar("void_reason", { length: 255 }),
  voidedBy: bigint("voided_by", { mode: "number" }),
  approvedBy: bigint("approved_by", { mode: "number" }),
  approvedAt: datetime("approved_at", { mode: "string" }),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  sourceIdx: index("idx_refm_source").on(t.sourceType, t.sourceId, t.status),
  fundCurrencyStatusIdx: index("idx_refm_fund_currency_status").on(t.fundId, t.currencyId, t.status),
  orgFundDateIdx: index("idx_refm_org_fund_date").on(t.organizationId, t.fundId, t.movementDate),
}));

// Declarations du gestionnaire syndic (migration 0348), validees ou rejetees par l organisation.
// kind : tenant_syndic | expense | staff_payment. status : pending | approved | rejected | voided.
export const realEstateFundDeclarations = mysqlTable("real_estate_fund_declarations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  fundId: bigint("fund_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  kind: varchar("kind", { length: 20 }).notNull(),
  payloadJson: json("payload_json"),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }).notNull(),
  declaredDate: date("declared_date", { mode: "string" }).notNull(),
  proofUrl: varchar("proof_url", { length: 500 }),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  reviewedBy: bigint("reviewed_by", { mode: "number" }),
  reviewedAt: datetime("reviewed_at", { mode: "string" }),
  reviewReason: varchar("review_reason", { length: 500 }),
  resultSourceType: varchar("result_source_type", { length: 40 }),
  resultSourceId: bigint("result_source_id", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  orgFundStatusIdx: index("idx_refd_org_fund_status").on(t.organizationId, t.fundId, t.status),
}));

// Autres frais du bail, librement nommes (syndic, nettoyage...), payes a part du loyer (migration 0341).
// frequency : monthly | quarterly | semiannual | annual | one_time. fund_id = fonds du bien credite.
export const realEstateLeaseFees = mysqlTable("real_estate_lease_fees", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  frequency: varchar("frequency", { length: 20 }).default("monthly").notNull(),
  // Nature du frais (migration 0348) : syndic | other. Le syndic n est jamais un revenu de l org.
  kind: varchar("kind", { length: 20 }).default("other").notNull(),
  startDate: date("start_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }),
  fundId: bigint("fund_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  orgLeaseIdx: index("idx_relf_org_lease").on(t.organizationId, t.leaseId),
}));

// Echeances / paiements des frais du bail (paiement d avance sur plusieurs echeances possible).
// status : pending | partially_paid | paid | voided (voided = suppression logique).
export const realEstateLeaseFeePayments = mysqlTable("real_estate_lease_fee_payments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseFeeId: bigint("lease_fee_id", { mode: "number" }).notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  periodLabel: varchar("period_label", { length: 100 }),
  amountDue: decimal("amount_due", { precision: 15, scale: 2 }).notNull(),
  amountPaid: decimal("amount_paid", { precision: 15, scale: 2 }).default("0").notNull(),
  paidAt: date("paid_at", { mode: "string" }),
  paymentMethod: varchar("payment_method", { length: 50 }),
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  // Part syndic encaissee avec un paiement de loyer + mouvement du fonds (migration 0348).
  rentPaymentId: bigint("rent_payment_id", { mode: "number" }),
  fundMovementId: bigint("fund_movement_id", { mode: "number" }),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (t) => ({
  leaseFeeDueIdx: index("idx_relfp_fee_due").on(t.leaseFeeId, t.dueDate),
  rentPaymentIdx: index("idx_relfp_rent_payment").on(t.rentPaymentId),
}));

// Caution / dépôt de garantie : cycle complet (détenu → restitué) avec retenue.
// Séparé de real_estate_rent_payments pour ne pas être compté comme du loyer.
export const realEstateSecurityDeposits = mysqlTable("real_estate_security_deposits", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  transactionId: bigint("transaction_id", { mode: "number" }),
  returnTransactionId: bigint("return_transaction_id", { mode: "number" }),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  method: varchar("method", { length: 255 }).default("cash").notNull(),
  paymentDate: date("payment_date", { mode: "string" }).notNull(),
  // held = détenue · returned = restituée (totalement ou après retenue).
  status: varchar("status", { length: 50 }).default("held").notNull(),
  deductionAmount: decimal("deduction_amount", { precision: 15, scale: 2 }),
  deductionReason: varchar("deduction_reason", { length: 500 }),
  returnedAmount: decimal("returned_amount", { precision: 15, scale: 2 }),
  // Part de la caution imputee sur des loyers impayes a la sortie (migration 0331).
  rentAppliedAmount: decimal("rent_applied_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  returnMethod: varchar("return_method", { length: 255 }),
  returnDate: date("return_date", { mode: "string" }),
  reference: varchar("reference", { length: 255 }),
  notes: text("notes"),
  // Preuve d'encaissement (photo/scan reçu signé) — optionnelle.
  proofUrl: varchar("proof_url", { length: 500 }),
  // Preuve de restitution (photo/scan reçu signé au moment du remboursement) — optionnelle.
  returnProofUrl: varchar("return_proof_url", { length: 500 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Lien portail locataire : accès public sans login (token opaque dans l'URL,
// même pattern que tenantOnboardings.tokenHash). tenantId référence customers.id
// (rôle Locataire). Un lien actif est réutilisé tant qu'il n'est pas révoqué ;
// expiresAt nullable = lien permanent accepté. revokedAt = invalidation douce,
// jamais de DELETE physique (règle soft delete du projet).
// Lien portail PROPRIETAIRE : meme mecanique que realEstateTenantPortalLinks,
// mais scope a un couple (proprietaire, locataire). Le proprietaire recoit par
// SMS l'annonce d'un nouveau dossier locataire (ou d'un nouveau bail) sur son
// bien, avec ce lien court ; il n'ouvre QUE cette fiche, jamais le reste du
// portefeuille ni un autre locataire. propertyId garde le bien a l'origine de
// la notification (nullable : le lien reste valable si le bien change de main).
export const realEstateOwnerPortalLinks = mysqlTable("real_estate_owner_portal_links", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  ownerId: bigint("owner_id", { mode: "number" }).notNull(),
  tenantId: bigint("tenant_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  token: varchar("token", { length: 64 }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Domus — DELEGUE : mandataire charge du suivi de loyer sur un portefeuille.
// Ce n'est pas le bailleur legal : il recoit les memes annonces que le
// proprietaire (bail, fin de bail, retard) sans posseder le bien.
// userId nullable porte les deux natures : NULL = contact externe joint par
// SMS seulement, renseigne = employe interne ayant deja un compte nglu.
// Dans les deux cas c'est le telephone qui porte la notification.
export const realEstateDelegates = mysqlTable("real_estate_delegates", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  displayName: varchar("display_name", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 50 }),
  phone2: varchar("phone2", { length: 50 }),
  email: varchar("email", { length: 255 }),
  // Un delegue est soit un employe (userId), soit un sous-traitant du registre
  // central (supplierId), soit ni l'un ni l'autre pour les fiches saisies a la
  // main avant le rattachement. Au plus une des deux colonnes est renseignee.
  userId: bigint("user_id", { mode: "number" }),
  supplierId: bigint("supplier_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Ce qu'un delegue suit, et ce qu'il doit recevoir.
// scopeType 'owner' -> scopeId = realEstateOwners.id (tout le portefeuille de
// ce proprietaire, biens futurs compris) ; 'property' -> scopeId =
// realEstateProperties.id (ce bien precis). Les deux portees coexistent.
// Les drapeaux sont des abonnements par evenement : un delegue engage seulement
// sur les retards ne recoit pas les creations de bail.
export const realEstateDelegateAssignments = mysqlTable("real_estate_delegate_assignments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  delegateId: bigint("delegate_id", { mode: "number" }).notNull(),
  scopeType: varchar("scope_type", { length: 20 }).default("property").notNull(),
  scopeId: bigint("scope_id", { mode: "number" }).notNull(),
  notifyLease: tinyint("notify_lease").default(1).notNull(),
  notifyOverdue: tinyint("notify_overdue").default(1).notNull(),
  notifyPayment: tinyint("notify_payment").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Domus — reponse d'un DELEGUE a une relance de loyer en retard.
// Le delegue recoit un SMS avec un lien et repond : le locataire a paye, ou
// pas encore. La reponse negative est tracee elle aussi, pour que le
// gestionnaire sache ou en est le recouvrement au lieu de relancer a l'aveugle.
//
// Sur une reponse 'paid', une ligne realEstateRentPayments est creee en statut
// 'pending' (id conserve dans rentPaymentId) : JAMAIS 'paid', et aucune
// ecriture comptable. Le lien n'etant protege par aucun mot de passe, laisser
// un lien SMS ecrire dans la comptabilite ouvrirait la caisse a quiconque le
// detient ; le gestionnaire valide ensuite depuis le CRM (confirmPendingPayment).
// Meme principe que realEstateTenantChangeRequests, qui reste 'pending'
// jusqu'a approbation.
export const realEstateDelegateRentChecks = mysqlTable("real_estate_delegate_rent_checks", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  delegateId: bigint("delegate_id", { mode: "number" }).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }),
  token: varchar("token", { length: 64 }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  // Mois de loyer concerne : un lien actif par (delegue, bail, mois), sinon le
  // cron quotidien de retard invaliderait chaque jour le SMS de la veille.
  periodMonth: date("period_month", { mode: "string" }),
  // null tant que le delegue n'a pas repondu · 'paid' · 'unpaid'
  answer: varchar("answer", { length: 20 }),
  amount: decimal("amount", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  comment: varchar("comment", { length: 500 }),
  proofUrl: varchar("proof_url", { length: 500 }),
  rentPaymentId: bigint("rent_payment_id", { mode: "number" }),
  answeredAt: timestamp("answered_at"),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateTenantPortalLinks = mysqlTable("real_estate_tenant_portal_links", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  tenantId: bigint("tenant_id", { mode: "number" }).notNull(),
  token: varchar("token", { length: 64 }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Demandes de modification des données personnelles soumises par le locataire
// depuis son portail public. Rien n'est appliqué automatiquement : `changes`
// (JSON) est mis en attente jusqu'à l'approbation d'un gestionnaire, sinon
// quiconque détient le lien pourrait changer le téléphone ou l'email du dossier.
export const realEstateTenantChangeRequests = mysqlTable("real_estate_tenant_change_requests", {
  id: serial("id").primaryKey(),
  organizationId: int("organization_id").notNull(),
  tenantId: int("tenant_id").notNull(),
  changes: text("changes").notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  reviewedBy: int("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  reviewNote: varchar("review_note", { length: 500 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Réservation temporaire type hôtel : un client occupe un bien entier OU une
// unité sur une plage de dates, au tarif par jour. Indépendant du bail longue
// durée (real_estate_leases). Recette comptabilisée au check-out.
export const realEstateReservations = mysqlTable("real_estate_reservations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  reference: varchar("reference", { length: 255 }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  // NULL = bien entier ; sinon réservation d'une unité (chambre) du bien.
  unitId: bigint("unit_id", { mode: "number" }),
  guestName: varchar("guest_name", { length: 255 }).notNull(),
  guestPhone: varchar("guest_phone", { length: 50 }),
  guestEmail: varchar("guest_email", { length: 255 }),
  // Si le client est déjà un locataire enregistré (facultatif).
  tenantId: bigint("tenant_id", { mode: "number" }),
  checkIn: date("check_in", { mode: "string" }).notNull(),
  checkOut: date("check_out", { mode: "string" }).notNull(),
  // Nombre de jours facturés (check_out − check_in, borne à 1 minimum).
  days: int("days").default(1).notNull(),
  dailyRate: decimal("daily_rate", { precision: 15, scale: 2 }).default("0").notNull(),
  // Coupon de reduction applique (facultatif) + montant de la remise en devise.
  couponId: bigint("coupon_id", { mode: "number" }),
  discountAmount: decimal("discount_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  // totalAmount = NET encaisse (brut jours*tarif - remise). Compta au check-out.
  totalAmount: decimal("total_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  depositAmount: decimal("deposit_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  // pending → confirmed → checked_in → checked_out · cancelled à tout moment.
  status: varchar("status", { length: 50 }).default("pending").notNull(),
  // Transaction créée à la comptabilisation de la recette (au check-out).
  transactionId: bigint("transaction_id", { mode: "number" }),
  // Date d'encaissement si payé avant le check-out (indépendant du statut).
  paidAt: date("paid_at", { mode: "string" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Coupons de reduction reutilisables pour les reservations temporaires (Domus).
// discount_type = percentage (discount_value = %) ou fixed (montant en devise).
export const realEstateCoupons = mysqlTable("real_estate_coupons", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  code: varchar("code", { length: 64 }).notNull(),
  description: varchar("description", { length: 255 }),
  discountType: varchar("discount_type", { length: 16 }).default("percentage").notNull(),
  discountValue: decimal("discount_value", { precision: 15, scale: 2 }).default("0").notNull(),
  // Devise pour les remises fixed (ignoree pour percentage).
  currencyId: bigint("currency_id", { mode: "number" }),
  validFrom: date("valid_from", { mode: "string" }),
  validTo: date("valid_to", { mode: "string" }),
  // Quota d utilisations (NULL = illimite) et compteur d usage.
  maxUses: int("max_uses"),
  usedCount: int("used_count").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateMaintenanceRequests = mysqlTable("real_estate_maintenance_requests", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  unitId: bigint("unit_id", { mode: "number" }),
  title: varchar("title", { length: 255 }).notNull(),
  priority: varchar("priority", { length: 255 }).default("medium").notNull(),
  status: varchar("status", { length: 255 }).default("open").notNull(),
  scheduledDate: date("scheduled_date", { mode: "string" }),
  estimatedCost: decimal("estimated_cost", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  assigneeId: bigint("assignee_id", { mode: "number" }),
  description: text("description"),
  // Chantier de travaux = projet analytique (lie au module Projets de la compta).
  projectId: bigint("project_id", { mode: "number" }),
  // Poste de travaux par defaut des couts du ticket (migration 0354, liste fixe maintenance-work-category.ts).
  defaultWorkCategory: varchar("default_work_category", { length: 40 }),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateMaintenanceCosts = mysqlTable("real_estate_maintenance_costs", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  ticketId: bigint("ticket_id", { mode: "number" }).notNull(),
  type: varchar("type", { length: 50 }).default("service").notNull(),
  description: varchar("description", { length: 500 }).notNull(),
  // amount = montant PAYE (somme des versements actifs, recalculee a chaque versement, migration 0342).
  amount: decimal("amount", { precision: 15, scale: 2 }).default("0").notNull(),
  // Montant prevu de la ligne (NULL = ligne ancienne, lue comme amount). Reste = prevu - paye.
  plannedAmount: decimal("planned_amount", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  vendorName: varchar("vendor_name", { length: 255 }),
  // Lien vers le referentiel central fournisseurs (compta). vendorName reste en fallback texte legacy.
  supplierId: bigint("supplier_id", { mode: "number" }),
  // Intervenant ayant realise le cout (ouvrier/technicien). Texte libre (option 1, migration 0340).
  workerName: varchar("worker_name", { length: 255 }),
  paymentMethod: varchar("payment_method", { length: 50 }).default("cash").notNull(),
  paymentDate: date("payment_date", { mode: "string" }),
  notes: text("notes"),
  receiptUrl: varchar("receipt_url", { length: 500 }),
  // Ventilation analytique : la depense est portee sur le projet du chantier.
  projectId: bigint("project_id", { mode: "number" }),
  // Qui paie (migration 0341) : syndic | owner_kept | owner_fund | manager.
  // Poste de travaux (migration 0354) ; NULL = non classe.
  workCategory: varchar("work_category", { length: 40 }),
  paidBy: varchar("paid_by", { length: 20 }).default("owner_kept").notNull(),
  // Fonds du bien debite (real_estate_property_funds) quand paid_by = syndic | owner_fund.
  fundId: bigint("fund_id", { mode: "number" }),
  // Montant d'origine + taux (migration 0343). Le montant en devise du ticket reste la source comptable.
  originalAmount: decimal("original_amount", { precision: 15, scale: 2 }),
  originalCurrencyId: bigint("original_currency_id", { mode: "number" }),
  exchangeRate: decimal("exchange_rate", { precision: 20, scale: 10 }),
  exchangeRateDate: date("exchange_rate_date", { mode: "string" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Domus / SCRUM-310 : depenses portees par un bien immobilier, hors tickets de
// maintenance (qui ont leur propre table real_estate_maintenance_costs).
// category : insurance, property_tax, hoa, maintenance_general, management_fee,
// security, cleaning, legal_fees, other. mortgage exclu de la v1 (ticket dedie, car il faut
// separer capital et interets).
export const realEstatePropertyExpenses = mysqlTable("real_estate_property_expenses", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  // Imputation a une unite precise ; null = depense au niveau du bien entier.
  unitId: bigint("unit_id", { mode: "number" }),
  // Renseigne quand la depense est refacturable a un locataire.
  leaseId: bigint("lease_id", { mode: "number" }),
  category: varchar("category", { length: 50 }).default("other").notNull(),
  description: varchar("description", { length: 500 }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  expenseDate: date("expense_date", { mode: "string" }).notNull(),
  // Periode couverte pour les depenses au prorata (assurance annuelle, taxe...).
  periodStart: date("period_start", { mode: "string" }),
  periodEnd: date("period_end", { mode: "string" }),
  // Lien vers le referentiel central fournisseurs (compta). vendorName reste en fallback texte libre.
  supplierId: bigint("supplier_id", { mode: "number" }),
  vendorName: varchar("vendor_name", { length: 255 }),
  paymentMethod: varchar("payment_method", { length: 50 }).default("cash").notNull(),
  paymentStatus: varchar("payment_status", { length: 30 }).default("paid").notNull(),
  receiptUrl: varchar("receipt_url", { length: 500 }),
  // Ventilation analytique.
  projectId: bigint("project_id", { mode: "number" }),
  // Tracabilite vers lecriture comptable postee.
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  isRecurring: tinyint("is_recurring").default(0).notNull(),
  recurrenceMonths: int("recurrence_months"),
  // Mode de reglement : single, installments, partial.
  paymentPlan: varchar("payment_plan", { length: 20 }).default("single").notNull(),
  // Cache denormalise : somme des paidAmount des echeances actives liees.
  settledAmount: decimal("settled_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  notes: text("notes"),
  // Migration 0346 : charge payee par un fonds syndic (fund_id), periode YYYY-MM et depense modele source.
  fundId: bigint("fund_id", { mode: "number" }),
  chargePeriod: varchar("charge_period", { length: 7 }),
  templateId: bigint("template_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
}, (t) => ({
  uqTemplatePeriod: unique("uq_repe_template_period").on(t.templateId, t.chargePeriod),
  fundIdx: index("idx_repe_fund").on(t.organizationId, t.fundId),
}));

// Domus (bug 98) : versements sur un cout de maintenance. Chaque versement actif
// est l evenement comptable (sortie de caisse) ; real_estate_maintenance_costs.amount = somme des actifs.
// ledgerRelatedId = relatedId des ecritures legacy/ledger en attente ; idempotencyKey = cle du journal.
export const realEstateMaintenanceCostPayments = mysqlTable("real_estate_maintenance_cost_payments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  costId: bigint("cost_id", { mode: "number" }).notNull(),
  ticketId: bigint("ticket_id", { mode: "number" }).notNull(),
  amount: decimal("amount", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  paidDate: date("paid_date", { mode: "string" }),
  paymentMethod: varchar("payment_method", { length: 50 }).default("cash").notNull(),
  receiptUrl: varchar("receipt_url", { length: 500 }),
  notes: text("notes"),
  // Fonds debite par ce versement (compte maintenance, fonds syndic...) ; NULL = tresorerie classique (migration 0351).
  sourceFundId: bigint("source_fund_id", { mode: "number" }),
  // fund | treasury ; NULL = historique sans source (owner_kept -> debit du compte maintenance, migration 0352).
  sourceKind: varchar("source_kind", { length: 20 }),
  ledgerRelatedId: varchar("ledger_related_id", { length: 64 }),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Domus : echeancier de paiement dune depense de propriete.
// Une ligne = une echeance planifiee (kind = scheduled, sequenceNo 1..N) ou un
// paiement partiel libre (kind = partial, sequenceNo 0).
// propertyId est denormalise depuis la depense pour scoper sans join.
// status : pending, paid, partial, cancelled. journalEntryId reserve v2.
export const realEstateExpenseInstallments = mysqlTable("real_estate_expense_installments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  expenseId: bigint("expense_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  sequenceNo: int("sequence_no").default(1).notNull(),
  kind: varchar("kind", { length: 20 }).default("scheduled").notNull(),
  dueDate: date("due_date", { mode: "string" }),
  plannedAmount: decimal("planned_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  paidAmount: decimal("paid_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  paidDate: date("paid_date", { mode: "string" }),
  currencyId: bigint("currency_id", { mode: "number" }),
  paymentMethod: varchar("payment_method", { length: 50 }).default("cash").notNull(),
  status: varchar("status", { length: 30 }).default("pending").notNull(),
  reference: varchar("reference", { length: 100 }),
  receiptUrl: varchar("receipt_url", { length: 500 }),
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Domus / SCRUM-311 : remboursements dhypotheque portes par un bien immobilier.
// Table dediee et non une categorie de real_estate_property_expenses : un
// paiement dhypotheque nest pas une charge a 100 pourcent, il faut separer le
// capital (remboursement de dette) des interets (charge) et de lescrow.
// Invariant applicatif : totalAmount = principalAmount + interestAmount + escrowAmount.
export const realEstateMortgagePayments = mysqlTable("real_estate_mortgage_payments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  // Imputation a une unite precise ; null = paiement au niveau du bien entier.
  unitId: bigint("unit_id", { mode: "number" }),
  // Reserve pour une future table de pret / tableau damortissement. Non exploite en v1.
  mortgageId: bigint("mortgage_id", { mode: "number" }),
  lenderName: varchar("lender_name", { length: 255 }),
  paymentDate: date("payment_date", { mode: "string" }).notNull(),
  // Echeance couverte par le paiement.
  periodStart: date("period_start", { mode: "string" }),
  periodEnd: date("period_end", { mode: "string" }),
  totalAmount: decimal("total_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  principalAmount: decimal("principal_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  interestAmount: decimal("interest_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  escrowAmount: decimal("escrow_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  paymentMethod: varchar("payment_method", { length: 50 }).default("bank").notNull(),
  paymentStatus: varchar("payment_status", { length: 30 }).default("paid").notNull(),
  reference: varchar("reference", { length: 100 }),
  receiptUrl: varchar("receipt_url", { length: 500 }),
  // Ventilation analytique.
  projectId: bigint("project_id", { mode: "number" }),
  // Tracabilite vers lecriture comptable postee.
  journalEntryId: bigint("journal_entry_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Domus / SCRUM-311 : prets hypothecaires portes par un bien immobilier.
// Table de reference du pret ; les echeances payees restent dans
// real_estate_mortgage_payments, dont la colonne mortgageId pointera ici.
// principalAmount = montant emprunte initial, le solde restant du se calcule a
// partir des paiements. status = cycle de vie du pret (active / paid_off /
// refinanced), distinct de isActive qui porte la suppression logique.
export const realEstateMortgageLoans = mysqlTable("real_estate_mortgage_loans", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  // Pret rattache a une unite precise ; null = pret au niveau du bien entier.
  unitId: bigint("unit_id", { mode: "number" }),
  lenderName: varchar("lender_name", { length: 255 }),
  reference: varchar("reference", { length: 100 }),
  // Montant emprunte initial.
  principalAmount: decimal("principal_amount", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  startDate: date("start_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }),
  // Taux annuel nominal, ex 5.2500 pour 5,25 pourcent.
  interestRate: decimal("interest_rate", { precision: 7, scale: 4 }),
  termMonths: int("term_months"),
  status: varchar("status", { length: 30 }).default("active").notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateContracts = mysqlTable("real_estate_contracts", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  leaseId: bigint("lease_id", { mode: "number" }).notNull(),
  status: varchar("status", { length: 50 }).default("draft").notNull(),
  contractContent: text("contract_content"),
  signatureData: text("signature_data"),
  signerToken: varchar("signer_token", { length: 255 }),
  signerTokenExpiry: timestamp("signer_token_expiry"),
  signedAt: timestamp("signed_at"),
  signerIp: varchar("signer_ip", { length: 100 }),
  signerUserAgent: varchar("signer_user_agent", { length: 500 }),
  sentAt: timestamp("sent_at"),
  tenantEmail: varchar("tenant_email", { length: 255 }),
  tenantName: varchar("tenant_name", { length: 255 }),
  createdBy: bigint("created_by", { mode: "number" }),
  // Bail signé à la main (papier) : scan/photo importé, lié à real_estate_lease_documents.
  signedDocumentId: bigint("signed_document_id", { mode: "number" }),
  // Message de bienvenue (email/SMS) envoyé au locataire après signature.
  welcomeMessageSentAt: timestamp("welcome_message_sent_at"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateContractTemplates = mysqlTable("real_estate_contract_templates", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 50 }).default("residential").notNull(),
  body: text("body").notNull(),
  description: varchar("description", { length: 500 }),
  isActive: boolean("is_active").default(false).notNull(),
  isDeleted: tinyint("is_deleted").default(0).notNull(),
  // Bien auquel le modele est reserve ; NULL = modele general.
  propertyId: bigint("property_id", { mode: "number" }),
  version: int("version").default(1).notNull(),
  createdBy: bigint("created_by", { mode: "number" }),
  updatedBy: bigint("updated_by", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const realEstateContractAuditLogs = mysqlTable("real_estate_contract_audit_logs", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  contractId: bigint("contract_id", { mode: "number" }).notNull(),
  event: varchar("event", { length: 100 }).notNull(),
  ip: varchar("ip", { length: 100 }),
  userAgent: varchar("user_agent", { length: 500 }),
  details: text("details"),
  // Signataire concerne (real_estate_contract_signers.id) ; null = evenement du contrat.
  signerId: bigint("signer_id", { mode: "number" }),
  createdAt: timestamp("created_at"),
});

// Signataires d'un contrat de bail (1..N locataires, statut de signature par personne).
// role : principal | cotenant ; status : pending | sent | viewed | signed ;
// method : electronic | paper. customer_id = customers.id. Soft-delete via is_active.
export const realEstateContractSigners = mysqlTable("real_estate_contract_signers", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).notNull(),
  contractId: bigint("contract_id", { mode: "number" }).notNull(),
  customerId: bigint("customer_id", { mode: "number" }).notNull(),
  role: varchar("role", { length: 20 }).default("principal").notNull(),
  position: int("position").default(1).notNull(),
  signerName: varchar("signer_name", { length: 255 }),
  signerEmail: varchar("signer_email", { length: 255 }),
  signerPhone: varchar("signer_phone", { length: 50 }),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  method: varchar("method", { length: 20 }),
  signerToken: varchar("signer_token", { length: 64 }),
  signerTokenExpiry: timestamp("signer_token_expiry"),
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  signedAt: timestamp("signed_at"),
  signatureData: mediumtext("signature_data"),
  signerIp: varchar("signer_ip", { length: 100 }),
  signerUserAgent: varchar("signer_user_agent", { length: 500 }),
  lastResentAt: timestamp("last_resent_at"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
}, (t) => ({
  uqSignerToken: unique("uq_contract_signer_token").on(t.signerToken),
  uqContractCustomer: unique("uq_contract_signer_customer").on(t.contractId, t.customerId),
}));

// RBAC par bien (Domus, Phase 2) : affecte un utilisateur a un ou plusieurs
// biens (real_estate_properties). N IMPORTE QUEL user peut etre limite a 1..N
// biens, INDEPENDAMMENT du role et du poste : le role dit ce qu il peut faire,
// le bien sur quoi (baux/loyers/cautions de ces biens). Roles transverses
// (DG/Directeur/admin/super_owner) ignorent ce filtre (portee = tous biens).
// Scope par organisation. Soft-delete via is_active. unique (user_id, property_id).
export const realEstatePropertyAssignments = mysqlTable("real_estate_property_assignments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  propertyId: bigint("property_id", { mode: "number" }).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Affectation utilisateur <-> chantier BatiPro (RBAC par chantier, Phase 2).
// Meme principe que farmos_species_assignments / real_estate_property_assignments :
// n importe quel user peut etre limite a 1..N chantiers, independamment du role
// et du poste. project_id -> batipro_projects. Soft-delete via is_active.
export const batiproProjectAssignments = mysqlTable("batipro_project_assignments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  firstName: varchar("firstName", { length: 255 }),
  lastName: varchar("lastName", { length: 255 }),
  username: varchar("username", { length: 255 }).notNull().unique(),
  password: varchar("password", { length: 255 }).notNull(),
  roleId: bigint("roleId", { mode: "number" }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 255 }),
  gender: varchar("gender", { length: 40 }),
  birthDate: date("birthDate", { mode: "string" }),
  maritalStatus: varchar("maritalStatus", { length: 80 }),
  childrenCount: int("childrenCount").default(0),
  nationality: varchar("nationality", { length: 120 }),
  emergencyContactName: varchar("emergencyContactName", { length: 255 }),
  emergencyContactPhone: varchar("emergencyContactPhone", { length: 255 }),
  emergencyContactRelationship: varchar("emergencyContactRelationship", { length: 120 }),
  personalDocumentsUrl: text("personalDocumentsUrl"),
  street: varchar("street", { length: 255 }),
  city: varchar("city", { length: 255 }),
  state: varchar("state", { length: 255 }),
  zipCode: varchar("zipCode", { length: 255 }),
  country: varchar("country", { length: 255 }),
  joinDate: datetime("joinDate"),
  leaveDate: datetime("leaveDate"),
  employeeId: varchar("employeeId", { length: 255 }),
  bloodGroup: varchar("bloodGroup", { length: 255 }),
  image: varchar("image", { length: 255 }),
  designationId: bigint("designationId", { mode: "number" }),
  employmentStatusId: bigint("employmentStatusId", { mode: "number" }),
  departmentId: bigint("departmentId", { mode: "number" }),
  shiftId: bigint("shiftId", { mode: "number" }),
  leaveReason: varchar("leaveReason", { length: 500 }),
  refreshToken: varchar("refreshToken", { length: 512 }),
  isLogin: varchar("isLogin", { length: 10 }).default("false").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  totpSecret: varchar("totp_secret", { length: 128 }),
  totpEnabled: tinyint("totp_enabled").default(0).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const mfaRecoveryCodes = mysqlTable("mfa_recovery_codes", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  codeHash: varchar("code_hash", { length: 128 }).notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at"),
});

export const departments = mysqlTable("department", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const employmentStatuses = mysqlTable("employmentStatus", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  colourValue: varchar("colourValue", { length: 255 }).notNull(),
  description: varchar("description", { length: 255 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const educations = mysqlTable("education", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  degree: varchar("degree", { length: 255 }).notNull(),
  institution: varchar("institution", { length: 255 }).notNull(),
  fieldOfStudy: varchar("fieldOfStudy", { length: 255 }).notNull(),
  result: varchar("result", { length: 255 }).notNull(),
  studyStartDate: datetime("studyStartDate").notNull(),
  studyEndDate: datetime("studyEndDate"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const designations = mysqlTable("designations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const shifts = mysqlTable("shifts", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  startTime: varchar("startTime", { length: 20 }).notNull(),
  endTime: varchar("endTime", { length: 20 }).notNull(),
  workHour: double("workHour").default(0).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrAttendances = mysqlTable("hr_attendances", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  workDate: date("workDate", { mode: "string" }).notNull(),
  shiftId: bigint("shiftId", { mode: "number" }),
  clockIn: varchar("clockIn", { length: 20 }),
  pauseOut: varchar("pauseOut", { length: 20 }),
  pauseIn: varchar("pauseIn", { length: 20 }),
  clockOut: varchar("clockOut", { length: 20 }),
  leaveRequestId: bigint("leaveRequestId", { mode: "number" }),
  workedHours: double("workedHours").default(0).notNull(),
  lateMinutes: int("lateMinutes").default(0).notNull(),
  overtimeHours: double("overtimeHours").default(0).notNull(),
  absenceHours: double("absenceHours").default(0).notNull(),
  source: varchar("source", { length: 30 }).default("manual").notNull(),
  status: varchar("status", { length: 30 }).default("present").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const awards = mysqlTable("awards", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const designationHistories = mysqlTable("designation_histories", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  designationId: bigint("designationId", { mode: "number" }).notNull(),
  startDate: date("startDate", { mode: "string" }),
  endDate: date("endDate", { mode: "string" }),
  comment: text("comment"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const salaryHistories = mysqlTable("salary_histories", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  salary: decimal("salary", { precision: 18, scale: 2, mode: "number" }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  startDate: date("startDate", { mode: "string" }),
  endDate: date("endDate", { mode: "string" }),
  comment: text("comment"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrPayrolls = mysqlTable("hr_payrolls", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  contractId: bigint("contractId", { mode: "number" }),
  period: varchar("period", { length: 20 }).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  baseSalary: decimal("baseSalary", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  transportAllowance: decimal("transportAllowance", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  housingAllowance: decimal("housingAllowance", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  riskAllowance: decimal("riskAllowance", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  otherAllowances: decimal("otherAllowances", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  overtimeHours: double("overtimeHours").default(0).notNull(),
  overtimeAmount: decimal("overtimeAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  unpaidAbsenceDeduction: decimal("unpaidAbsenceDeduction", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  advanceDeduction: decimal("advanceDeduction", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  taxAmount: decimal("taxAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  cnssAmount: decimal("cnssAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  otherDeductions: decimal("otherDeductions", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  grossSalary: decimal("grossSalary", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  netSalary: decimal("netSalary", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  workedDays: double("workedDays").default(0).notNull(),
  absenceDays: double("absenceDays").default(0).notNull(),
  paidLeaveDays: double("paidLeaveDays").default(0).notNull(),
  periodStart: date("periodStart", { mode: "string" }),
  periodEnd: date("periodEnd", { mode: "string" }),
  status: varchar("status", { length: 30 }).default("draft").notNull(),
  notes: text("notes"),
  submittedAt: timestamp("submittedAt"),
  submittedBy: bigint("submittedBy", { mode: "number" }),
  approvedBy: bigint("approvedBy", { mode: "number" }),
  approvedAt: timestamp("approvedAt"),
  approvalComment: text("approvalComment"),
  rejectedBy: bigint("rejectedBy", { mode: "number" }),
  rejectedAt: timestamp("rejectedAt"),
  rejectionComment: text("rejectionComment"),
  paidAt: timestamp("paidAt"),
  paidBy: bigint("paidBy", { mode: "number" }),
  fundId: bigint("fund_id", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrProjects = mysqlTable("hr_projects", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  code: varchar("code", { length: 80 }),
  name: varchar("name", { length: 180 }).notNull(),
  donor: varchar("donor", { length: 180 }),
  managerId: bigint("managerId", { mode: "number" }),
  startDate: date("startDate", { mode: "string" }),
  endDate: date("endDate", { mode: "string" }),
  hrBudget: decimal("hrBudget", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  // Reflet du registre partage `projects` (principe SIFA). source_system='projects'
  // + external_ref = projects.id quand le projet vient de la compta/app projet.
  sourceSystem: varchar("source_system", { length: 40 }).default("hr").notNull(),
  externalRef: varchar("external_ref", { length: 120 }),
  status: varchar("status", { length: 30 }).default("active").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrProjectAssignments = mysqlTable("hr_project_assignments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("projectId", { mode: "number" }).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  role: varchar("role", { length: 160 }),
  startDate: date("startDate", { mode: "string" }),
  endDate: date("endDate", { mode: "string" }),
  timePercent: double("timePercent").default(100).notNull(),
  monthlyCost: decimal("monthlyCost", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  status: varchar("status", { length: 30 }).default("active").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const awardHistories = mysqlTable("award_histories", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  awardId: bigint("awardId", { mode: "number" }).notNull(),
  awardedDate: date("awardedDate", { mode: "string" }).notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrLeaveRequests = mysqlTable("hr_leave_requests", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  type: varchar("type", { length: 80 }).notNull(),
  startDate: date("startDate", { mode: "string" }).notNull(),
  endDate: date("endDate", { mode: "string" }).notNull(),
  requestedDays: double("requestedDays").default(0).notNull(),
  halfDay: tinyint("halfDay").default(0).notNull(),
  leaveYear: int("leaveYear"),
  entitlementDays: double("entitlementDays").default(0).notNull(),
  balanceBefore: double("balanceBefore").default(0).notNull(),
  balanceAfter: double("balanceAfter").default(0).notNull(),
  isPaid: tinyint("isPaid").default(1).notNull(),
  reason: text("reason"),
  status: varchar("status", { length: 30 }).default("pending").notNull(),
  managerId: bigint("managerId", { mode: "number" }),
  managerComment: text("managerComment"),
  managerDecisionAt: timestamp("managerDecisionAt"),
  hrDecisionAt: timestamp("hrDecisionAt"),
  hrComment: text("hrComment"),
  decisionComment: text("decisionComment"),
  decidedBy: bigint("decidedBy", { mode: "number" }),
  decidedAt: timestamp("decidedAt"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrContracts = mysqlTable("hr_contracts", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  designationId: bigint("designationId", { mode: "number" }),
  departmentId: bigint("departmentId", { mode: "number" }),
  managerId: bigint("managerId", { mode: "number" }),
  hrResponsibleId: bigint("hrResponsibleId", { mode: "number" }),
  contractType: varchar("contractType", { length: 80 }).notNull(),
  startDate: date("startDate", { mode: "string" }).notNull(),
  endDate: date("endDate", { mode: "string" }),
  reference: varchar("reference", { length: 120 }),
  workLocation: varchar("workLocation", { length: 180 }),
  currencyId: bigint("currencyId", { mode: "number" }),
  baseSalary: decimal("baseSalary", { precision: 18, scale: 2, mode: "number" }).default(0),
  transportAllowance: decimal("transportAllowance", { precision: 18, scale: 2, mode: "number" }).default(0),
  housingAllowance: decimal("housingAllowance", { precision: 18, scale: 2, mode: "number" }).default(0),
  payFrequency: varchar("payFrequency", { length: 40 }),
  probationMonths: double("probationMonths"),
  probationEndDate: date("probationEndDate", { mode: "string" }),
  workSchedule: varchar("workSchedule", { length: 160 }),
  school: varchar("school", { length: 180 }),
  supervisor: varchar("supervisor", { length: 180 }),
  stipend: decimal("stipend", { precision: 18, scale: 2, mode: "number" }).default(0),
  contractAmount: decimal("contractAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  deliverables: text("deliverables"),
  generatedDocumentUrl: varchar("generatedDocumentUrl", { length: 500 }),
  signedDocumentUrl: varchar("signedDocumentUrl", { length: 500 }),
  amendmentsUrl: varchar("amendmentsUrl", { length: 500 }),
  identityDocumentUrl: varchar("identityDocumentUrl", { length: 500 }),
  diplomasUrl: varchar("diplomasUrl", { length: 500 }),
  notes: text("notes"),
  status: varchar("status", { length: 30 }).default("draft").notNull(),
  fundId: bigint("fund_id", { mode: "number" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrDocuments = mysqlTable("hr_documents", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  documentType: varchar("documentType", { length: 120 }).notNull(),
  reference: varchar("reference", { length: 160 }),
  fileUrl: varchar("fileUrl", { length: 500 }),
  note: text("note"),
  status: varchar("status", { length: 30 }).default("received").notNull(),
  templateType: varchar("templateType", { length: 80 }),
  version: int("version").default(1).notNull(),
  generatedAt: timestamp("generatedAt"),
  generatedBy: bigint("generatedBy", { mode: "number" }),
  content: text("content"),
  submittedAt: timestamp("submittedAt"),
  submittedBy: bigint("submittedBy", { mode: "number" }),
  approvedBy: bigint("approvedBy", { mode: "number" }),
  approvedAt: timestamp("approvedAt"),
  approvalComment: text("approvalComment"),
  rejectedBy: bigint("rejectedBy", { mode: "number" }),
  rejectedAt: timestamp("rejectedAt"),
  rejectionComment: text("rejectionComment"),
  signedAt: timestamp("signedAt"),
  signedBy: varchar("signedBy", { length: 255 }),
  contentHash: varchar("contentHash", { length: 64 }),
  signatureToken: varchar("signatureToken", { length: 64 }),
  signatureAlgorithm: varchar("signatureAlgorithm", { length: 40 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrExpenseRequests = mysqlTable("hr_expense_requests", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  type: varchar("type", { length: 100 }).notNull(),
  amount: decimal("amount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  requestDate: date("requestDate", { mode: "string" }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 30 }).default("pending").notNull(),
  decisionComment: text("decisionComment"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrSocialDeclarations = mysqlTable("hr_social_declarations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  period: varchar("period", { length: 30 }).notNull(),
  organism: varchar("organism", { length: 120 }).notNull(),
  baseAmount: decimal("baseAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  rate: varchar("rate", { length: 30 }),
  amount: decimal("amount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  dueDate: date("dueDate", { mode: "string" }),
  note: text("note"),
  status: varchar("status", { length: 30 }).default("prepared").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrPerformanceReviews = mysqlTable("hr_performance_reviews", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  managerId: bigint("managerId", { mode: "number" }),
  cycle: varchar("cycle", { length: 80 }).notNull(),
  score: double("score"),
  objectives: text("objectives"),
  comments: text("comments"),
  status: varchar("status", { length: 30 }).default("draft").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrTrainingSessions = mysqlTable("hr_training_sessions", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  title: varchar("title", { length: 180 }).notNull(),
  audience: varchar("audience", { length: 180 }),
  sessionDate: date("sessionDate", { mode: "string" }),
  budget: decimal("budget", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  currencyId: bigint("currencyId", { mode: "number" }),
  note: text("note"),
  status: varchar("status", { length: 30 }).default("planned").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrRecruitmentOffers = mysqlTable("hr_recruitment_offers", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  role: varchar("role", { length: 180 }).notNull(),
  departmentId: bigint("departmentId", { mode: "number" }),
  deadline: date("deadline", { mode: "string" }),
  description: text("description"),
  status: varchar("status", { length: 30 }).default("open").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrCandidates = mysqlTable("hr_candidates", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  offerId: bigint("offerId", { mode: "number" }),
  firstName: varchar("firstName", { length: 180 }).notNull(),
  lastName: varchar("lastName", { length: 180 }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 80 }),
  nationality: varchar("nationality", { length: 120 }),
  gender: varchar("gender", { length: 40 }),
  birthDate: date("birthDate", { mode: "string" }),
  currentTitle: varchar("currentTitle", { length: 180 }),
  currentEmployer: varchar("currentEmployer", { length: 180 }),
  yearsExperience: double("yearsExperience"),
  educationLevel: varchar("educationLevel", { length: 120 }),
  skills: text("skills"),
  languages: varchar("languages", { length: 500 }),
  source: varchar("source", { length: 120 }),
  cvUrl: varchar("cvUrl", { length: 500 }),
  portfolioUrl: varchar("portfolioUrl", { length: 500 }),
  linkedinUrl: varchar("linkedinUrl", { length: 500 }),
  coverLetterUrl: varchar("coverLetterUrl", { length: 500 }),
  stage: varchar("stage", { length: 50 }).default("nouveau").notNull(),
  rating: double("rating"),
  interviewDate: date("interviewDate", { mode: "string" }),
  testDate: date("testDate", { mode: "string" }),
  offerDate: date("offerDate", { mode: "string" }),
  offerAmount: decimal("offerAmount", { precision: 18, scale: 2, mode: "number" }),
  offerCurrencyId: bigint("offerCurrencyId", { mode: "number" }),
  convertedUserId: bigint("convertedUserId", { mode: "number" }),
  convertedAt: timestamp("convertedAt"),
  assignedTo: bigint("assignedTo", { mode: "number" }),
  decisionComment: text("decisionComment"),
  status: varchar("status", { length: 30 }).default("active").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// Évaluations candidat : grille de critères pondérés + score agrégé
export const hrCandidateEvaluations = mysqlTable("hr_candidate_evaluations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  candidateId: bigint("candidateId", { mode: "number" }).notNull(),
  evaluatorId: bigint("evaluatorId", { mode: "number" }),
  criteria: json("criteria"),
  totalScore: double("total_score").default(0).notNull(),
  maxScore: double("max_score").default(0).notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").onUpdateNow(),
});

export const hrPersonalDocuments = mysqlTable("hr_personal_documents", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  documentType: varchar("documentType", { length: 100 }).notNull(),
  fileName: varchar("fileName", { length: 255 }).notNull(),
  filePath: varchar("filePath", { length: 500 }).notNull(),
  fileSize: int("fileSize"),
  mimeType: varchar("mimeType", { length: 100 }),
  version: int("version").default(1).notNull(),
  notes: text("notes"),
  uploadedBy: bigint("uploadedBy", { mode: "number" }),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").onUpdateNow(),
});

export const hrTimesheets = mysqlTable("hr_timesheets", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  workDate: date("workDate", { mode: "string" }).notNull(),
  period: varchar("period", { length: 30 }),
  periodStartDate: date("periodStartDate", { mode: "string" }),
  periodEndDate: date("periodEndDate", { mode: "string" }),
  projectId: bigint("projectId", { mode: "number" }),
  project: varchar("project", { length: 180 }).notNull(),
  donor: varchar("donor", { length: 180 }),
  activity: varchar("activity", { length: 255 }),
  hours: double("hours").default(0).notNull(),
  status: varchar("status", { length: 30 }).default("submitted").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const hrEmployeeRequests = mysqlTable("hr_employee_requests", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  requestType: varchar("requestType", { length: 120 }).notNull(),
  subject: varchar("subject", { length: 180 }).notNull(),
  description: text("description"),
  requestedDate: date("requestedDate", { mode: "string" }).notNull(),
  status: varchar("status", { length: 30 }).default("pending").notNull(),
  decisionComment: text("decisionComment"),
  decidedBy: bigint("decidedBy", { mode: "number" }),
  decidedAt: timestamp("decidedAt"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const colors = mysqlTable("colors", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  colorCode: varchar("colorCode", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productAttributes = mysqlTable("productAttribute", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productAttributeValues = mysqlTable("productAttributeValue", {
  id: serial("id").primaryKey(),
  productAttributeId: bigint("productAttributeId", { mode: "number" }),
  name: varchar("name", { length: 255 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const termsAndConditions = mysqlTable("termsAndCondition", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  subject: text("subject").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const pageSizes = mysqlTable("pageSize", {
  id: serial("id").primaryKey(),
  pageSizeName: varchar("pageSizeName", { length: 255 }).notNull(),
  width: double("width").notNull(),
  height: double("height").notNull(),
  unit: varchar("unit", { length: 255 }).default("inches").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const announcements = mysqlTable("announcement", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 255 }),
  description: text("description"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const emailConfigs = mysqlTable("emailConfig", {
  id: serial("id").primaryKey(),
  emailConfigName: varchar("emailConfigName", { length: 255 }),
  emailHost: varchar("emailHost", { length: 255 }),
  emailPort: int("emailPort"),
  emailUser: varchar("emailUser", { length: 255 }),
  emailPass: varchar("emailPass", { length: 255 }),
  emailFrom: varchar("emailFrom", { length: 255 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const emails = mysqlTable("email", {
  id: serial("id").primaryKey(),
  emailConfigName: varchar("emailConfigName", { length: 255 }),
  to: varchar("to", { length: 255 }),
  subject: varchar("subject", { length: 255 }),
  body: text("body"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const manualPayments = mysqlTable("manualPayment", {
  id: serial("id").primaryKey(),
  date: datetime("date"),
  amount: decimal("amount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  paymentMethodId: bigint("paymentMethodId", { mode: "number" }),
  customerId: bigint("customerId", { mode: "number" }),
  transactionId: bigint("transactionId", { mode: "number" }),
  note: text("note"),
  paymentStatus: varchar("paymentStatus", { length: 50 }).default("pending"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const adjustInvoices = mysqlTable("adjustInvoice", {
  id: serial("id").primaryKey(),
  date: datetime("date"),
  note: text("note"),
  userId: bigint("userId", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const adjustInvoiceProducts = mysqlTable("adjustInvoiceProduct", {
  id: serial("id").primaryKey(),
  invoiceId: bigint("invoiceId", { mode: "number" }).notNull(),
  productId: bigint("productId", { mode: "number" }),
  productQuantity: double("productQuantity").default(0),
  type: varchar("type", { length: 50 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const quotes = mysqlTable("quote", {
  id: serial("id").primaryKey(),
  quoteName: varchar("quoteName", { length: 255 }),
  quoteDate: datetime("quoteDate"),
  quoteOwnerId: bigint("quoteOwnerId", { mode: "number" }),
  customerId: bigint("customerId", { mode: "number" }),
  totalAmount: decimal("totalAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  note: text("note"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const quoteProducts = mysqlTable("quoteProduct", {
  id: serial("id").primaryKey(),
  quoteId: bigint("quoteId", { mode: "number" }).notNull(),
  productId: bigint("productId", { mode: "number" }),
  productQuantity: double("productQuantity").default(0),
  productUnitSalePrice: decimal("productUnitSalePrice", { precision: 18, scale: 4, mode: "number" }).default(0),
  productFinalAmount: decimal("productFinalAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const purchaseReorderInvoices = mysqlTable("purchaseReorderInvoice", {
  id: serial("id").primaryKey(),
  reorderInvoiceId: varchar("reorderInvoiceId", { length: 50 }),
  productId: bigint("productId", { mode: "number" }),
  quantity: double("quantity").default(0),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const returnPurchaseInvoiceProducts = mysqlTable("returnPurchaseInvoiceProduct", {
  id: serial("id").primaryKey(),
  invoiceId: varchar("invoiceId", { length: 50 }).notNull(),
  productId: bigint("productId", { mode: "number" }),
  productQuantity: double("productQuantity").default(0),
  productUnitPurchasePrice: decimal("productUnitPurchasePrice", { precision: 18, scale: 4, mode: "number" }).default(0),
  productFinalAmount: decimal("productFinalAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const returnSaleInvoiceProducts = mysqlTable("returnSaleInvoiceProduct", {
  id: serial("id").primaryKey(),
  invoiceId: varchar("invoiceId", { length: 50 }).notNull(),
  productId: bigint("productId", { mode: "number" }),
  productQuantity: double("productQuantity").default(0),
  productUnitSalePrice: decimal("productUnitSalePrice", { precision: 18, scale: 4, mode: "number" }).default(0),
  productFinalAmount: decimal("productFinalAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productProductAttributeValues = mysqlTable("productProductAttributeValue", {
  id: serial("id").primaryKey(),
  productId: bigint("productId", { mode: "number" }),
  productAttributeValueId: bigint("productAttributeValueId", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const dimensionUnits = mysqlTable("dimensionUnit", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const weightUnits = mysqlTable("weightUnit", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const attachments = mysqlTable("attachment", {
  id: serial("id").primaryKey(),
  emailId: bigint("emailId", { mode: "number" }).notNull(),
  name: varchar("name", { length: 255 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const appSettings = mysqlTable("appSetting", {
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  id: serial("id").primaryKey(),
  companyName: varchar("companyName", { length: 255 }),
  dashboardType: varchar("dashboardType", { length: 255 }),
  tagLine: varchar("tagLine", { length: 255 }),
  address: varchar("address", { length: 255 }),
  phone: varchar("phone", { length: 255 }),
  email: varchar("email", { length: 255 }),
  website: varchar("website", { length: 255 }),
  footer: text("footer"),
  logo: varchar("logo", { length: 255 }),
  landlordSignature: text("landlord_signature"),
  // Identité du bailleur pour les contrats — distincte du nom de l'entreprise.
  landlordName: varchar("landlord_name", { length: 255 }),
  landlordPhone: varchar("landlord_phone", { length: 50 }),
  currencyId: bigint("currencyId", { mode: "number" }),
  payrollLockStage: varchar("payrollLockStage", { length: 20 }).default("paid").notNull(),
  isPos: varchar("isPos", { length: 10 }).default("false"),
  isDiscount: varchar("isDiscount", { length: 10 }).default("false"),
  isTax: varchar("isTax", { length: 10 }).default("false"),
  invoicePrefix: varchar("invoicePrefix", { length: 50 }).default("INV-"),
  leasePrefix: varchar("leasePrefix", { length: 50 }).default("LEASE-"),
  defaultVatRate: int("defaultVatRate").default(16),
  defaultPaymentTermDays: int("defaultPaymentTermDays").default(14),
  // Rappels automatiques (Reglages). NULL = valeur par defaut du code.
  rentReminderEnabled: tinyint("rent_reminder_enabled"),
  rentReminderOverdueDays: int("rent_reminder_overdue_days"),
  leaseExpiryNoticeDays: int("lease_expiry_notice_days"),
  rentReminderHour: int("rent_reminder_hour"),
  rentOverdueGraceDays: int("rent_overdue_grace_days"),
  // Envoi des SMS (Reglages). NULL = actif ; 0 = desactive.
  smsEnabled: tinyint("sms_enabled"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// SCRUM-146: email templates
export const emailTemplates = mysqlTable("email_templates", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 500 }).notNull(),
  body: text("body").notNull(),
  eventType: varchar("eventType", { length: 100 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// SCRUM-76: outbound system email audit trail
export const systemEmailLogs = mysqlTable("system_email_logs", {
  id: serial("id").primaryKey(),
  emailType: varchar("email_type", { length: 100 }).notNull(),
  recipient: varchar("recipient", { length: 255 }).notNull(),
  sender: varchar("sender", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 500 }).notNull(),
  status: mysqlEnum("status", ["pending", "sent", "failed", "skipped"]).default("pending").notNull(),
  relatedType: varchar("related_type", { length: 100 }),
  relatedId: varchar("related_id", { length: 100 }),
  providerMessageId: varchar("provider_message_id", { length: 255 }),
  errorMessage: varchar("error_message", { length: 1000 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Domus : outbound SMS (Twilio) audit trail — miroir de systemEmailLogs,
// avec organization_id des le depart pour le scope multi-tenant strict.
export const smsLogs = mysqlTable("sms_logs", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  smsType: varchar("sms_type", { length: 100 }).notNull(),
  recipient: varchar("recipient", { length: 50 }).notNull(),
  body: text("body"),
  status: mysqlEnum("status", ["pending", "sent", "failed", "skipped"]).default("pending").notNull(),
  relatedType: varchar("related_type", { length: 100 }),
  relatedId: varchar("related_id", { length: 100 }),
  providerMessageId: varchar("provider_message_id", { length: 255 }),
  errorMessage: varchar("error_message", { length: 1000 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// SCRUM-146: invoice templates
export const invoiceTemplates = mysqlTable("invoice_templates", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  headerText: text("headerText"),
  footerText: text("footerText"),
  showLogo: tinyint("showLogo").default(1),
  showSignature: tinyint("showSignature").default(0),
  colorScheme: varchar("colorScheme", { length: 50 }).default("brand"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// SCRUM-143: notification preferences per user
export const notificationPreferences = mysqlTable("notification_preferences", {
  id: serial("id").primaryKey(),
  userId: bigint("userId", { mode: "number" }).notNull(),
  eventKey: varchar("eventKey", { length: 50 }).notNull(),
  emailEnabled: tinyint("emailEnabled").default(1),
  inappEnabled: tinyint("inappEnabled").default(1),
});

export const products = mysqlTable("product", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  productThumbnailImage: varchar("productThumbnailImage", { length: 255 }),
  productSubCategoryId: bigint("productSubCategoryId", { mode: "number" }),
  productBrandId: bigint("productBrandId", { mode: "number" }),
  description: text("description"),
  sku: varchar("sku", { length: 255 }),
  productQuantity: double("productQuantity").default(0).notNull(),
  productSalePrice: decimal("productSalePrice", { precision: 18, scale: 4, mode: "number" }).default(0).notNull(),
  productPurchasePrice: decimal("productPurchasePrice", { precision: 18, scale: 4, mode: "number" }).default(0).notNull(),
  uomId: bigint("uomId", { mode: "number" }),
  uomValue: varchar("uomValue", { length: 255 }),
  reorderQuantity: double("reorderQuantity").default(0),
  productVatId: bigint("productVatId", { mode: "number" }),
  discountId: bigint("discountId", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productCategories = mysqlTable("productCategory", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productSubCategories = mysqlTable("productSubCategory", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  productCategoryId: bigint("productCategoryId", { mode: "number" }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productBrands = mysqlTable("productBrand", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const productVats = mysqlTable("productVat", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  percentage: double("percentage").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const uoms = mysqlTable("uom", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const manufacturers = mysqlTable("manufacturer", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const purchaseInvoiceProducts = mysqlTable("purchaseInvoiceProduct", {
  id: serial("id").primaryKey(),
  invoiceId: varchar("invoiceId", { length: 50 }).notNull(),
  productId: bigint("productId", { mode: "number" }).notNull(),
  productQuantity: double("productQuantity").default(0).notNull(),
  productUnitPurchasePrice: decimal("productUnitPurchasePrice", { precision: 18, scale: 4, mode: "number" }).default(0).notNull(),
  productFinalAmount: decimal("productFinalAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  tax: double("tax").default(0),
  taxAmount: decimal("taxAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const saleInvoices = mysqlTable("saleInvoice", {
  id: varchar("id", { length: 50 }).primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  date: datetime("date").notNull(),
  invoiceMemoNo: varchar("invoiceMemoNo", { length: 255 }),
  totalAmount: decimal("totalAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  totalTaxAmount: decimal("totalTaxAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  totalDiscountAmount: decimal("totalDiscountAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  paidAmount: decimal("paidAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  dueAmount: decimal("dueAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  profit: decimal("profit", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  customerId: bigint("customerId", { mode: "number" }),
  currencyId: bigint("currencyId", { mode: "number" }),
  userId: bigint("userId", { mode: "number" }),
  note: text("note"),
  dueDate: datetime("dueDate"),
  isHold: varchar("isHold", { length: 10 }).default("false"),
  orderStatus: varchar("orderStatus", { length: 50 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const saleInvoiceProducts = mysqlTable("saleInvoiceProduct", {
  id: serial("id").primaryKey(),
  invoiceId: varchar("invoiceId", { length: 50 }).notNull(),
  productId: bigint("productId", { mode: "number" }).notNull(),
  productQuantity: double("productQuantity").default(0).notNull(),
  productUnitSalePrice: decimal("productUnitSalePrice", { precision: 18, scale: 4, mode: "number" }).default(0).notNull(),
  productDiscount: double("productDiscount").default(0).notNull(),
  productFinalAmount: decimal("productFinalAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  tax: double("tax").default(0),
  taxAmount: decimal("taxAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const purchaseInvoices = mysqlTable("purchaseInvoice", {
  id: varchar("id", { length: 50 }).primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  date: datetime("date").notNull(),
  invoiceMemoNo: varchar("invoiceMemoNo", { length: 255 }),
  supplierMemoNo: varchar("supplierMemoNo", { length: 255 }),
  totalAmount: decimal("totalAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  totalTax: decimal("totalTax", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  paidAmount: decimal("paidAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  dueAmount: decimal("dueAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  supplierId: bigint("supplierId", { mode: "number" }),
  currencyId: bigint("currencyId", { mode: "number" }),
  note: text("note"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const returnSaleInvoices = mysqlTable("returnSaleInvoice", {
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  id: varchar("id", { length: 50 }).primaryKey(),
  date: datetime("date").notNull(),
  totalAmount: decimal("totalAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  instantReturnAmount: decimal("instantReturnAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  tax: decimal("tax", { precision: 18, scale: 2, mode: "number" }).default(0),
  note: text("note"),
  saleInvoiceId: varchar("saleInvoiceId", { length: 50 }),
  invoiceMemoNo: varchar("invoiceMemoNo", { length: 255 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const returnPurchaseInvoices = mysqlTable("returnPurchaseInvoice", {
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  id: varchar("id", { length: 50 }).primaryKey(),
  date: datetime("date").notNull(),
  totalAmount: decimal("totalAmount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  instantReturnAmount: decimal("instantReturnAmount", { precision: 18, scale: 2, mode: "number" }).default(0),
  tax: decimal("tax", { precision: 18, scale: 2, mode: "number" }).default(0),
  note: text("note"),
  purchaseInvoiceId: varchar("purchaseInvoiceId", { length: 50 }),
  invoiceMemoNo: varchar("invoiceMemoNo", { length: 255 }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const paymentSaleInvoices = mysqlTable("paymentSaleInvoice", {
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  id: serial("id").primaryKey(),
  date: datetime("date").notNull(),
  amount: decimal("amount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  saleInvoiceId: varchar("saleInvoiceId", { length: 50 }).notNull(),
  note: text("note"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const paymentPurchaseInvoices = mysqlTable("paymentPurchaseInvoice", {
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  id: serial("id").primaryKey(),
  date: datetime("date").notNull(),
  amount: decimal("amount", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  purchaseInvoiceId: varchar("purchaseInvoiceId", { length: 50 }).notNull(),
  note: text("note"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// P2 multi-tenant (Phase 0) : roles isoles par organisation. organization_id=1
// pour tous les roles historiques. L unicite du nom devient (organization_id,
// name) — chaque org peut avoir son propre « manager ». Le permission check et
// l auth resolvent par roleId (jamais par nom), donc l ajout est non destructif.
export const roles = mysqlTable(
  "role",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    status: varchar("status", { length: 255 }).default("true").notNull(),
    isSystem: tinyint("is_system").default(0).notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
  },
  (table) => ({
    orgNameUnique: unique("uq_role_org_name").on(table.organizationId, table.name),
  }),
);

export const permissions = mysqlTable("permission", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  type: varchar("type", { length: 255 }).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// P2 multi-tenant (Phase 0) : organization_id denormalise depuis le role parent
// (=1 pour l historique). Le permission check reste par roleId ; ce champ sert au
// scope/coherence et a la copie de jeu de roles a la creation d une organisation.
export const rolePermissions = mysqlTable("rolePermission", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  roleId: bigint("roleId", { mode: "number" }).notNull(),
  permissionId: bigint("permissionId", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const auditLog = mysqlTable("audit_log", {
  id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
  userId: int("user_id"),
  action: varchar("action", { length: 100 }).notNull(),
  target: varchar("target", { length: 255 }),
  ip: varchar("ip", { length: 45 }),
  userAgent: varchar("user_agent", { length: 512 }),
  metadata: json("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const passwordResetTokens = mysqlTable("password_reset_tokens", {
  id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  identityId: int("identity_id").notNull(),
  identityType: varchar("identity_type", { length: 20 }).default("user").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
});

// SCRUM-75: Messaging application for ongdngolu.org emails
export const messages = mysqlTable("messages", {
  id: serial("id").primaryKey(),
  userId: int("user_id").notNull(),
  fromEmail: varchar("from_email", { length: 255 }).notNull(),
  toEmail: varchar("to_email", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 500 }).notNull(),
  body: text("body"),
  htmlBody: text("html_body"),
  status: mysqlEnum("status", ["draft", "sent", "received", "read", "unread", "archived", "trash"]).default("received").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  messageType: mysqlEnum("message_type", ["email", "internal", "system"]).default("email").notNull(),
  relatedType: varchar("related_type", { length: 50 }),
  relatedId: int("related_id"),
  attachmentCount: int("attachment_count").default(0),
  externalMessageId: varchar("external_message_id", { length: 255 }),
  mailbox: varchar("mailbox", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// ─────────────────────────────────────────────────────────────────────────────
// SCRUM-193 — FarmOS: schéma de base pour la gestion d'élevage.
// Multi-organisation (organizationId), soft delete (isActive), timestamps.
// Espèces supportées : cow, pig, chicken, fish, goat, sheep, rabbit, duck, turkey.
// ─────────────────────────────────────────────────────────────────────────────

export const farmosAnimals = mysqlTable("farmos_animals", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  externalId: varchar("external_id", { length: 100 }),
  name: varchar("name", { length: 255 }),
  species: varchar("species", { length: 50 }).notNull(),
  race: varchar("race", { length: 100 }),
  sex: varchar("sex", { length: 10 }),
  dateOfBirth: date("date_of_birth", { mode: "string" }),
  weight: decimal("weight", { precision: 10, scale: 2 }),
  weightUnit: varchar("weight_unit", { length: 10 }).default("kg"),
  count: int("count"),
  lot: varchar("lot", { length: 100 }),
  barn: varchar("barn", { length: 100 }),
  room: varchar("room", { length: 100 }),
  buildingId: bigint("building_id", { mode: "number" }),
  boxId: bigint("box_id", { mode: "number" }),
  zoneId: bigint("zone_id", { mode: "number" }),
  type: varchar("type", { length: 50 }),
  status: varchar("status", { length: 20 }).default("healthy").notNull(),
  withdrawalUntil: date("withdrawal_until", { mode: "string" }),
  withdrawalKind: varchar("withdrawal_kind", { length: 20 }),
  motherId: varchar("mother_id", { length: 100 }),
  fatherId: varchar("father_id", { length: 100 }),
  estimatedValue: decimal("estimated_value", { precision: 12, scale: 2 }),
  lastEvent: varchar("last_event", { length: 255 }),
  // Etat reproductif (registre de reproduction porcine, etape 1).
  // reproStatus : nulliparous | mated | pregnant | lactating | empty | culled
  reproStatus: varchar("repro_status", { length: 20 }),
  reproStatusSince: date("repro_status_since", { mode: "string" }),
  bodyConditionScore: decimal("body_condition_score", { precision: 3, scale: 1 }),
  parity: int("parity"),
  // Numero de boucle d oreille (1, 2, 3...), unique par batiment, reattribue
  // au plus petit numero libre. NULL si l animal n a pas de batiment.
  tagNumber: int("tag_number"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosBoxes = mysqlTable("farmos_boxes", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  buildingId: bigint("building_id", { mode: "number" }).notNull(),
  name: varchar("name", { length: 100 }).notNull(),
  section: varchar("section", { length: 30 }),
  capacity: int("capacity"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosMedicines = mysqlTable("farmos_medicines", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  kind: varchar("kind", { length: 20 }).default("med").notNull(),
  quantity: decimal("quantity", { precision: 12, scale: 2 }).default("0").notNull(),
  unit: varchar("unit", { length: 30 }),
  minQuantity: decimal("min_quantity", { precision: 12, scale: 2 }),
  supplier: varchar("supplier", { length: 255 }),
  // Lien vers le referentiel central fournisseurs (compta). supplier reste en fallback texte legacy.
  supplierId: bigint("supplier_id", { mode: "number" }),
  expiryDate: date("expiry_date", { mode: "string" }),
  notes: text("notes"),
  species: json("species").$type<string[] | null>(),
  // Alimentation (kind=feed) : categorie daliment, prix de reference et alerte stock.
  feedType: varchar("feed_type", { length: 50 }),
  unitPrice: decimal("unit_price", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  alertEnabled: tinyint("alert_enabled").default(1).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproProjects = mysqlTable("batipro_projects", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  code: varchar("code", { length: 100 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  client: varchar("client", { length: 255 }),
  // SMS au proprietaire du chantier (migration 0313).
  ownerName: varchar("owner_name", { length: 255 }),
  ownerPhone: varchar("owner_phone", { length: 32 }),
  ownerSmsEnabled: tinyint("owner_sms_enabled").default(0).notNull(),
  ownerSmsLastProgressStep: int("owner_sms_last_progress_step").default(0).notNull(),
  ownerSmsLastQuoteAt: datetime("owner_sms_last_quote_at"),
  // Chantier affiche dans Domus comme bien "en construction" (migration 0320).
  domusVisible: tinyint("domus_visible").default(0).notNull(),
  domusPropertyId: bigint("domus_property_id", { mode: "number" }),
  // Compte reserve du chantier : sous-compte Asset "Caisse chantier ..." (migration 0353), cree a la demande.
  fundAccountId: bigint("fund_account_id", { mode: "number" }),
  manager: varchar("manager", { length: 255 }),
  status: varchar("status", { length: 40 }).default("Planifie").notNull(),
  progress: int("progress").default(0).notNull(),
  budget: decimal("budget", { precision: 14, scale: 2 }).default("0").notNull(),
  spent: decimal("spent", { precision: 14, scale: 2 }).default("0").notNull(),
  // Devise + facturation client (echeancier previsionnel forecast scope=batipro).
  currencyId: bigint("currency_id", { mode: "number" }),
  contractAmount: decimal("contract_amount", { precision: 14, scale: 2 }).default("0").notNull(),
  billedAmount: decimal("billed_amount", { precision: 14, scale: 2 }).default("0").notNull(),
  startDate: date("start_date", { mode: "string" }),
  dueDate: date("due_date", { mode: "string" }),
  location: varchar("location", { length: 255 }),
  risk: varchar("risk", { length: 30 }).default("Faible").notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproTasks = mysqlTable("batipro_tasks", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }),
  label: varchar("label", { length: 255 }).notNull(),
  owner: varchar("owner", { length: 255 }),
  status: varchar("status", { length: 40 }).default("Planifie").notNull(),
  taskDate: date("task_date", { mode: "string" }),
  priority: varchar("priority", { length: 30 }).default("Normale").notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproMaterials = mysqlTable("batipro_materials", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  unit: varchar("unit", { length: 40 }).default("unite").notNull(),
  stock: decimal("stock", { precision: 14, scale: 2 }).default("0").notNull(),
  minStock: decimal("min_stock", { precision: 14, scale: 2 }).default("0").notNull(),
  reserved: decimal("reserved", { precision: 14, scale: 2 }).default("0").notNull(),
  supplier: varchar("supplier", { length: 255 }),
  // Lien vers le referentiel central fournisseurs (compta). Le champ texte ci-dessus reste en fallback legacy.
  supplierId: bigint("supplier_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproCrews = mysqlTable("batipro_crews", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  people: int("people").default(0).notNull(),
  site: varchar("site", { length: 255 }),
  status: varchar("status", { length: 40 }).default("Disponible").notNull(),
  lead: varchar("lead", { length: 255 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproPhases = mysqlTable("batipro_phases", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  label: varchar("label", { length: 255 }).notNull(),
  position: int("position").default(0).notNull(),
  status: varchar("status", { length: 30 }).default("A_venir").notNull(),
  progress: int("progress").default(0).notNull(),
  startDate: date("start_date", { mode: "string" }),
  endDate: date("end_date", { mode: "string" }),
  plannedBudget: decimal("planned_budget", { precision: 14, scale: 2 }),
  // Devise propre a la phase (fallback implicite sur celle du chantier si null).
  currencyId: bigint("currency_id", { mode: "number" }),
  plannedDurationDays: int("planned_duration_days"),
  capMode: varchar("cap_mode", { length: 20 }).default("planning").notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproSituations = mysqlTable("batipro_situations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  number: int("number").notNull(),
  period: varchar("period", { length: 100 }),
  progress: int("progress").default(0).notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  status: varchar("status", { length: 40 }).default("En_validation").notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproChangeOrders = mysqlTable("batipro_change_orders", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  reference: varchar("reference", { length: 100 }),
  title: varchar("title", { length: 255 }).notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  delayDays: int("delay_days").default(0).notNull(),
  status: varchar("status", { length: 40 }).default("En_attente").notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const batiproSubcontractors = mysqlTable("batipro_subcontractors", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }),
  supplierId: bigint("supplier_id", { mode: "number" }),
  name: varchar("name", { length: 255 }).notNull(),
  trade: varchar("trade", { length: 255 }),
  contractAmount: decimal("contract_amount", { precision: 14, scale: 2 }).default("0").notNull(),
  // Honoraires (migration 0338) : NULL = fixe (contract_amount) ; fixed ; percent_materials.
  feeMode: varchar("fee_mode", { length: 30 }),
  feePercent: decimal("fee_percent", { precision: 5, scale: 2 }),
  feeBases: varchar("fee_bases", { length: 120 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  status: varchar("status", { length: 40 }).default("En_cours").notNull(),
  rating: decimal("rating", { precision: 3, scale: 1 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Liens publics de suivi financier d'un chantier (migration 0321). Seul le hash
// du jeton est stocke. recipient_type : 'owner' (Lot 1), 'subcontractor' (Lot 2).
export const batiproShareLinks = mysqlTable("batipro_share_links", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  recipientType: varchar("recipient_type", { length: 20 }).default("owner").notNull(),
  recipientName: varchar("recipient_name", { length: 255 }),
  recipientPhone: varchar("recipient_phone", { length: 32 }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  // Code court (10 car. a-z0-9) pour les SMS : /batipro/c/<code>. NULL = ancien lien.
  shortCode: varchar("short_code", { length: 16 }).unique(),
  // Suivi des SMS envoyes pour ce lien (migration 0339).
  smsSentAt: datetime("sms_sent_at"),
  smsSentCount: int("sms_sent_count").default(0).notNull(),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  lastViewedAt: timestamp("last_viewed_at"),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
}, (t) => ({
  projectIdx: index("idx_batipro_share_links_project").on(t.organizationId, t.projectId),
}));

// Fonds recus pour un chantier (migration 0323). Comptabilise via
// ledger.postByRules type batipro_project_funding (role debit = payment_method,
// role credit = funding_nature). Annulation douce (is_active=0 + cancelled_*),
// contre-passation tracee dans reversal_entry_id. Valeurs admises (applicatif) :
// contributor_kind owner|partner|other ; funding_nature client_advance|partner_account|equity ;
// payment_method cash|bank|mobile_money ; ledger_status posted|pending.
export const batiproProjectFunds = mysqlTable("batipro_project_funds", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  receivedAt: date("received_at", { mode: "string" }).notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }).notNull(),
  contributorKind: varchar("contributor_kind", { length: 20 }).default("owner").notNull(),
  contributorName: varchar("contributor_name", { length: 255 }),
  contributorPhone: varchar("contributor_phone", { length: 32 }),
  fundingNature: varchar("funding_nature", { length: 30 }).default("client_advance").notNull(),
  paymentMethod: varchar("payment_method", { length: 20 }).notNull(),
  reference: varchar("reference", { length: 120 }),
  notes: text("notes"),
  attachedFileKey: varchar("attached_file_key", { length: 512 }),
  attachedFileFormat: varchar("attached_file_format", { length: 10 }),
  attachedFileSize: bigint("attached_file_size", { mode: "number" }),
  ledgerEntryId: bigint("ledger_entry_id", { mode: "number" }),
  ledgerStatus: varchar("ledger_status", { length: 20 }).default("posted").notNull(),
  reversalEntryId: bigint("reversal_entry_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  cancelledAt: timestamp("cancelled_at"),
  cancelledBy: bigint("cancelled_by", { mode: "number" }),
  cancelReason: varchar("cancel_reason", { length: 255 }),
  createdBy: bigint("created_by", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
}, (t) => ({
  orgProjectActiveIdx: index("idx_batipro_project_funds_org_project_active").on(t.organizationId, t.projectId, t.isActive),
  orgCurrencyIdx: index("idx_batipro_project_funds_org_currency").on(t.organizationId, t.currencyId),
}));

// Modele architectural 3D d'un chantier (0..1 par projet). Phase 1 = saisie
// parametrique (source_type='parametric', geometrie dans les niveaux). Phase 2
// (a venir) = import d'un fichier BIM/CAO (source_type='imported', imported_file_*).
export const batiproBuildingModels = mysqlTable("batipro_building_models", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  sourceType: varchar("source_type", { length: 20 }).default("parametric").notNull(),
  name: varchar("name", { length: 255 }),
  unit: varchar("unit", { length: 10 }).default("m").notNull(),
  storeyHeight: decimal("storey_height", { precision: 6, scale: 2 }).default("2.80").notNull(),
  roofType: varchar("roof_type", { length: 20 }).default("flat").notNull(),
  importedFileKey: varchar("imported_file_key", { length: 512 }),
  importedFileFormat: varchar("imported_file_format", { length: 10 }),
  importedFileSize: bigint("imported_file_size", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Geometrie d'un niveau (unite = model.unit, plan en X/Y origine coin bas-gauche).
export type BatiproLevelGeometry = {
  rooms?: Array<{ id: string; name?: string; x: number; y: number; w: number; l: number; h?: number; floorColor?: string }>;
  walls?: Array<{ id: string; x1: number; y1: number; x2: number; y2: number; thickness: number; height: number; roomId?: string }>;
  openings?: Array<{ id: string; wallId: string; type: "door" | "window"; offset: number; width: number; height: number; sill?: number }>;
  overlayScale?: { pxPerM: number };
} | null;

// Un niveau (etage) du modele. La geometrie pieces/murs/ouvertures de l'etage
// est stockee en JSON (auto-suffisant pour le rendu 3D). level_index 0 = RDC.
export const batiproBuildingLevels = mysqlTable("batipro_building_levels", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  modelId: bigint("model_id", { mode: "number" }).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  levelIndex: int("level_index").default(0).notNull(),
  label: varchar("label", { length: 100 }),
  elevation: decimal("elevation", { precision: 8, scale: 2 }).default("0").notNull(),
  height: decimal("height", { precision: 6, scale: 2 }),
  geometry: json("geometry").$type<BatiproLevelGeometry>(),
  // Plan architecte importe PROPRE A CET ETAGE (le PDF/image du RDC n'est pas
  // celui du R+1). batiproBuildingModels.importedFileKey reste en fallback legacy
  // (modeles crees avant cette evolution, migres vers level_index=0).
  importedFileKey: varchar("imported_file_key", { length: 512 }),
  importedFileFormat: varchar("imported_file_format", { length: 10 }),
  importedFileSize: bigint("imported_file_size", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Socle documentaire BatiPro partage (devis, bons de commande, situations,
// factures) + portail sous-traitant. Un seul en-tete pour les 4 types afin de
// ne pas dupliquer numerotation/statuts/totaux. direction=inbound = soumission
// entrante d'un sous-traitant (Phase 0), outbound = document emis vers le client.
export const batiproDocuments = mysqlTable("batipro_documents", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  type: varchar("type", { length: 20 }).default("quote").notNull(),
  direction: varchar("direction", { length: 20 }).default("outbound").notNull(),
  number: varchar("number", { length: 60 }),
  status: varchar("status", { length: 40 }).default("draft").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  totalHt: decimal("total_ht", { precision: 14, scale: 2 }).default("0").notNull(),
  totalVat: decimal("total_vat", { precision: 14, scale: 2 }).default("0").notNull(),
  totalTtc: decimal("total_ttc", { precision: 14, scale: 2 }).default("0").notNull(),
  parentDocumentId: bigint("parent_document_id", { mode: "number" }),
  // Rattachement fournisseur (BC) ou sous-traitant (BC ou soumission inbound Phase 0).
  // Reutilise le referentiel central fournisseurs (meme colonne que batipro_materials.supplierId).
  supplierId: bigint("supplier_id", { mode: "number" }),
  subcontractorId: bigint("subcontractor_id", { mode: "number" }),
  submittedByName: varchar("submitted_by_name", { length: 255 }),
  submittedByCompany: varchar("submitted_by_company", { length: 255 }),
  attachedFileKey: varchar("attached_file_key", { length: 512 }),
  attachedFileFormat: varchar("attached_file_format", { length: 10 }),
  attachedFileSize: bigint("attached_file_size", { mode: "number" }),
  clientToken: varchar("client_token", { length: 80 }),
  clientTokenExpiry: timestamp("client_token_expiry"),
  notes: text("notes"),
  ledgerEntryId: bigint("ledger_entry_id", { mode: "number" }),
  // Ecriture de DECAISSEMENT (reglement fournisseur), distincte de ledgerEntryId (achat).
  paymentLedgerEntryId: bigint("payment_ledger_entry_id", { mode: "number" }),
  // Montant deja regle sur une facture (type=invoice). Suivi du solde/paiement (Phase 4).
  paidAmount: decimal("paid_amount", { precision: 14, scale: 2 }).default("0").notNull(),
  // === Multi-devise : taux fige par document (migration 0329) ===
  // 1 unite devise chantier = fxRate unites devise du document.
  fxRate: decimal("fx_rate", { precision: 18, scale: 6 }),
  fxRateDate: date("fx_rate_date", { mode: "string" }),
  // 'manual' | 'last_exchange'
  fxRateSource: varchar("fx_rate_source", { length: 16 }),
  // Contre-valeurs en devise du chantier.
  totalTtcProjectCcy: decimal("total_ttc_project_ccy", { precision: 14, scale: 2 }),
  paidAmountProjectCcy: decimal("paid_amount_project_ccy", { precision: 14, scale: 2 }).default("0").notNull(),
  issueDate: date("issue_date", { mode: "string" }),
  dueDate: date("due_date", { mode: "string" }),
  // === Bon de commande : confirmation fournisseur (migration 0231) ===
  // Accuse de reception du BC par le fournisseur. status passe sent -> confirmed.
  confirmedAt: timestamp("confirmed_at"),
  confirmedBy: bigint("confirmed_by", { mode: "number" }),
  // Numero de commande chez le fournisseur (sa propre reference).
  supplierReference: varchar("supplier_reference", { length: 120 }),
  // Date de livraison annoncee par le fournisseur a la confirmation.
  expectedDeliveryDate: date("expected_delivery_date", { mode: "string" }),
  // === Bon de commande : reception physique (migration 0231) ===
  // Decouplee de l emission : renseignee quand tout est recu (status received).
  receivedAt: timestamp("received_at"),
  receivedBy: bigint("received_by", { mode: "number" }),
  // === Depense chantier (type=expense, migration 0335) ===
  // Beneficiaire libre (nom) ou ouvrier BatiPro (batipro_workers.id).
  beneficiaryName: varchar("beneficiary_name", { length: 255 }),
  beneficiaryWorkerId: bigint("beneficiary_worker_id", { mode: "number", unsigned: true }),
  createdBy: bigint("created_by", { mode: "number", unsigned: true }),
  // Annulation (soft) : status passe a cancelled, jamais de suppression physique.
  cancelledAt: timestamp("cancelled_at"),
  cancelledBy: bigint("cancelled_by", { mode: "number", unsigned: true }),
  cancelReason: varchar("cancel_reason", { length: 500 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Valeurs admises pour batipro_documents.status quand type = expense
// (migration 0335). Contrainte applicative, status reste un varchar(40).
export const BATIPRO_EXPENSE_STATUSES = ["recorded", "paid", "cancelled"] as const;
export type BatiproExpenseStatus = (typeof BATIPRO_EXPENSE_STATUSES)[number];

// Valeurs admises pour batipro_documents.status quand type = purchase_order
// (migration 0231). status reste un varchar(40) : la contrainte est applicative.
// Cycle : draft -> sent -> confirmed -> partially_received -> received.
// cancelled est atteignable depuis tout etat sauf received.
export const BATIPRO_PURCHASE_ORDER_STATUSES = [
  "draft",
  "sent",
  "confirmed",
  "partially_received",
  "received",
  "cancelled",
] as const;
export type BatiproPurchaseOrderStatus = (typeof BATIPRO_PURCHASE_ORDER_STATUSES)[number];

export const batiproDocumentLines = mysqlTable("batipro_document_lines", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  documentId: bigint("document_id", { mode: "number" }).notNull(),
  position: int("position").default(0).notNull(),
  designation: varchar("designation", { length: 500 }).notNull(),
  quantity: decimal("quantity", { precision: 14, scale: 3 }).default("0").notNull(),
  unitPrice: decimal("unit_price", { precision: 14, scale: 2 }).default("0").notNull(),
  vatRate: decimal("vat_rate", { precision: 6, scale: 2 }).default("0").notNull(),
  lineHt: decimal("line_ht", { precision: 14, scale: 2 }).default("0").notNull(),
  lineTtc: decimal("line_ttc", { precision: 14, scale: 2 }).default("0").notNull(),
  phaseId: bigint("phase_id", { mode: "number" }),
  // Lien optionnel vers un materiau suivi en stock (batipro_materials). NULL pour
  // les lignes non-materiel (main d'oeuvre, prestations = designation texte libre).
  // Une ligne de BC avec material_id genere un mouvement de reception a l'emission.
  materialId: bigint("material_id", { mode: "number" }),
  // Type de ligne (migration 0333) : 'material' = article de stock, 'service' =
  // depense sans stock (main d oeuvre, manutention, honoraires, transport, facture).
  // Seul 'material' cree/rattache un batipro_materials.
  lineType: varchar("line_type", { length: 20 }).default("material").notNull(),
  serviceCategory: varchar("service_category", { length: 30 }),
  // Note libre de la ligne : dates, taux, n de facture (hors designation).
  lineNote: varchar("line_note", { length: 500 }),
  // Devise PROPRE a la ligne (migration 0232). Nullable, sans FK physique (pattern
  // batipro). NULL = la ligne herite de la devise du document
  // (batipro_documents.currency_id), qui reste la devise principale et pre-remplit
  // les nouvelles lignes. Un document peut donc melanger plusieurs devises : les
  // totaux ventilas par devise vivent dans batipro_document_totals.
  currencyId: bigint("currency_id", { mode: "number" }),
  // % d'avancement CUMULE de la ligne (situations de travaux, Phase 3). NULL sur
  // les lignes de devis/BC/factures. Le montant de la periode se deduit du delta
  // par rapport a la situation precedente cote service.
  progressPct: decimal("progress_pct", { precision: 6, scale: 2 }),
  // Quantite deja receptionnee sur cette ligne de BC (migration 0231). CACHE
  // denormalise pour eviter un agregat a chaque lecture : la source de verite
  // reste SUM(batipro_stock_movements.quantity) filtre sur movement_type =
  // reception pour ce document + ce materiau. received_quantity < quantity =>
  // document partially_received ; egalite sur toutes les lignes => received.
  receivedQuantity: decimal("received_quantity", { precision: 14, scale: 3 }).default("0").notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Totaux d un document VENTILES PAR DEVISE (migration 0232). Un document dont les
// lignes portent plusieurs devises produit une ligne de totaux par devise ; un
// document mono devise en produit une seule. Unicite (document_id, currency_id)
// garantie par l index `batipro_document_totals_doc_currency_uq` cote DB.
// ledgerEntryId : ecriture comptable propre a cette devise (nullable tant que le
// document n est pas comptabilise). Pas de FK stricte (pattern batipro).
export const batiproDocumentTotals = mysqlTable("batipro_document_totals", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  documentId: bigint("document_id", { mode: "number" }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }).notNull(),
  totalHt: decimal("total_ht", { precision: 14, scale: 2 }).default("0").notNull(),
  totalVat: decimal("total_vat", { precision: 14, scale: 2 }).default("0").notNull(),
  totalTtc: decimal("total_ttc", { precision: 14, scale: 2 }).default("0").notNull(),
  paidAmount: decimal("paid_amount", { precision: 14, scale: 2 }).default("0").notNull(),
  ledgerEntryId: bigint("ledger_entry_id", { mode: "number" }),
  // Taux par devise (migration 0336) : 1 unite devise chantier = fxRate unites
  // de currencyId. Sert a convertir la part d'un devis/facture multi-devise.
  fxRate: decimal("fx_rate", { precision: 18, scale: 6 }),
  fxRateDate: date("fx_rate_date", { mode: "string" }),
  fxRateSource: varchar("fx_rate_source", { length: 16 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Grand livre des mouvements de stock materiaux PAR CHANTIER (inspire de
// journal_entry_lines). Le stock d'un materiau sur un projet = SUM(reception)
// - SUM(consumption) +/- SUM(adjustment) filtre sur project_id + material_id ;
// jamais une valeur ecrasee en dur. batipro_materials reste le catalogue global.
// movement_type : reception (auto a l'emission d'un BC) / consumption (declaree
// a la main, rattachee a une phase) / adjustment. quantity toujours positive :
// le signe est porte par movement_type. Pas de FK stricte (pattern batipro).
export const batiproStockMovements = mysqlTable("batipro_stock_movements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  // NULL = mouvement de stock general (sans chantier).
  projectId: bigint("project_id", { mode: "number" }),
  materialId: bigint("material_id", { mode: "number" }).notNull(),
  // Origine du mouvement : document (BC) a l'origine d'une reception. NULL pour
  // une consommation ou un ajustement manuel.
  documentId: bigint("document_id", { mode: "number" }),
  // Phase du planning (batipro_phases) rattachee au mouvement. Utilise pour les
  // consommations (savoir combien telle phase a consomme de tel materiau).
  phaseId: bigint("phase_id", { mode: "number" }),
  movementType: varchar("movement_type", { length: 20 }).default("reception").notNull(),
  quantity: decimal("quantity", { precision: 14, scale: 3 }).default("0").notNull(),
  note: text("note"),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Lien a token opaque partage a un sous-traitant (sans compte) pour soumettre
// ses documents sur un chantier. Multi-usage jusqu'a expiration (le sous-traitant
// peut deposer plusieurs documents). subcontractorId present = lien nominatif.
export const batiproSubcontractorLinks = mysqlTable("batipro_subcontractor_links", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  subcontractorId: bigint("subcontractor_id", { mode: "number" }),
  token: varchar("token", { length: 80 }).notNull(),
  expiry: timestamp("expiry"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Compteur de numerotation sequentielle par (org, type, annee). Incremente sous
// verrou (SELECT ... FOR UPDATE) en transaction pour garantir des numeros sans
// trou ni doublon (DEV-2026-0001, FAC-2026-0001, ...).
export const batiproDocumentCounters = mysqlTable("batipro_document_counters", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  type: varchar("type", { length: 20 }).notNull(),
  year: int("year").notNull(),
  lastNumber: int("last_number").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Photos et rapports de chantier. kind=site pour les photos terrain, kind=
// source_document pour un scan OCR rattache plus tard a un document (devis/BC)
// via linkedDocumentId. Fichiers stockes sur MinIO (fileKey / thumbnailKey).
export const batiproSitePhotos = mysqlTable("batipro_site_photos", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  taskId: bigint("task_id", { mode: "number" }),
  // Rattachement optionnel a un etage (batipro_building_levels) pour distinguer
  // les photos de construction reelle par niveau, en plus du project_id/task_id
  // generaux deja existants.
  levelId: bigint("level_id", { mode: "number" }),
  fileKey: varchar("file_key", { length: 512 }).notNull(),
  fileFormat: varchar("file_format", { length: 10 }),
  fileSize: bigint("file_size", { mode: "number" }),
  thumbnailKey: varchar("thumbnail_key", { length: 512 }),
  caption: varchar("caption", { length: 255 }),
  takenAt: timestamp("taken_at").defaultNow().notNull(),
  uploadedBy: bigint("uploaded_by", { mode: "number" }),
  kind: varchar("kind", { length: 20 }).default("site").notNull(),
  linkedDocumentId: bigint("linked_document_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// BatiPro : ouvriers nominatifs (pointage/presence). Devise via currency_id (table currency).
// Pas de contrainte FK stricte (meme pattern que les autres tables batipro), seulement des index.
export const batiproWorkers = mysqlTable("batipro_workers", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  crewId: bigint("crew_id", { mode: "number" }),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  role: varchar("role", { length: 120 }),
  phone: varchar("phone", { length: 40 }),
  dailyRate: decimal("daily_rate", { precision: 14, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// BatiPro : pointage/presence journalier des ouvriers sur un chantier.
export const batiproAttendance = mysqlTable("batipro_attendance", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }).notNull(),
  workerId: bigint("worker_id", { mode: "number" }).notNull(),
  crewId: bigint("crew_id", { mode: "number" }),
  attendanceDate: date("attendance_date", { mode: "string" }).notNull(),
  status: varchar("status", { length: 20 }).default("present").notNull(),
  hours: decimal("hours", { precision: 5, scale: 2 }),
  notes: varchar("notes", { length: 255 }),
  recordedBy: bigint("recorded_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// BatiPro : notifications in-app recalculees a la lecture (pas de cron).
// type : task_overdue / invoice_pending / budget_exceeded.
// severity : info / warning / critical. entityType : task / document / project.
// isRead pour le badge, isActive pour le soft dismiss.
export const batiproNotifications = mysqlTable("batipro_notifications", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  projectId: bigint("project_id", { mode: "number" }),
  type: varchar("type", { length: 40 }).notNull(),
  severity: varchar("severity", { length: 20 }).default("info").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  message: varchar("message", { length: 500 }).notNull(),
  entityType: varchar("entity_type", { length: 40 }),
  entityId: bigint("entity_id", { mode: "number" }),
  isRead: tinyint("is_read").default(0).notNull(),
  readAt: timestamp("read_at"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosDiseases = mysqlTable("farmos_diseases", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }),
  species: varchar("species", { length: 50 }).notNull(),
  nameFr: varchar("name_fr", { length: 255 }).notNull(),
  nameEn: varchar("name_en", { length: 255 }),
  contagious: tinyint("contagious").default(0).notNull(),
  severityDefault: varchar("severity_default", { length: 20 }),
  commonRoute: varchar("common_route", { length: 50 }),
  urgencyLevel: varchar("urgency_level", { length: 20 }),
  symptoms: text("symptoms"),
  prevention: text("prevention"),
  vaccineAvailable: tinyint("vaccine_available").default(0).notNull(),
  mortalityRisk: varchar("mortality_risk", { length: 20 }),
  recommendedProtocol: text("recommended_protocol"),
  recommendedProducts: text("recommended_products"),
  recommendedProductsSourceUrl: varchar("recommended_products_source_url", { length: 500 }),
  possibleCauses: text("possible_causes"),
  recommendedExams: text("recommended_exams"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosDiseaseMedicines = mysqlTable("farmos_disease_medicines", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).notNull(),
  diseaseId: bigint("disease_id", { mode: "number" }).notNull(),
  medicineId: bigint("medicine_id", { mode: "number" }).notNull(),
  role: varchar("role", { length: 20 }).default("treatment").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const farmosTreatments = mysqlTable("farmos_treatments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  medicineId: bigint("medicine_id", { mode: "number" }),
  diseaseId: bigint("disease_id", { mode: "number" }).notNull(),
  medicineName: varchar("medicine_name", { length: 255 }),
  dosage: varchar("dosage", { length: 255 }),
  route: varchar("route", { length: 50 }),
  startDate: date("start_date", { mode: "string" }),
  endDate: date("end_date", { mode: "string" }),
  vet: varchar("vet", { length: 255 }),
  withdrawalMeatDays: int("withdrawal_meat_days"),
  withdrawalMilkHours: int("withdrawal_milk_hours"),
  withdrawalEggsDays: int("withdrawal_eggs_days"),
  status: varchar("status", { length: 20 }).default("running").notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosSales = mysqlTable("farmos_sales", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }),
  species: varchar("species", { length: 50 }),
  productType: varchar("product_type", { length: 50 }),
  quantity: decimal("quantity", { precision: 12, scale: 2 }).notNull(),
  unit: varchar("unit", { length: 30 }),
  unitPrice: decimal("unit_price", { precision: 15, scale: 2 }),
  totalAmount: decimal("total_amount", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  buyer: varchar("buyer", { length: 255 }),
  saleDate: date("sale_date", { mode: "string" }).notNull(),
  transactionId: bigint("transaction_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosPriceList = mysqlTable("farmos_price_list", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  saleSource: varchar("sale_source", { length: 30 }).default("production").notNull(),
  species: varchar("species", { length: 50 }),
  productType: varchar("product_type", { length: 50 }).notNull(),
  unit: varchar("unit", { length: 30 }),
  unitPrice: decimal("unit_price", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosExpenses = mysqlTable("farmos_expenses", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  category: varchar("category", { length: 50 }).notNull(),
  description: varchar("description", { length: 500 }),
  quantity: decimal("quantity", { precision: 12, scale: 2 }),
  unit: varchar("unit", { length: 30 }),
  amount: decimal("amount", { precision: 15, scale: 2 }).notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  supplier: varchar("supplier", { length: 255 }),
  expenseDate: date("expense_date", { mode: "string" }).notNull(),
  transactionId: bigint("transaction_id", { mode: "number" }),
  relatedAnimalId: bigint("related_animal_id", { mode: "number" }),
  relatedMedicineId: bigint("related_medicine_id", { mode: "number" }),
  projectId: bigint("project_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosVaccinations = mysqlTable("farmos_vaccinations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  species: varchar("species", { length: 50 }).notNull(),
  vaccine: varchar("vaccine", { length: 255 }).notNull(),
  target: varchar("target", { length: 255 }),
  animalCount: int("animal_count"),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  status: varchar("status", { length: 20 }).default("scheduled").notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosWorkLogs = mysqlTable("farmos_work_logs", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  workDate: date("work_date", { mode: "string" }).notNull(),
  hours: decimal("hours", { precision: 5, scale: 2 }),
  notes: text("notes"),
  tasks: json("tasks").$type<Array<{ task: string; durationMinutes?: number; lot?: string; animalId?: number; notes?: string }> | null>(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Taches assignees a l'equipe (COMP-P1-010) — distinct de farmosWorkLogs.
export const farmosTasks = mysqlTable("farmos_tasks", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 20 }).default("todo").notNull(),
  priority: varchar("priority", { length: 20 }).default("medium").notNull(),
  assignedUserId: bigint("assigned_user_id", { mode: "number" }),
  dueDate: date("due_date", { mode: "string" }),
  animalId: bigint("animal_id", { mode: "number" }),
  lot: varchar("lot", { length: 255 }),
  buildingId: bigint("building_id", { mode: "number" }),
  zoneId: bigint("zone_id", { mode: "number" }),
  photoUrl: text("photo_url"),
  doneAt: timestamp("done_at"),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Notes terrain geolocalisees (COMP-P1-009).
export const farmosFieldNotes = mysqlTable("farmos_field_notes", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  note: text("note").notNull(),
  latitude: decimal("latitude", { precision: 10, scale: 7 }),
  longitude: decimal("longitude", { precision: 10, scale: 7 }),
  accuracy: decimal("accuracy", { precision: 8, scale: 2 }),
  zoneId: bigint("zone_id", { mode: "number" }),
  lot: varchar("lot", { length: 255 }),
  photoUrl: text("photo_url"),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Rapports personnalises sauvegardes (COMP-P2-017).
export const farmosSavedReports = mysqlTable("farmos_saved_reports", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  baseType: varchar("base_type", { length: 40 }).notNull(),
  config: json("config").$type<{ columns?: string[]; filters?: Record<string, unknown> } | null>(),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosVetExams = mysqlTable("farmos_vet_exams", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }),
  species: varchar("species", { length: 50 }),
  vet: varchar("vet", { length: 255 }),
  vetUserId: bigint("vet_user_id", { mode: "number" }),
  examDate: date("exam_date", { mode: "string" }).notNull(),
  examType: varchar("exam_type", { length: 50 }),
  reason: varchar("reason", { length: 500 }),
  anamnesis: text("anamnesis"),
  clinicalExam: text("clinical_exam"),
  differentialDiagnosis: text("differential_diagnosis"),
  protocol: text("protocol"),
  temperature: decimal("temperature", { precision: 5, scale: 2 }),
  weight: decimal("weight", { precision: 10, scale: 2 }),
  diagnosis: text("diagnosis"),
  labTests: text("lab_tests"),
  labResults: text("lab_results"),
  recommendation: text("recommendation"),
  followup: text("followup"),
  notes: text("notes"),
  signature: mediumtext("signature"),
  signedAt: timestamp("signed_at"),
  signedBy: varchar("signed_by", { length: 255 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosVetPrescriptions = mysqlTable("farmos_vet_prescriptions", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  examId: bigint("exam_id", { mode: "number" }).notNull(),
  medicineId: bigint("medicine_id", { mode: "number" }),
  medicineName: varchar("medicine_name", { length: 255 }),
  dosage: varchar("dosage", { length: 255 }),
  frequency: varchar("frequency", { length: 255 }),
  duration: varchar("duration", { length: 255 }),
  route: varchar("route", { length: 50 }),
  withdrawalMeatDays: int("withdrawal_meat_days"),
  withdrawalMilkHours: int("withdrawal_milk_hours"),
  withdrawalEggsDays: int("withdrawal_eggs_days"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const farmosMortalityEvents = mysqlTable("farmos_mortality_events", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }),
  species: varchar("species", { length: 50 }).notNull(),
  eventDate: date("event_date", { mode: "string" }).notNull(),
  count: int("count").default(1).notNull(),
  cause: varchar("cause", { length: 255 }),
  necropsyRequested: tinyint("necropsy_requested").default(0).notNull(),
  eventTime: varchar("event_time", { length: 8 }),
  barn: varchar("barn", { length: 100 }),
  lot: varchar("lot", { length: 100 }),
  confirmedCause: varchar("confirmed_cause", { length: 255 }),
  relatedDiseaseId: bigint("related_disease_id", { mode: "number" }),
  preDeathSymptoms: text("pre_death_symptoms"),
  vetConsulted: varchar("vet_consulted", { length: 255 }),
  estimatedLoss: decimal("estimated_loss", { precision: 12, scale: 2 }),
  necropsyDone: tinyint("necropsy_done").default(0).notNull(),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Ajustement manuel d un lot existant (farmosAnimals.count > 1) : achat de
// porcelets externes integres a un lot deja en cheptel, transfert entre lots,
// correction d inventaire. Distinct de createOffspringAnimals (nouveau lot a
// la mise bas) et de createMortalityEvent (deces, deja trace ailleurs).
// delta positif = ajout, negatif = retrait. countBefore/countAfter = snapshot
// d audit au moment de l ajustement, independant de l etat courant de l animal.
export const farmosBatchAdjustments = mysqlTable("farmos_batch_adjustments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  adjustmentDate: date("adjustment_date", { mode: "string" }).notNull(),
  delta: int("delta").notNull(),
  reason: varchar("reason", { length: 100 }).notNull(),
  // Lie les 2 lignes (transfer_out / transfer_in) generees par un transfert
  // atomique entre lots (POST /farmos/batch-transfers). Null pour un ajustement
  // simple (achat, correction, etc.). Migration 0236.
  transferGroupId: varchar("transfer_group_id", { length: 64 }),
  notes: text("notes"),
  countBefore: int("count_before").notNull(),
  countAfter: int("count_after").notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Historique des changements de statut sante individuel d un animal (sain /
// malade / quarantaine / etc.). Distinct de farmosBatchAdjustments (mouvements
// de COUNT sur un lot) : ici on trace le STATUT sante, avec cause/note
// optionnels a la saisie (utilises notamment pour sick/quarantine).
export const farmosAnimalStatusHistory = mysqlTable("farmos_animal_status_history", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  // NULL = changement de statut sante (comportement historique, previous/newStatus
  // portent le statut). Renseigne = changement d'un autre champ (nom, race, lot,
  // batiment, valeur estimee...), previous/newStatus reutilisees comme valeur texte libre.
  fieldName: varchar("field_name", { length: 40 }),
  previousStatus: varchar("previous_status", { length: 255 }),
  newStatus: varchar("new_status", { length: 255 }),
  cause: varchar("cause", { length: 255 }),
  // Episode de sante (migration 0251) : maladie liee (FK logique vers
  // farmos_diseases), date de resolution (NULL = episode encore ouvert) et
  // auteur de la cloture. Renseignes uniquement pour field_name NULL et
  // new_status sick/quarantine.
  diseaseId: bigint("disease_id", { mode: "number" }),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: bigint("resolved_by", { mode: "number" }),
  note: text("note"),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Observations de suivi rattachees a un episode de sante ouvert (migration 0252).
// statusHistoryId = FK logique vers la ligne d ouverture de l episode dans
// farmos_animal_status_history. severityTrend : stable / improving / worsening,
// valide cote DTO et non en base.
export const farmosAnimalHealthObservations = mysqlTable("farmos_animal_health_observations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  statusHistoryId: bigint("status_history_id", { mode: "number" }).notNull(),
  observedAt: date("observed_at", { mode: "string" }).notNull(),
  note: text("note").notNull(),
  severityTrend: varchar("severity_trend", { length: 20 }),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosAiInsights = mysqlTable("farmos_ai_insights", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  kind: varchar("kind", { length: 50 }).notNull(),
  icon: varchar("icon", { length: 50 }),
  confidence: int("confidence"),
  textFr: text("text_fr").notNull(),
  textEn: text("text_en"),
  actionLabelFr: varchar("action_label_fr", { length: 255 }),
  actionLabelEn: varchar("action_label_en", { length: 255 }),
  actionTarget: varchar("action_target", { length: 50 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosFeedForecasts = mysqlTable("farmos_feed_forecasts", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  species: varchar("species", { length: 50 }).notNull(),
  item: varchar("item", { length: 255 }).notNull(),
  neededKg: decimal("needed_kg", { precision: 12, scale: 2 }).default("0").notNull(),
  horizonDays: int("horizon_days").default(14).notNull(),
  confidence: int("confidence"),
  urgent: tinyint("urgent").default(0).notNull(),
  source: varchar("source", { length: 50 }).default("ai"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosAnimalPhotos = mysqlTable("farmos_animal_photos", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  filename: varchar("filename", { length: 255 }),
  contentType: varchar("content_type", { length: 100 }),
  sizeBytes: int("size_bytes"),
  dataUrl: text("data_url").notNull(),
  uploadedBy: bigint("uploaded_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const farmosDocuments = mysqlTable("farmos_documents", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }),
  examId: bigint("exam_id", { mode: "number" }),
  docType: varchar("doc_type", { length: 50 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  filename: varchar("filename", { length: 255 }),
  contentType: varchar("content_type", { length: 100 }),
  sizeBytes: int("size_bytes"),
  dataUrl: mediumtext("data_url").notNull(),
  issuedDate: date("issued_date", { mode: "string" }),
  notes: text("notes"),
  uploadedBy: bigint("uploaded_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const farmosFarms = mysqlTable("farmos_farms", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  location: varchar("location", { length: 255 }),
  hectares: decimal("hectares", { precision: 8, scale: 2 }),
  status: varchar("status", { length: 30 }).default("active").notNull(),
  description: text("description"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosZones = mysqlTable("farmos_zones", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  farmId: bigint("farm_id", { mode: "number" }),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosBuildings = mysqlTable("farmos_buildings", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  zoneId: bigint("zone_id", { mode: "number" }),
  name: varchar("name", { length: 255 }).notNull(),
  species: varchar("species", { length: 50 }),
  type: varchar("type", { length: 50 }),
  buildingKind: varchar("building_kind", { length: 50 }),
  capacity: int("capacity"),
  posX: decimal("pos_x", { precision: 6, scale: 2 }),
  posY: decimal("pos_y", { precision: 6, scale: 2 }),
  temperature: decimal("temperature", { precision: 5, scale: 2 }),
  humidity: decimal("humidity", { precision: 5, scale: 2 }),
  manager: varchar("manager", { length: 255 }),
  hygieneStatus: varchar("hygiene_status", { length: 30 }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosLandFeatures = mysqlTable("farmos_land_features", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  zoneId: bigint("zone_id", { mode: "number" }),
  type: varchar("type", { length: 30 }).notNull(),
  label: varchar("label", { length: 255 }),
  posX: decimal("pos_x", { precision: 6, scale: 2 }).default("0").notNull(),
  posY: decimal("pos_y", { precision: 6, scale: 2 }).default("0").notNull(),
  width: decimal("width", { precision: 6, scale: 2 }),
  height: decimal("height", { precision: 6, scale: 2 }),
  meta: json("meta"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosLookups = mysqlTable("farmos_lookups", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  category: varchar("category", { length: 50 }).notNull(),
  scopeKey: varchar("scope_key", { length: 50 }),
  valueFr: varchar("value_fr", { length: 255 }).notNull(),
  valueEn: varchar("value_en", { length: 255 }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosProductionLogs = mysqlTable("farmos_production_logs", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }),
  buildingId: bigint("building_id", { mode: "number" }),
  species: varchar("species", { length: 50 }).notNull(),
  productType: varchar("product_type", { length: 20 }).notNull(),
  logDate: date("log_date", { mode: "string" }).notNull(),
  period: varchar("period", { length: 10 }),
  quantity: decimal("quantity", { precision: 12, scale: 2 }).notNull(),
  unit: varchar("unit", { length: 20 }),
  quality: json("quality"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosWeighings = mysqlTable("farmos_weighings", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  weighDate: date("weigh_date", { mode: "string" }).notNull(),
  weight: decimal("weight", { precision: 10, scale: 2 }).notNull(),
  weightUnit: varchar("weight_unit", { length: 10 }).default("kg"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const farmosReproductionEvents = mysqlTable("farmos_reproduction_events", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  animalId: bigint("animal_id", { mode: "number" }).notNull(),
  eventType: varchar("event_type", { length: 50 }).notNull(),
  eventDate: date("event_date", { mode: "string" }).notNull(),
  partnerExternalId: varchar("partner_external_id", { length: 100 }),
  expectedDueDate: date("expected_due_date", { mode: "string" }),
  offspringCount: int("offspring_count"),
  outcome: varchar("outcome", { length: 50 }),
  notes: text("notes"),
  // Saillie / IA — soit une paillette de la banque, soit un mâle du troupeau.
  breedingType: varchar("breeding_type", { length: 20 }).default("unknown").notNull(), // ai | natural | unknown
  sireStrawId: bigint("sire_straw_id", { mode: "number" }),
  sireAnimalId: bigint("sire_animal_id", { mode: "number" }),
  // Indicateurs de portee / sevrage (COMP-P2-007). offspringCount = nes vivants.
  stillbornCount: int("stillborn_count"),
  mummifiedCount: int("mummified_count"),
  avgBirthWeight: decimal("avg_birth_weight", { precision: 7, scale: 2 }),
  birthDifficulty: varchar("birth_difficulty", { length: 20 }),
  weanedCount: int("weaned_count"),
  weaningDate: date("weaning_date", { mode: "string" }),
  // Rattachement au cycle de reproduction (farmos_repro_cycles.id).
  cycleId: bigint("cycle_id", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// ─── Cycles de reproduction (registre truies) ───────────────────────────
// Un cycle = une truie, de la saillie au sevrage. Pas de FK physique
// (cohérent avec le reste des tables farmos_*).
export const farmosReproCycles = mysqlTable("farmos_repro_cycles", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  sowId: bigint("sow_id", { mode: "number" }).notNull(),
  cycleNumber: int("cycle_number"),
  matingDate: date("mating_date", { mode: "string" }),
  sireAnimalId: bigint("sire_animal_id", { mode: "number" }),
  sireStrawId: bigint("sire_straw_id", { mode: "number" }),
  breedingType: varchar("breeding_type", { length: 20 }), // natural | insemination
  expectedDiagnosisDate: date("expected_diagnosis_date", { mode: "string" }),
  diagnosisDate: date("diagnosis_date", { mode: "string" }),
  diagnosisResult: varchar("diagnosis_result", { length: 20 }), // pregnant | empty | doubtful
  expectedFarrowingDate: date("expected_farrowing_date", { mode: "string" }),
  farrowingDate: date("farrowing_date", { mode: "string" }),
  expectedWeaningDate: date("expected_weaning_date", { mode: "string" }),
  weaningDate: date("weaning_date", { mode: "string" }),
  // in_progress | farrowed | weaned | aborted | not_pregnant | culled
  outcome: varchar("outcome", { length: 20 }).default("in_progress"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
});

// ─── Banque de semence (insémination artificielle) ──────────────────────
// Une ligne = une référence de paillette détenue par l'organisation.
// `strawsRemaining` est décrémenté à chaque event repro de type "ai".
export const farmosSemenStraws = mysqlTable("farmos_semen_straws", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),

  // Identification
  code: varchar("code", { length: 100 }).notNull(),
  sireName: varchar("sire_name", { length: 255 }).notNull(),
  sireRegistration: varchar("sire_registration", { length: 100 }),
  // Lien optionnel vers un animal male existant du cheptel (fiche reelle) ;
  // sireName reste la source de verite affichee/editable meme sans lien.
  sireAnimalId: bigint("sire_animal_id", { mode: "number" }),
  species: varchar("species", { length: 50 }).notNull(), // cow | pig | goat | sheep

  // Origine
  breed: varchar("breed", { length: 100 }),
  country: varchar("country", { length: 100 }),
  region: varchar("region", { length: 100 }),
  supplierId: bigint("supplier_id", { mode: "number" }),
  collectionCenter: varchar("collection_center", { length: 255 }),
  collectionDate: date("collection_date", { mode: "string" }),

  // Qualité / lot
  batchNumber: varchar("batch_number", { length: 100 }),
  motilityPct: int("motility_pct"),
  concentrationMillionPerMl: int("concentration_million_per_ml"),
  strawsPerDose: int("straws_per_dose").default(1),

  // Traits génétiques (JSON libre)
  geneticTraits: json("genetic_traits"),
  notes: text("notes"),

  // Stock
  strawsTotal: int("straws_total").notNull(),
  strawsRemaining: int("straws_remaining").notNull(),
  tankLocation: varchar("tank_location", { length: 100 }),
  pricePerDose: decimal("price_per_dose", { precision: 12, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),

  status: varchar("status", { length: 20 }).default("active").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// RBAC par espece (Phase 2) : affecte un utilisateur a une ou plusieurs especes
// FarmOS. N IMPORTE QUEL user (employe, veterinaire, superviseur...) peut etre
// limite a 1..N especes, INDEPENDAMMENT du role et du poste : le role dit ce
// qu il peut faire, l espece sur quoi. Les roles transverses
// (DG/Directeur/admin/super_owner) ignorent ce filtre (portee = toutes especes).
// Une espece = varchar, coherent avec farmos_animals.species. unique (user_id, species).
export const farmosSpeciesAssignments = mysqlTable("farmos_species_assignments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  species: varchar("species", { length: 50 }).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Lots dachat daliment rattaches a un item farmos_medicines (kind=feed).
export const farmosFeedLots = mysqlTable("farmos_feed_lots", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  medicineId: bigint("medicine_id", { mode: "number" }).notNull(),
  lotCode: varchar("lot_code", { length: 100 }),
  supplier: varchar("supplier", { length: 255 }),
  supplierId: bigint("supplier_id", { mode: "number" }),
  receivedDate: date("received_date", { mode: "string" }).notNull(),
  expiryDate: date("expiry_date", { mode: "string" }),
  quantityIn: decimal("quantity_in", { precision: 12, scale: 2 }).notNull(),
  quantityRemaining: decimal("quantity_remaining", { precision: 12, scale: 2 }).notNull(),
  unit: varchar("unit", { length: 30 }),
  unitCost: decimal("unit_cost", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  expenseId: bigint("expense_id", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Mouvements de stock aliment : in / out / adjust / loss.
export const farmosFeedMovements = mysqlTable("farmos_feed_movements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  medicineId: bigint("medicine_id", { mode: "number" }).notNull(),
  feedLotId: bigint("feed_lot_id", { mode: "number" }),
  movementType: varchar("movement_type", { length: 20 }).notNull(),
  movementDate: date("movement_date", { mode: "string" }).notNull(),
  quantity: decimal("quantity", { precision: 12, scale: 2 }).notNull(),
  unit: varchar("unit", { length: 30 }),
  unitCost: decimal("unit_cost", { precision: 15, scale: 2 }),
  totalCost: decimal("total_cost", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  buildingId: bigint("building_id", { mode: "number" }),
  boxId: bigint("box_id", { mode: "number" }),
  animalId: bigint("animal_id", { mode: "number" }),
  lot: varchar("lot", { length: 255 }),
  species: varchar("species", { length: 50 }),
  animalCount: int("animal_count"),
  rationPerAnimal: decimal("ration_per_animal", { precision: 10, scale: 3 }),
  expenseId: bigint("expense_id", { mode: "number" }),
  recordedBy: bigint("recorded_by", { mode: "number" }),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Catalogue des types doperation zootechnique. species NULL = toutes especes.
export const farmosOperationTypes = mysqlTable("farmos_operation_types", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  code: varchar("code", { length: 50 }).notNull(),
  labelFr: varchar("label_fr", { length: 255 }),
  labelEn: varchar("label_en", { length: 255 }),
  species: json("species").$type<string[] | null>(),
  defaultUnit: varchar("default_unit", { length: 30 }),
  requiresWithdrawal: tinyint("requires_withdrawal").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Journal des operations zootechniques realisees. operation_code denormalise.
export const farmosAnimalOperations = mysqlTable("farmos_animal_operations", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  operationTypeId: bigint("operation_type_id", { mode: "number" }),
  operationCode: varchar("operation_code", { length: 50 }).notNull(),
  animalId: bigint("animal_id", { mode: "number" }),
  lot: varchar("lot", { length: 255 }),
  buildingId: bigint("building_id", { mode: "number" }),
  boxId: bigint("box_id", { mode: "number" }),
  species: varchar("species", { length: 50 }),
  animalCount: int("animal_count").default(1).notNull(),
  operationDate: date("operation_date", { mode: "string" }).notNull(),
  performedBy: bigint("performed_by", { mode: "number" }),
  performedByName: varchar("performed_by_name", { length: 255 }),
  result: varchar("result", { length: 50 }),
  quantity: decimal("quantity", { precision: 12, scale: 2 }),
  unit: varchar("unit", { length: 30 }),
  cost: decimal("cost", { precision: 15, scale: 2 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  expenseId: bigint("expense_id", { mode: "number" }),
  details: json("details"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Snapshots de rentabilite. scope : animal / lot / species / farm.
export const farmosProfitabilitySnapshots = mysqlTable("farmos_profitability_snapshots", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  scope: varchar("scope", { length: 20 }).notNull(),
  scopeKey: varchar("scope_key", { length: 255 }).notNull(),
  periodStart: date("period_start", { mode: "string" }).notNull(),
  periodEnd: date("period_end", { mode: "string" }).notNull(),
  revenue: decimal("revenue", { precision: 15, scale: 2 }).default("0").notNull(),
  cost: decimal("cost", { precision: 15, scale: 2 }).default("0").notNull(),
  profit: decimal("profit", { precision: 15, scale: 2 }).default("0").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  costBreakdown: json("cost_breakdown"),
  revenueBreakdown: json("revenue_breakdown"),
  animalCount: int("animal_count"),
  generatedBy: bigint("generated_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Tax / cotisation rules per country
export const hrTaxRules = mysqlTable("hr_tax_rules", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  countryCode: varchar("country_code", { length: 10 }).notNull(),
  countryName: varchar("country_name", { length: 100 }).notNull(),
  cnssEmployeeRate: double("cnss_employee_rate").default(0).notNull(),
  cnssEmployerRate: double("cnss_employer_rate").default(0).notNull(),
  iprRate: double("ipr_rate").default(0).notNull(),
  iprThreshold: decimal("ipr_threshold", { precision: 18, scale: 2, mode: "number" }).default(0).notNull(),
  iprBrackets: json("ipr_brackets"),
  notes: text("notes"),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").onUpdateNow(),
});

// Droits de congés par pays/type (country_code='*' = défaut)
export const hrLeaveEntitlements = mysqlTable("hr_leave_entitlements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  countryCode: varchar("country_code", { length: 10 }).default("*").notNull(),
  leaveType: varchar("leave_type", { length: 80 }).notNull(),
  contractType: varchar("contract_type", { length: 80 }),
  entitlementDays: double("entitlement_days").default(0).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").onUpdateNow(),
});

// Jours fériés par pays (exclus du décompte de congés)
export const hrPublicHolidays = mysqlTable("hr_public_holidays", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  countryCode: varchar("country_code", { length: 10 }).notNull(),
  date: date("date", { mode: "string" }).notNull(),
  name: varchar("name", { length: 180 }).notNull(),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").onUpdateNow(),
});

// Trace des previsions (boucle prevu vs reel) : net prevu pour un mois cible,
// fige a une date donnee. Compare au reel pour mesurer l'ecart (auto-correction).
export const forecastSnapshots = mysqlTable("forecast_snapshots", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  takenAt: date("taken_at", { mode: "string" }).notNull(),
  targetMonth: varchar("target_month", { length: 7 }).notNull(),
  scope: varchar("scope", { length: 20 }).default("all").notNull(),
  mode: varchar("mode", { length: 20 }).default("prudent").notNull(),
  currencyId: bigint("currency_id", { mode: "number" }),
  predictedNet: decimal("predicted_net", { precision: 15, scale: 2 }).default("0").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// References externes (couche 2) saisies a la main : prix marche/region, taux de
// reference, etc. Hypothese affichable avec badge de provenance, jamais du N1.
export const forecastExternalRefs = mysqlTable("forecast_external_refs", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  kind: varchar("kind", { length: 40 }).notNull(),
  label: varchar("label", { length: 180 }).notNull(),
  region: varchar("region", { length: 120 }),
  value: decimal("value", { precision: 15, scale: 4 }).default("0").notNull(),
  unit: varchar("unit", { length: 40 }),
  currencyId: bigint("currency_id", { mode: "number" }),
  source: varchar("source", { length: 40 }).default("manual").notNull(),
  validFrom: date("valid_from", { mode: "string" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Demandes de signature manuscrite par lien public (migration 0234).
// Un seul lien porte les deux cases a signer ; publicToken remplace toute
// authentification, c'est donc le seul secret de la page publique.
export const signatureRequests = mysqlTable("signature_requests", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  publicToken: varchar("public_token", { length: 64 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  body: text("body"),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  completedAt: timestamp("completed_at"),
  createdBy: bigint("created_by", { mode: "number" }),
  isActive: tinyint("is_active").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Une ligne par signature tracee (deux au maximum : bianca puis liam).
// signerName = qui a physiquement signe (Roxanna), partyLabel = pour qui.
export const signatureSignatures = mysqlTable("signature_signatures", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number" }).notNull(),
  partyKey: varchar("party_key", { length: 40 }).notNull(),
  partyLabel: varchar("party_label", { length: 120 }).notNull(),
  signerName: varchar("signer_name", { length: 160 }),
  signatureData: mediumtext("signature_data").notNull(),
  signedAt: timestamp("signed_at").defaultNow().notNull(),
  ipAddress: varchar("ip_address", { length: 64 }),
  userAgent: text("user_agent"),
});

// ---------------------------------------------------------------------------
// KodaTill (SCRUM-278 / SCRUM-279) : systeme de caisse POS multi-activite.
// Prefixe kt_ pour isoler le domaine des tables produit/stock historiques.
// Migrations 0237_kodatill_core / 0238_kodatill_orders / 0239_kodatill_cash.
// ---------------------------------------------------------------------------

export const ktBusinessProfiles = mysqlTable("kt_business_profiles", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  activityType: mysqlEnum("activity_type", [
    "restaurant",
    "supermarket",
    "pharmacy",
    "hardware",
    "shop",
  ]).default("shop").notNull(),
  enabledModules: json("enabled_modules"),
  defaultCurrencyCode: varchar("default_currency_code", { length: 3 }).default("USD").notNull(),
  taxMode: varchar("tax_mode", { length: 20 }).default("exclusive").notNull(),
  receiptFooter: text("receipt_footer"),
  serviceChargeRate: decimal("service_charge_rate", { precision: 5, scale: 2 })
    .default("0.00")
    .notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktBranches = mysqlTable("kt_branches", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  address: varchar("address", { length: 255 }),
  phone: varchar("phone", { length: 40 }),
  timezone: varchar("timezone", { length: 64 }).default("Africa/Kinshasa").notNull(),
  isDefault: tinyint("is_default").default(0).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// pairingCode / pairedUntil : appairage temporaire dune tablette caisse.
export const ktRegisters = mysqlTable("kt_registers", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  branchId: bigint("branch_id", { mode: "number" }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  deviceLabel: varchar("device_label", { length: 160 }),
  pairingCode: varchar("pairing_code", { length: 6 }),
  pairedUntil: datetime("paired_until"),
  lastSeenAt: datetime("last_seen_at"),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktCategories = mysqlTable("kt_categories", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  icon: varchar("icon", { length: 80 }),
  colorClass: varchar("color_class", { length: 80 }),
  sortOrder: int("sort_order").default(0).notNull(),
  parentId: bigint("parent_id", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// barcode : index NON unique (MySQL 8 na pas dindex unique partiel). Lunicite
// par organisation est verifiee cote service catalogue. Detail dans 0237.
export const ktProducts = mysqlTable("kt_products", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  categoryId: bigint("category_id", { mode: "number" }),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  sku: varchar("sku", { length: 80 }),
  barcode: varchar("barcode", { length: 64 }),
  photoUrl: text("photo_url"),
  emojiFallback: varchar("emoji_fallback", { length: 16 }),
  salePrice: decimal("sale_price", { precision: 14, scale: 2 }).default("0.00").notNull(),
  purchaseCost: decimal("purchase_cost", { precision: 14, scale: 2 }),
  currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
  costMode: mysqlEnum("cost_mode", ["manual", "recipe"]).default("manual").notNull(),
  taxRateId: bigint("tax_rate_id", { mode: "number" }),
  isAvailable: tinyint("is_available").default(1).notNull(),
  trackStock: tinyint("track_stock").default(0).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Profil POS dun utilisateur existant (users.id) : role caisse + code PIN hashe.
export const ktStaffProfiles = mysqlTable(
  "kt_staff_profiles",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    branchId: bigint("branch_id", { mode: "number" }),
    posRole: mysqlEnum("pos_role", ["admin", "manager", "cashier", "waiter", "chef"])
      .default("cashier")
      .notNull(),
    pinHash: varchar("pin_hash", { length: 255 }),
    pinUpdatedAt: datetime("pin_updated_at"),
    canDiscount: tinyint("can_discount").default(0).notNull(),
    maxDiscountPct: decimal("max_discount_pct", { precision: 5, scale: 2 }),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    orgUserUnique: unique("uq_kt_staff_org_user").on(table.organizationId, table.userId),
  }),
);

// Numerotation quotidienne par succursale (UPSERT atomique sur la cle unique).
export const ktOrderCounters = mysqlTable(
  "kt_order_counters",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    branchId: bigint("branch_id", { mode: "number" }).notNull(),
    day: date("day", { mode: "string" }).notNull(),
    lastNumber: int("last_number").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    dayUnique: unique("uq_kt_order_counters_day").on(
      table.organizationId,
      table.branchId,
      table.day,
    ),
  }),
);

// orderStatus = etat metier, status = soft delete projet (les deux coexistent).
// clientUuid + cle unique (organization_id, client_uuid) = idempotence offline.
export const ktOrders = mysqlTable(
  "kt_orders",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    branchId: bigint("branch_id", { mode: "number" }).notNull(),
    registerId: bigint("register_id", { mode: "number" }),
    orderNumber: int("order_number").default(0).notNull(),
    publicRef: varchar("public_ref", { length: 64 }).notNull(),
    channel: mysqlEnum("channel", ["pos", "qr", "mobile", "kitchen"]).default("pos").notNull(),
    tableId: bigint("table_id", { mode: "number" }),
    customerName: varchar("customer_name", { length: 160 }),
    customerPhone: varchar("customer_phone", { length: 40 }),
    orderStatus: mysqlEnum("order_status", [
      "draft",
      "received",
      "preparing",
      "ready",
      "served",
      "completed",
      "cancelled",
    ]).default("draft").notNull(),
    subtotal: decimal("subtotal", { precision: 14, scale: 2 }).default("0.00").notNull(),
    discountTotal: decimal("discount_total", { precision: 14, scale: 2 }).default("0.00").notNull(),
    taxTotal: decimal("tax_total", { precision: 14, scale: 2 }).default("0.00").notNull(),
    serviceTotal: decimal("service_total", { precision: 14, scale: 2 }).default("0.00").notNull(),
    total: decimal("total", { precision: 14, scale: 2 }).default("0.00").notNull(),
    currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
    paidTotal: decimal("paid_total", { precision: 14, scale: 2 }).default("0.00").notNull(),
    dueTotal: decimal("due_total", { precision: 14, scale: 2 }).default("0.00").notNull(),
    openedByUserId: bigint("opened_by_user_id", { mode: "number" }),
    closedAt: datetime("closed_at"),
    clientUuid: varchar("client_uuid", { length: 36 }).notNull(),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    publicRefUnique: unique("uq_kt_orders_public_ref").on(table.publicRef),
    clientUuidUnique: unique("uq_kt_orders_client_uuid").on(table.organizationId, table.clientUuid),
  }),
);

// name / unitPrice / unitCost sont des snapshots : le ticket et la marge
// historique restent exacts meme si le catalogue evolue ensuite.
export const ktOrderLines = mysqlTable("kt_order_lines", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  orderId: bigint("order_id", { mode: "number" }).notNull(),
  productId: bigint("product_id", { mode: "number" }),
  variantId: bigint("variant_id", { mode: "number" }),
  name: varchar("name", { length: 255 }).notNull(),
  qty: decimal("qty", { precision: 10, scale: 2 }).default("1.00").notNull(),
  unitPrice: decimal("unit_price", { precision: 14, scale: 2 }).default("0.00").notNull(),
  lineDiscount: decimal("line_discount", { precision: 14, scale: 2 }).default("0.00").notNull(),
  lineTotal: decimal("line_total", { precision: 14, scale: 2 }).default("0.00").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
  unitCost: decimal("unit_cost", { precision: 14, scale: 2 }),
  note: text("note"),
  kitchenStatus: mysqlEnum("kitchen_status", ["pending", "preparing", "ready", "served"]),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktPaymentMethods = mysqlTable("kt_payment_methods", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  kind: mysqlEnum("kind", ["cash", "card", "mobile", "voucher", "credit"]).default("cash").notNull(),
  gatewayCode: varchar("gateway_code", { length: 60 }),
  requiresReference: tinyint("requires_reference").default(0).notNull(),
  sortOrder: int("sort_order").default(0).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktPayments = mysqlTable("kt_payments", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  orderId: bigint("order_id", { mode: "number" }).notNull(),
  methodId: bigint("method_id", { mode: "number" }),
  amount: decimal("amount", { precision: 14, scale: 2 }).default("0.00").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
  reference: varchar("reference", { length: 160 }),
  gatewayStatus: varchar("gateway_status", { length: 60 }),
  gatewayPayload: json("gateway_payload"),
  receivedAt: datetime("received_at"),
  userId: bigint("user_id", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktOrderStatusHistory = mysqlTable("kt_order_status_history", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  orderId: bigint("order_id", { mode: "number" }).notNull(),
  fromStatus: varchar("from_status", { length: 40 }),
  toStatus: varchar("to_status", { length: 40 }).notNull(),
  userId: bigint("user_id", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ledgerEntryId : branchement futur vers le module comptable ERP/SIFA. La colonne
// est posee des la fondation pour eviter un ALTER sur une table volumineuse.
export const ktCashSessions = mysqlTable("kt_cash_sessions", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  branchId: bigint("branch_id", { mode: "number" }).notNull(),
  registerId: bigint("register_id", { mode: "number" }),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  openedAt: datetime("opened_at"),
  openingFloat: decimal("opening_float", { precision: 14, scale: 2 }).default("0.00").notNull(),
  closedAt: datetime("closed_at"),
  expectedCash: decimal("expected_cash", { precision: 14, scale: 2 }),
  countedCash: decimal("counted_cash", { precision: 14, scale: 2 }),
  variance: decimal("variance", { precision: 14, scale: 2 }),
  currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
  cashStatus: mysqlEnum("cash_status", ["open", "closed"]).default("open").notNull(),
  ledgerEntryId: bigint("ledger_entry_id", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktCashMovements = mysqlTable("kt_cash_movements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  sessionId: bigint("session_id", { mode: "number" }).notNull(),
  type: mysqlEnum("type", ["in", "out"]).default("in").notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).default("0.00").notNull(),
  reason: varchar("reason", { length: 255 }),
  userId: bigint("user_id", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// ---------------------------------------------------------------------------
// KodaTill Phase 2 (SCRUM-286) : stock, depenses, recettes, variantes.
// Migrations 0240_kodatill_stock / 0241_kodatill_recipes / 0242_kodatill_variants.
// ---------------------------------------------------------------------------

// Une ligne de stock par couple produit/succursale (cle unique). purchasePrice et
// salePrice nulls = on retombe sur les prix du catalogue kt_products.
export const ktStockItems = mysqlTable(
  "kt_stock_items",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    branchId: bigint("branch_id", { mode: "number" }).notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    qty: decimal("qty", { precision: 14, scale: 3 }).default("0.000").notNull(),
    reorderThreshold: decimal("reorder_threshold", { precision: 14, scale: 3 }),
    purchasePrice: decimal("purchase_price", { precision: 14, scale: 2 }),
    salePrice: decimal("sale_price", { precision: 14, scale: 2 }),
    currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    orgBranchProductUnique: unique("uq_kt_stock_items_org_branch_product").on(
      table.organizationId,
      table.branchId,
      table.productId,
    ),
  }),
);

// Journal append-only des variations de stock. qtyAfter = solde apres mouvement
// (audit sans rejeu). refType / refId = lien polymorphe vers lorigine, sans FK.
export const ktStockMovements = mysqlTable("kt_stock_movements", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  stockItemId: bigint("stock_item_id", { mode: "number" }).notNull(),
  type: mysqlEnum("type", ["in", "out", "sale", "adjust", "loss", "transfer"])
    .default("in")
    .notNull(),
  qty: decimal("qty", { precision: 14, scale: 3 }).default("0.000").notNull(),
  qtyAfter: decimal("qty_after", { precision: 14, scale: 3 }).default("0.000").notNull(),
  reason: varchar("reason", { length: 255 }),
  supplierName: varchar("supplier_name", { length: 160 }),
  refType: varchar("ref_type", { length: 40 }),
  refId: bigint("ref_id", { mode: "number" }),
  userId: bigint("user_id", { mode: "number" }),
  // DEFAULT CURRENT_TIMESTAMP est porte par MySQL (voir 0240) : le builder
  // datetime de Drizzle nexpose pas defaultNow, le service passe la valeur.
  createdAt: datetime("created_at").notNull(),
});

export const ktExpenseCategories = mysqlTable("kt_expense_categories", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  sortOrder: int("sort_order").default(0).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// ledgerEntryId : branchement comptable ERP/SIFA de la Phase 5, NULL pour linstant.
export const ktExpenses = mysqlTable("kt_expenses", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  branchId: bigint("branch_id", { mode: "number" }),
  categoryId: bigint("category_id", { mode: "number" }).notNull(),
  label: varchar("label", { length: 255 }).notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).default("0.00").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
  expenseDate: datetime("expense_date", { mode: "string" }).notNull(),
  note: text("note"),
  attachmentUrl: text("attachment_url"),
  userId: bigint("user_id", { mode: "number" }),
  ledgerEntryId: bigint("ledger_entry_id", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// unitFactor : conversion purchaseUnit vers baseUnit (kg vers g = 1000). Le cout
// unitaire en baseUnit vaut purchasePrice / unitFactor.
export const ktIngredients = mysqlTable("kt_ingredients", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  purchaseUnit: mysqlEnum("purchase_unit", ["kg", "L", "piece"]).default("kg").notNull(),
  baseUnit: mysqlEnum("base_unit", ["g", "ml", "piece"]).default("g").notNull(),
  unitFactor: decimal("unit_factor", { precision: 14, scale: 4 }).default("1.0000").notNull(),
  purchasePrice: decimal("purchase_price", { precision: 14, scale: 2 }).default("0.00").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
  currentQty: decimal("current_qty", { precision: 14, scale: 3 }).default("0.000").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Une recette par produit (cle unique). computedCost = cache du dernier calcul,
// toujours recalculable depuis les lignes.
export const ktRecipes = mysqlTable(
  "kt_recipes",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    wastePct: decimal("waste_pct", { precision: 5, scale: 2 }).default("0.00").notNull(),
    consumablePct: decimal("consumable_pct", { precision: 5, scale: 2 }).default("0.00").notNull(),
    computedCost: decimal("computed_cost", { precision: 14, scale: 2 }),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    orgProductUnique: unique("uq_kt_recipes_org_product").on(
      table.organizationId,
      table.productId,
    ),
  }),
);

// qtyBase : quantite exprimee dans la baseUnit de lingredient (pas de conversion
// au moment du calcul de cout).
export const ktRecipeLines = mysqlTable("kt_recipe_lines", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  recipeId: bigint("recipe_id", { mode: "number" }).notNull(),
  ingredientId: bigint("ingredient_id", { mode: "number" }).notNull(),
  qtyBase: decimal("qty_base", { precision: 14, scale: 4 }).default("0.0000").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// priceDelta : ecart signe applique au prix de base du produit. ktOrderLines.variantId
// (pose en 0238) pointe ici.
export const ktProductVariants = mysqlTable("kt_product_variants", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  productId: bigint("product_id", { mode: "number" }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  priceDelta: decimal("price_delta", { precision: 14, scale: 2 }).default("0.00").notNull(),
  sku: varchar("sku", { length: 80 }),
  barcode: varchar("barcode", { length: 64 }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// minSelect / maxSelect encadrent le nombre doptions choisies, validation applicative.
export const ktModifierGroups = mysqlTable("kt_modifier_groups", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  minSelect: int("min_select").default(0).notNull(),
  maxSelect: int("max_select").default(1).notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

export const ktModifiers = mysqlTable("kt_modifiers", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  groupId: bigint("group_id", { mode: "number" }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  priceDelta: decimal("price_delta", { precision: 14, scale: 2 }).default("0.00").notNull(),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// Table de jointure pure : ni organizationId ni soft delete, lorganisation est
// portee par les deux cotes de la relation.
export const ktProductModifierGroups = mysqlTable(
  "kt_product_modifier_groups",
  {
    id: serial("id").primaryKey(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    groupId: bigint("group_id", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    productGroupUnique: unique("uq_kt_product_modifier_groups").on(
      table.productId,
      table.groupId,
    ),
  }),
);

// Prix de vente par succursale. Sans ligne, le prix du catalogue kt_products sapplique.
export const ktProductBranchPrices = mysqlTable(
  "kt_product_branch_prices",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    branchId: bigint("branch_id", { mode: "number" }).notNull(),
    salePrice: decimal("sale_price", { precision: 14, scale: 2 }).default("0.00").notNull(),
    currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    orgProductBranchUnique: unique("uq_kt_product_branch_prices").on(
      table.organizationId,
      table.productId,
      table.branchId,
    ),
  }),
);

// SCRUM-294 (KodaTill Phase 3) : QR de commande poses sur une table, une zone
// ou un comptoir. publicToken est un jeton opaque genere cote application
// (aleatoire cryptographique), unique globalement pour permettre la resolution
// publique sans connaitre lorganisation. scanCount / lastScanAt sont des
// compteurs denormalises maintenus a lecriture, la verite detaillee restant
// kt_qr_scans.
export const ktQrCodes = mysqlTable(
  "kt_qr_codes",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
    branchId: bigint("branch_id", { mode: "number" }).notNull(),
    label: varchar("label", { length: 160 }).notNull(),
    type: mysqlEnum("type", ["table", "zone", "counter"]).default("table").notNull(),
    slug: varchar("slug", { length: 160 }).notNull(),
    publicToken: varchar("public_token", { length: 64 }).notNull(),
    scanCount: int("scan_count").default(0).notNull(),
    lastScanAt: datetime("last_scan_at"),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    publicTokenUnique: unique("uq_kt_qr_codes_public_token").on(table.publicToken),
  }),
);

// Journal des scans, table a forte volumetrie. userAgentHash est une empreinte
// du user agent (pas le user agent brut) pour la deduplication sans donnee
// identifiante. orderId reste nullable : un scan ne debouche pas toujours sur
// une commande, il est rattache a posteriori.
export const ktQrScans = mysqlTable("kt_qr_scans", {
  id: serial("id").primaryKey(),
  organizationId: bigint("organization_id", { mode: "number" }).default(1).notNull(),
  qrCodeId: bigint("qr_code_id", { mode: "number" }).notNull(),
  scannedAt: datetime("scanned_at").notNull(),
  userAgentHash: varchar("user_agent_hash", { length: 64 }),
  orderId: bigint("order_id", { mode: "number" }),
  status: varchar("status", { length: 10 }).default("true").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
});

// ---------------------------------------------------------------------------
// KodaTill Phase 4 (SCRUM-300) : couche plateforme (plans, souscriptions,
// commissions). Migration 0245_kodatill_platform.sql.
// ---------------------------------------------------------------------------

// Seule table kt_ SANS organizationId : un plan est global a la plateforme et
// partage par toutes les organisations, ce nest pas une donnee cloisonnee.
// code est la cle fonctionnelle stable referencee par ktSubscriptions.planCode.
// commissionRate est un POURCENTAGE : 1.00 vaut 1 pour cent, pas 100 pour cent.
// isActive masque le plan a la vente sans toucher aux souscriptions en cours,
// alors que status reste le soft delete technique.
export const ktPlans = mysqlTable(
  "kt_plans",
  {
    id: serial("id").primaryKey(),
    code: varchar("code", { length: 40 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    monthlyPrice: decimal("monthly_price", { precision: 14, scale: 2 }).default("0.00").notNull(),
    currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
    commissionRate: decimal("commission_rate", { precision: 5, scale: 2 }).default("0.00").notNull(),
    limits: json("limits"),
    isActive: boolean("is_active").default(true).notNull(),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    codeUnique: unique("uq_kt_plans_code").on(table.code),
  }),
);

// organizationId nest PAS le scope multi-locataire habituel des tables kt_ :
// lorganisation est ici le sujet meme de la ligne. Son type suit donc celui de
// organizations.id (serial = BIGINT UNSIGNED) et non le BIGINT signe DEFAULT 1
// utilise comme colonne de cloisonnement ailleurs.
// La contrainte UNIQUE impose une seule souscription par organisation : un
// changement de formule met a jour la ligne existante au lieu den empiler.
// subStatus porte letat metier et ne sappelle deliberement PAS status : cette
// colonne est reservee au soft delete (true / false), piege deja rencontre en
// Phase 1 sur kt_orders qui a du renommer son etat en orderStatus.
export const ktSubscriptions = mysqlTable(
  "kt_subscriptions",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number", unsigned: true }).notNull(),
    planCode: varchar("plan_code", { length: 40 }).notNull(),
    subStatus: mysqlEnum("sub_status", [
      "trial",
      "active",
      "past_due",
      "suspended",
      "cancelled",
    ]).default("trial").notNull(),
    startedAt: datetime("started_at").notNull(),
    trialEndsAt: datetime("trial_ends_at"),
    renewsAt: datetime("renews_at"),
    cancelledAt: datetime("cancelled_at"),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    organizationUnique: unique("uq_kt_subscriptions_org").on(table.organizationId),
  }),
);

// Journal detaille des commissions, forte volumetrie (une ligne par commande
// commissionnee). baseAmount et rate sont des snapshots figes au calcul : un
// changement de taux du plan ne doit jamais reecrire une commission passee.
// commissionAmount est stocke plutot que recalcule pour resister a toute
// evolution de la regle darrondi. periodMonth au format 2026-08 se trie
// lexicographiquement dans lordre chronologique. settledAt nul = commission
// due et non encore reglee.
// paymentId porte un index UNIQUE (migration 0246) : garde-fou contre le double
// calcul concurrent des commissions. La colonne reste nullable, MySQL autorisant
// plusieurs NULL dans un index UNIQUE.
export const ktCommissionEntries = mysqlTable(
  "kt_commission_entries",
  {
    id: serial("id").primaryKey(),
    organizationId: bigint("organization_id", { mode: "number", unsigned: true }).notNull(),
    orderId: bigint("order_id", { mode: "number", unsigned: true }).notNull(),
    paymentId: bigint("payment_id", { mode: "number", unsigned: true }),
    baseAmount: decimal("base_amount", { precision: 14, scale: 2 }).default("0.00").notNull(),
    rate: decimal("rate", { precision: 5, scale: 2 }).default("0.00").notNull(),
    commissionAmount: decimal("commission_amount", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    currencyCode: varchar("currency_code", { length: 3 }).default("USD").notNull(),
    periodMonth: varchar("period_month", { length: 7 }).notNull(),
    settledAt: datetime("settled_at"),
    status: varchar("status", { length: 10 }).default("true").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").onUpdateNow().notNull(),
  },
  (table) => ({
    paymentUnique: unique("uq_kt_commission_entries_payment").on(table.paymentId),
  }),
);
