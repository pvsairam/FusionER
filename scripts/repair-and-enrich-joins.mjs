/**
 * Repairs and enriches all Oracle Fusion Cloud join metadata in data/fusion-meta.sqlite:
 *
 * 1. Re-resolves every existing Oracle 26D OEDM FK using the strict data-type-checked,
 *    Unique-Key-aware resolveTargetColumns() (fixes GL_LEDGERS.PERIOD_SET_NAME ->
 *    GL_PERIOD_SETS.PERIOD_SET_NAME, GL_PERIODS.PERIOD_TYPE -> GL_PERIOD_TYPES.PERIOD_TYPE,
 *    AP_INVOICE_LINES_ALL.PO_LINE_ID -> PO_LINE_LOCATIONS_ALL.PO_LINE_ID, etc.).
 * 2. Seeds additional high-value official Oracle 26D OEDM pages (GL calendars/periods/sets,
 *    FA setup/assets, and top tables referenced in Oracle seeded BIP Data Models).
 * 3. Integrates quality-filtered Oracle 26D Seeded BI Publisher Data Model Joins
 *    (rel_type = 'BIP_JOIN') from .cache/catalog_joins.json (extracted strictly from
 *    Oracle-seeded catalog folders, excluding /shared/Custom).
 * 4. Rebuilds type-safe PK_MATCH links via buildPkMatches() without duplicating FK/BIP_JOIN.
 * 5. Audits the entire database to verify ZERO Oracle data-type mismatches and ZERO missing columns.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { baseOracleType, resolveTargetColumns, syncOedmForTable } from "./oedm-parser.mjs";
import { buildPkMatches } from "./build-pk-matches.mjs";

const DB_PATH = path.resolve("data/fusion-meta.sqlite");
const BIP_CACHE_PATH = path.resolve(".cache/catalog_joins.json");

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA busy_timeout = 15000;");

const DATE_AND_LANG_COLS = new Set([
  "EFFECTIVE_START_DATE",
  "EFFECTIVE_END_DATE",
  "EFFECTIVE_SEQUENCE",
  "EFFECTIVE_LATEST_CHANGE",
  "LANGUAGE",
]);

const WEAK_SINGLE_COLS = new Set([
  "ORG_ID", "BU_ID", "BUSINESS_UNIT_ID", "SET_ID", "ENTERPRISE_ID", "BUSINESS_GROUP_ID",
  "LEGISLATION_CODE", "LANGUAGE", "SOURCE_LANG", "CURRENCY_CODE", "ENABLED_FLAG", "STATUS",
  "STATUS_CODE", "LOOKUP_CODE", "LOOKUP_TYPE", "MEANING", "APPLICATION_ID", "PERIOD_NAME",
  "EFFECTIVE_START_DATE", "EFFECTIVE_END_DATE", "START_DATE", "END_DATE", "VERSION_TYPE",
  "MAJOR_VERSION", "SEQUENCE_NUMBER", "LINE_NUMBER", "LEDGER_ID", "LEGAL_ENTITY_ID",
  "ORGANIZATION_ID", "CHART_OF_ACCOUNTS_ID", "PERIOD_SET_NAME", "PERIOD_TYPE",
]);

// Priority extra Oracle 26D OEDM pages to seed (GL calendars, FA, AR, AP, XLA, HCM, PO, SCM, Projects)
const EXTRA_OEDM_SEED = [
  "GL_PERIOD_SETS",
  "GL_PERIOD_TYPES",
  "GL_PERIOD_STATUSES",
  "GL_LEDGER_RELATIONSHIPS",
  "GL_LEDGER_NORM_SEG_VALS",
  "GL_LEDGER_CONFIGURATIONS",
  "GL_LEDGER_CONFIG_DETAILS",
  "GL_DAILY_CONVERSION_TYPES",
  "GL_ACCESS_SETS",
  "GL_ACCESS_SET_LEDGERS",
  "GL_JE_SOURCES_TL",
  "GL_JE_CATEGORIES_TL",
  "GL_IMPORT_REFERENCES",
  "GL_ENCUMBRANCE_TYPES_B",
  "FA_BOOK_CONTROLS",
  "FA_MC_BOOK_CONTROLS",
  "FA_CATEGORIES_B",
  "FA_CATEGORIES_TL",
  "FA_CATEGORY_BOOKS",
  "FA_DISTRIBUTION_HISTORY",
  "FA_LOCATIONS",
  "FA_METHODS",
  "FA_ADDITIONS_TL",
  "FA_TRANSACTION_HEADERS",
  "FA_RETIREMENTS",
  "FA_ASSET_HISTORY",
  "FA_DEPRN_DETAIL",
  "FA_DEPRN_PERIODS",
  "FA_CALENDAR_TYPES",
  "FA_CALENDAR_PERIODS",
  "AP_TERMS_B",
  "AP_TERMS_LINES",
  "AP_SUPPLIER_SITES_ALL",
  "AR_CASH_RECEIPT_HISTORY_ALL",
  "AR_ADJUSTMENTS_ALL",
  "AR_DISTRIBUTIONS_ALL",
  "RA_CUST_TRX_TYPES_ALL",
  "XLA_SUBLEDGERS_B",
  "XLA_GL_LEDGERS",
  "XLE_ETB_PROFILES",
  "HR_OPERATING_UNITS",
  "HR_ORGANIZATION_UNITS_F_TL",
  "PER_GRADES_F_TL",
  "PER_JOBS_F_TL",
  "PER_LOCATION_DETAILS_F",
  "PER_ADDRESSES_F",
  "PER_PERSON_TYPES_TL",
  "PER_ASSIGNMENT_SUPERVISORS_F",
  "PO_ACTION_HISTORY",
  "PO_AGENTS",
  "PO_DOC_STYLE_HEADERS",
  "INV_ORG_PARAMETERS",
  "EGP_SYSTEM_ITEMS_TL",
  "EGP_ITEM_REVISIONS_B",
  "EGP_CATEGORY_SETS_B",
  "DOO_FULFILL_LINES_ALL",
  "DOO_ORDER_ADDRESSES",
  "PJF_PROJECT_TYPES_B",
  "PJF_PROJECT_STATUSES_B",
  "PJB_BILLING_EVENTS",
  "PJB_CNTRCT_PROJ_LINKS",
  "PJO_PLAN_VERSIONS_B",
  "OKC_K_HEADERS_ALL_B",
  "OKC_K_LINES_B",
];

// STEP 1: Seed additional Oracle 26D OEDM pages (extra core + top tables from BIP catalog)
const bipData = fs.existsSync(BIP_CACHE_PATH)
  ? JSON.parse(fs.readFileSync(BIP_CACHE_PATH, "utf8"))
  : { joins: [] };

const bipTableFreq = new Map();
for (const j of bipData.joins || []) {
  bipTableFreq.set(j.tA, (bipTableFreq.get(j.tA) || 0) + j.dmCount);
  bipTableFreq.set(j.tB, (bipTableFreq.get(j.tB) || 0) + j.dmCount);
}

const topBipTables = [...bipTableFreq.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([name]) => name)
  .slice(0, 260);

const seedCandidates = [...new Set([...EXTRA_OEDM_SEED, ...topBipTables])];
const unsyncedSeed = seedCandidates.filter((name) => {
  const r = db
    .prepare("SELECT oedm_url, oedm_synced FROM objects WHERE name = ?")
    .get(name);
  return r && r.oedm_url && r.oedm_synced === 0;
});

console.log(
  `[1/5] Syncing ${unsyncedSeed.length} additional official Oracle 26D OEDM pages...`
);
const tSeed = Date.now();
let seedIdx = 0;
let seedOk = 0;
let seedFail = 0;

async function seedWorker() {
  while (seedIdx < unsyncedSeed.length) {
    const name = unsyncedSeed[seedIdx++];
    try {
      const res = await syncOedmForTable(db, name);
      if (res.synced) seedOk++;
      else seedFail++;
    } catch {
      seedFail++;
    }
  }
}
await Promise.all(Array.from({ length: 10 }, () => seedWorker()));
console.log(
  `      Synced ${seedOk} Oracle 26D OEDM pages (${seedFail} skipped/failed) in ${(
    (Date.now() - tSeed) /
    1000
  ).toFixed(1)}s.`
);

// STEP 2: Re-resolve EVERY existing FK in SQLite using the fixed type-safe, UK-aware resolver
console.log("[2/5] Re-resolving all Oracle 26D OEDM Foreign Keys with strict type & UK checks...");
const allFks = db.prepare("SELECT * FROM relationships WHERE rel_type = 'FK'").all();
const updateFk = db.prepare(`
  UPDATE relationships
  SET target_columns = ?, confidence = ?, join_condition = ?
  WHERE id = ?
`);

let fkFixed = 0;
let fkDowngraded = 0;
let fkUpgraded = 0;

db.exec("BEGIN");
try {
  for (const fk of allFks) {
    const srcCols = JSON.parse(fk.source_columns || "[]");
    const oldTgtCols = JSON.parse(fk.target_columns || "[]");
    const resolved = resolveTargetColumns(db, {
      sourceTable: fk.source_table,
      targetTable: fk.target_table,
      sourceColumns: srcCols,
    });

    const newTgtJson = JSON.stringify(resolved.targetColumns);
    const oldTgtJson = JSON.stringify(oldTgtCols);

    if (
      newTgtJson !== oldTgtJson ||
      resolved.confidence !== fk.confidence ||
      (resolved.joinCondition || null) !== (fk.join_condition || null)
    ) {
      updateFk.run(newTgtJson, resolved.confidence, resolved.joinCondition, fk.id);
      if (fk.confidence !== "EXACT" && resolved.confidence === "EXACT") fkUpgraded++;
      else if (fk.confidence === "EXACT" && resolved.confidence !== "EXACT") fkDowngraded++;
      else fkFixed++;
    }
  }
  db.exec("COMMIT");
} catch (err) {
  db.exec("ROLLBACK");
  throw err;
}
console.log(
  `      Re-resolved ${allFks.length} FKs: ${fkFixed} target columns fixed, ${fkUpgraded} upgraded to EXACT, ${fkDowngraded} downgraded to DOCUMENTED (preventing bad joins).`
);

// STEP 3: Integrate verified Oracle 26D Seeded BI Publisher Data Model Joins (BIP_JOIN)
console.log("[3/5] Integrating verified Oracle 26D Seeded BIP Data Model joins...");
db.exec("DELETE FROM relationships WHERE rel_type = 'BIP_JOIN'");

const objMap = new Map();
for (const r of db.prepare("SELECT name, object_type, pk_columns FROM objects").all()) {
  objMap.set(r.name, { type: r.object_type, pk: JSON.parse(r.pk_columns || "[]") });
}
const ukMap = new Map();
const colTypeMap = new Map();
for (const r of db.prepare("SELECT table_name, column_name, data_type, is_uk FROM columns").all()) {
  colTypeMap.set(`${r.table_name}.${r.column_name}`, baseOracleType(r.data_type));
  if (r.is_uk === 1) {
    let s = ukMap.get(r.table_name);
    if (!s) {
      s = new Set();
      ukMap.set(r.table_name, s);
    }
    s.add(r.column_name);
  }
}

function coversKey(tableName, cols) {
  const obj = objMap.get(tableName);
  if (!obj) return false;
  const colSet = new Set(cols);
  const corePk = obj.pk.filter((c) => !DATE_AND_LANG_COLS.has(c));
  if (corePk.length > 0 && corePk.every((c) => colSet.has(c))) return "PK";
  const uks = ukMap.get(tableName);
  if (uks && cols.some((c) => uks.has(c))) return "UK";
  return false;
}

// Track existing exact FK column signatures so we never duplicate an exact FK
const existingExactSigs = new Set();
for (const r of db
  .prepare("SELECT source_table, source_columns, target_table, target_columns FROM relationships WHERE rel_type IN ('FK', 'VIEW_JOIN') AND confidence = 'EXACT'")
  .all()) {
  const sc = JSON.parse(r.source_columns || "[]");
  const tc = JSON.parse(r.target_columns || "[]");
  const pairsA = sc.map((c, i) => `${r.source_table}.${c}=${r.target_table}.${tc[i]}`).sort().join("&");
  const pairsB = sc.map((c, i) => `${r.target_table}.${tc[i]}=${r.source_table}.${c}`).sort().join("&");
  existingExactSigs.add(pairsA);
  existingExactSigs.add(pairsB);
}

// Pre-filter candidate BIP joins and group by table pair so superset composite joins beat incomplete subset joins
const candidatesByPair = new Map();
for (const j of bipData.joins || []) {
  if (!objMap.has(j.tA) || !objMap.has(j.tB) || j.tA === j.tB) continue;
  if (!j.colsA?.length || j.colsA.length !== j.colsB?.length) continue;

  // Reject duplicate columns on either side (e.g. a.id_in = b.id AND a.id_out = b.id from OR predicates)
  if (new Set(j.colsA).size !== j.colsA.length || new Set(j.colsB).size !== j.colsB.length) continue;

  // Verify every column exists and has compatible Oracle data type
  let validTypes = true;
  for (let i = 0; i < j.colsA.length; i++) {
    const btA = colTypeMap.get(`${j.tA}.${j.colsA[i]}`);
    const btB = colTypeMap.get(`${j.tB}.${j.colsB[i]}`);
    if (!btA || !btB || btA !== btB) {
      validTypes = false;
      break;
    }
  }
  if (!validTypes) continue;

  const kA = coversKey(j.tA, j.colsA);
  const kB = coversKey(j.tB, j.colsB);

  const isSingleWeak =
    j.colsA.length === 1 &&
    (WEAK_SINGLE_COLS.has(j.colsA[0]) || WEAK_SINGLE_COLS.has(j.colsB[0])) &&
    !kA &&
    !kB;

  if (isSingleWeak) continue;

  if (!kA && !kB) {
    const oA = objMap.get(j.tA);
    const oB = objMap.get(j.tB);
    const hasViewOrNoPk =
      oA.type === "V" || oB.type === "V" || oA.pk.length === 0 || oB.pk.length === 0;
    const hasKeyLikeCol = j.colsA.some((c) =>
      /(?:_ID|_CODE|_NUM|_NUMBER|_KEY|_NAME|_CCID)(?:_IN|_OUT|_FROM|_TO)?$/.test(c)
    );
    if (!hasKeyLikeCol) continue;
    if (!(j.colsA.length >= 2 || hasViewOrNoPk || j.dmCount >= 2)) continue;
  }

  const pairKey = j.tA < j.tB ? `${j.tA}::${j.tB}` : `${j.tB}::${j.tA}`;
  let list = candidatesByPair.get(pairKey);
  if (!list) {
    list = [];
    candidatesByPair.set(pairKey, list);
  }
  list.push({ ...j, kA, kB });
}

const insertBip = db.prepare(`
  INSERT OR IGNORE INTO relationships
    (source_table, source_columns, target_table, target_columns, rel_type, cardinality, confidence, source_ref, join_condition)
  VALUES (?, ?, ?, ?, 'BIP_JOIN', ?, 'EXACT', ?, ?)
`);

let bipInserted = 0;
let bipSkippedDup = 0;

db.exec("BEGIN");
try {
  for (const [, list] of candidatesByPair) {
    // Drop strict subsets when a composite superset exists for the same table pair
    // (e.g. drop GL_BALANCES.PERIOD_NAME = GL_PERIOD_STATUSES.PERIOD_NAME when LEDGER_ID+PERIOD_NAME exists)
    const filtered = list.filter((cand) => {
      const candPairs = new Set(cand.colsA.map((c, i) => `${c}=${cand.colsB[i]}`));
      return !list.some((other) => {
        if (other === cand || other.colsA.length <= cand.colsA.length) return false;
        const otherPairs = new Set(other.colsA.map((c, i) => `${c}=${other.colsB[i]}`));
        for (const p of candPairs) {
          if (!otherPairs.has(p)) return false;
        }
        return true;
      });
    });

    for (const j of filtered) {
      // Determine direction: child (source) -> parent (target)
      let srcTable, srcCols, tgtTable, tgtCols, card;
      if (j.kA && !j.kB) {
        srcTable = j.tB;
        srcCols = j.colsB;
        tgtTable = j.tA;
        tgtCols = j.colsA;
        card = "N:1";
      } else if (j.kB && !j.kA) {
        srcTable = j.tA;
        srcCols = j.colsA;
        tgtTable = j.tB;
        tgtCols = j.colsB;
        card = "N:1";
      } else if (j.kA && j.kB) {
        srcTable = j.tA;
        srcCols = j.colsA;
        tgtTable = j.tB;
        tgtCols = j.colsB;
        card = "1:1";
      } else {
        srcTable = j.tA;
        srcCols = j.colsA;
        tgtTable = j.tB;
        tgtCols = j.colsB;
        card = "N:1";
      }

      const sig = srcCols
        .map((c, i) => `${srcTable}.${c}=${tgtTable}.${tgtCols[i]}`)
        .sort()
        .join("&");
      if (existingExactSigs.has(sig)) {
        bipSkippedDup++;
        continue;
      }

      const joinCond = srcCols
        .map((c, i) => `${srcTable}.${c} = ${tgtTable}.${tgtCols[i]}`)
        .join(" AND ");
      const ref = `Oracle Fusion 26D Seeded BIP Data Models (${j.dmCount} ${
        j.dmCount === 1 ? "report" : "reports"
      })`;

      const info = insertBip.run(
        srcTable,
        JSON.stringify(srcCols),
        tgtTable,
        JSON.stringify(tgtCols),
        card,
        ref,
        joinCond
      );
      if (info.changes > 0) {
        bipInserted++;
        existingExactSigs.add(sig);
      }
    }
  }
  db.exec("COMMIT");
} catch (err) {
  db.exec("ROLLBACK");
  throw err;
}
console.log(
  `      Inserted ${bipInserted} verified Oracle 26D BIP joins (${bipSkippedDup} already covered by official OEDM FKs).`
);

// STEP 4: Rebuild type-safe PK_MATCH links
console.log("[4/5] Rebuilding type-safe PK_MATCH links...");
buildPkMatches(db);

// STEP 5: Full database integrity audit
console.log("[5/5] Auditing ALL relationships for data-type compatibility and column validity...");
const allRels = db
  .prepare(
    "SELECT id, source_table, source_columns, target_table, target_columns, rel_type, confidence, join_condition FROM relationships WHERE rel_type IN ('FK', 'BIP_JOIN', 'VIEW_JOIN', 'PK_MATCH')"
  )
  .all();

let badTypes = 0;
let missingCols = 0;
for (const r of allRels) {
  const scs = JSON.parse(r.source_columns || "[]");
  const tcs = JSON.parse(r.target_columns || "[]");
  if (scs.length !== tcs.length || scs.length === 0) continue;
  for (let i = 0; i < scs.length; i++) {
    const st = colTypeMap.get(`${r.source_table}.${scs[i]}`);
    const tt = colTypeMap.get(`${r.target_table}.${tcs[i]}`);
    if (!st || !tt) {
      missingCols++;
      if (missingCols <= 5) {
        console.warn(`   MISSING COL: [${r.rel_type}] ${r.source_table}.${scs[i]} = ${r.target_table}.${tcs[i]}`);
      }
    } else if (st !== tt) {
      badTypes++;
      if (badTypes <= 10) {
        console.warn(`   TYPE MISMATCH: [${r.rel_type}] ${r.source_table}.${scs[i]}(${st}) = ${r.target_table}.${tcs[i]}(${tt})`);
      }
    }
  }
}

const breakdown = db
  .prepare("SELECT rel_type, confidence, COUNT(*) as count FROM relationships GROUP BY rel_type, confidence ORDER BY rel_type")
  .all();
console.log("\n=== FINAL RELATIONSHIP BREAKDOWN ===");
console.table(breakdown);
console.log(`Integrity Audit -> Missing Columns: ${missingCols}, Data-Type Mismatches: ${badTypes}`);

// Print verified GL joins!
console.log("\n=== VERIFIED GL_LEDGERS / GL_PERIODS / GL_PERIOD_SETS / GL_PERIOD_TYPES / GL_PERIOD_STATUSES JOINS ===");
const glCheck = db
  .prepare(
    `SELECT source_table, target_table, rel_type, confidence, join_condition
     FROM relationships
     WHERE source_table IN ('GL_LEDGERS','GL_PERIODS','GL_PERIOD_SETS','GL_PERIOD_TYPES','GL_PERIOD_STATUSES','GL_BALANCES','GL_JE_HEADERS')
       AND target_table IN ('GL_LEDGERS','GL_PERIODS','GL_PERIOD_SETS','GL_PERIOD_TYPES','GL_PERIOD_STATUSES','GL_BALANCES','GL_JE_HEADERS')
       AND source_table != target_table
     ORDER BY rel_type, source_table, target_table`
  )
  .all();
for (const r of glCheck) {
  console.log(`  [${r.rel_type}/${r.confidence}] ${r.join_condition || `${r.source_table} -> ${r.target_table}`}`);
}

db.close();
