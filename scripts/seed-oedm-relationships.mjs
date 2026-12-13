/**
 * Pre-seeds validated Oracle OEDM Foreign Keys and View SQL queries for core
 * cross-pillar Oracle Fusion Cloud hub tables and views.
 *
 * Because each Oracle OEDM page lists BOTH outgoing and incoming Foreign Keys,
 * syncing ~130 core hub objects populates thousands of validated relationships
 * immediately out-of-the-box, while the server also fetches & caches ANY of the
 * remaining 22,000+ documented tables/views live on demand.
 */

import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { syncOedmForTable } from "./oedm-parser.mjs";

const SQLITE_PATH = path.join(process.cwd(), "data", "fusion-meta.sqlite");

export const CORE_SEED_OBJECTS = [
  // Financials — Payables (AP)
  "AP_INVOICES_ALL",
  "AP_INVOICE_LINES_ALL",
  "AP_INVOICE_DISTRIBUTIONS_ALL",
  "AP_PAYMENT_SCHEDULES_ALL",
  "AP_INVOICE_PAYMENTS_ALL",
  "AP_CHECKS_ALL",
  "AP_BATCHES_ALL",
  "AP_HOLDS_ALL",
  "AP_TERMS_TL",
  // Financials — Receivables (AR)
  "RA_CUSTOMER_TRX_ALL",
  "RA_CUSTOMER_TRX_LINES_ALL",
  "RA_CUST_TRX_LINE_GL_DIST_ALL",
  "AR_PAYMENT_SCHEDULES_ALL",
  "AR_CASH_RECEIPTS_ALL",
  "AR_RECEIVABLE_APPLICATIONS_ALL",
  "RA_BATCH_SOURCES_ALL",
  // Financials — General Ledger (GL) & Subledger Accounting (XLA)
  "GL_LEDGERS",
  "GL_CODE_COMBINATIONS",
  "GL_JE_BATCHES",
  "GL_JE_HEADERS",
  "GL_JE_LINES",
  "GL_BALANCES",
  "GL_PERIODS",
  "GL_DAILY_RATES",
  "XLA_AE_HEADERS",
  "XLA_AE_LINES",
  "XLA_EVENTS",
  "XLA_TRANSACTION_ENTITIES",
  "XLA_DISTRIBUTION_LINKS",
  // Financials — Cash Management, Payments, Tax, Fixed Assets, Legal Entities
  "CE_BANK_ACCOUNTS",
  "CE_BANKS_V",
  "IBY_PAYMENTS_ALL",
  "IBY_EXTERNAL_PAYEES_ALL",
  "ZX_LINES",
  "ZX_RATES_B",
  "FA_ADDITIONS_B",
  "FA_BOOKS",
  "FA_DEPRN_SUMMARY",
  "XLE_ENTITY_PROFILES",
  "FUN_ALL_BUSINESS_UNITS_V",
  // Procurement — Suppliers, Requisitions, Purchase Orders, Receipts
  "POZ_SUPPLIERS",
  "POZ_SUPPLIERS_V",
  "POZ_SUPPLIER_SITES_ALL_M",
  "POZ_SUPPLIER_CONTACTS",
  "PO_HEADERS_ALL",
  "PO_LINES_ALL",
  "PO_LINE_LOCATIONS_ALL",
  "PO_DISTRIBUTIONS_ALL",
  "POR_REQUISITION_HEADERS_ALL",
  "POR_REQUISITION_LINES_ALL",
  "POR_REQ_DISTRIBUTIONS_ALL",
  "RCV_SHIPMENT_HEADERS",
  "RCV_SHIPMENT_LINES",
  "RCV_TRANSACTIONS",
  // SCM — Items, Inventory, Order Management, Shipping, Costing
  "EGP_SYSTEM_ITEMS_B",
  "EGP_SYSTEM_ITEMS_VL",
  "EGP_CATEGORIES_B",
  "EGP_ITEM_CATEGORIES",
  "INV_ORG_PARAMETERS",
  "INV_MATERIAL_TXNS",
  "INV_ONHAND_QUANTITIES_DETAIL",
  "DOO_HEADERS_ALL",
  "DOO_LINES_ALL",
  "DOO_FULFILL_LINES_ALL",
  "WSH_DELIVERY_DETAILS",
  "WSH_NEW_DELIVERIES",
  "WSH_DELIVERY_ASSIGNMENTS",
  "CST_TRANSACTIONS",
  // Common / Trading Community Architecture (TCA / HZ)
  "HZ_PARTIES",
  "HZ_PARTY_SITES",
  "HZ_LOCATIONS",
  "HZ_CUST_ACCOUNTS",
  "HZ_CUST_ACCT_SITES_ALL",
  "HZ_CUST_SITE_USES_ALL",
  "HZ_ORGANIZATION_PROFILES",
  "FND_LOOKUP_VALUES",
  // HCM — Core HR, Assignments, Organizations, Jobs, Grades, Payroll, Compensation
  "PER_PERSONS",
  "PER_ALL_PEOPLE_F",
  "PER_PERSON_NAMES_F",
  "PER_ALL_ASSIGNMENTS_M",
  "PER_PERIODS_OF_SERVICE",
  "PER_EMAIL_ADDRESSES",
  "PER_PHONES",
  "PER_NATIONAL_IDENTIFIERS",
  "PER_JOBS_F",
  "PER_GRADES_F",
  "PER_LOCATIONS",
  "HR_ALL_ORGANIZATION_UNITS_F",
  "HR_ALL_POSITIONS_F",
  "PER_LEGISLATIVE_DATA_GROUPS",
  "PER_USERS",
  "CMP_SALARY",
  "PAY_ALL_PAYROLLS_F",
  "PAY_PAYROLL_ACTIONS",
  "PAY_PAYROLL_REL_ACTIONS",
  "PAY_RUN_RESULTS",
  // Project Management
  "PJF_PROJECTS_ALL_B",
  "PJF_PROJECTS_ALL_VL",
  "PJF_PROJ_ELEMENTS_B",
  "PJC_EXP_ITEMS_ALL",
  "PJB_INVOICE_HEADERS",
  "PJB_INVOICE_LINES",
  // Sales & Service
  "MOO_OPTY",
  "MOO_REVN",
  "SVC_SERVICE_REQUESTS",
];

const db = new DatabaseSync(SQLITE_PATH);
db.exec("PRAGMA busy_timeout = 10000;");

const CONCURRENCY = 6;
let idx = 0;
let syncedOk = 0;
let totalAdded = 0;
let skipped = 0;

console.log(`Pre-seeding validated Oracle OEDM relationships for ${CORE_SEED_OBJECTS.length} core Fusion hub objects...`);
const t0 = Date.now();

async function worker() {
  while (idx < CORE_SEED_OBJECTS.length) {
    const myIdx = idx++;
    const name = CORE_SEED_OBJECTS[myIdx];
    try {
      const res = await syncOedmForTable(db, name);
      if (res.synced) {
        syncedOk++;
        totalAdded += res.relationshipsAdded || 0;
      } else {
        skipped++;
      }
    } catch (err) {
      skipped++;
      console.warn(`   WARN ${name}: ${err.message}`);
    }
  }
}

// Note: SQLite writes are synchronous inside syncOedmForTable, while fetch() runs concurrently!
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

const totalRels = db.prepare("SELECT COUNT(*) as c FROM relationships").get().c;
const exactRels = db
  .prepare("SELECT COUNT(*) as c FROM relationships WHERE confidence = 'EXACT'")
  .get().c;
const viewRels = db
  .prepare("SELECT COUNT(*) as c FROM relationships WHERE rel_type = 'VIEW_SOURCE'")
  .get().c;

db.prepare("INSERT OR REPLACE INTO meta_info (key, value) VALUES (?, ?)").run(
  "seeded_at",
  new Date().toISOString()
);

db.close();
console.log(
  `Done in ${((Date.now() - t0) / 1000).toFixed(1)}s! Synced ${syncedOk} core objects (${skipped} skipped/not in OEDM).`
);
console.log(
  `Total validated relationships in SQLite: ${totalRels} (${exactRels} exact column-mapped joins, ${viewRels} view lineage links).`
);
