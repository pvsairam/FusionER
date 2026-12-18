/**
 * Generates strict, deterministic Primary Key Match relationships (`rel_type = 'PK_MATCH'`)
 * following MIT-licensed krokozyab/ofjdbc's `NAM_` rules + Oracle Fusion cross-module core hubs.
 *
 * Strict guards to prevent false positives:
 *  1. Real active tables only (excludes _GT, _T, _TMP, _INT, _INTERFACE, _STG, _HIST, trailing `_`, etc.)
 *  2. Same table-name prefix (e.g. XLA_, GL_, AP_, FA_, PO_, PER_/HR_), matching ofjdbc's exact rule
 *  3. Cross-module matching ONLY for Oracle's canonical globally-unique enterprise master tables
 *     (GL_CODE_COMBINATIONS, GL_LEDGERS, GL_ENCUMBRANCE_TYPES_B, XLE_ENTITY_PROFILES, HZ_PARTIES,
 *      HZ_CUST_ACCOUNTS, POZ_SUPPLIERS, PER_PERSONS, EGP_SYSTEM_ITEMS_B, etc.), explicitly
 *     respecting ofjdbc's polymorphic exceptions (e.g. XLA_AE_LINES.PARTY_ID is NOT HZ_PARTIES)
 *  4. Excludes generic/tenant single columns (ORG_ID, ENTERPRISE_ID, BUSINESS_GROUP_ID, LANGUAGE, etc.)
 *  5. Never duplicates an existing official Oracle OEDM `FK` or `VIEW_JOIN`
 */

import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { baseOracleType } from "./oedm-parser.mjs";

const SQLITE_PATH = path.join(process.cwd(), "data", "fusion-meta.sqlite");

const DATE_EFFECTIVE_COLS = new Set([
  "EFFECTIVE_START_DATE",
  "EFFECTIVE_END_DATE",
  "EFFECTIVE_SEQUENCE",
  "EFFECTIVE_LATEST_CHANGE",
]);

const GENERIC_SINGLE_COLS = new Set([
  "ID",
  "ORG_ID",
  "ORGANIZATION_ID",
  "ENTERPRISE_ID",
  "BUSINESS_GROUP_ID",
  "SET_OF_BOOKS_ID",
  "LEGISLATION_CODE",
  "LANGUAGE",
  "SOURCE_LANG",
  "APPLICATION_ID",
  "OBJECT_VERSION_NUMBER",
  "CREATED_BY",
  "LAST_UPDATED_BY",
  "ROW_ID",
  "LOOKUP_CODE",
  "LOOKUP_TYPE",
  "NAME",
  "STATUS",
  "TYPE",
  "CODE",
  "SEQ_NUM",
  "LINE_NUM",
  "LINE_NUMBER",
  "SEQUENCE_NUMBER",
  "VERSION_NUMBER",
  "ENABLED_FLAG",
]);

const EXCLUDED_SUFFIX_RE =
  /(_GT|_T|_TMP|_TEMP|_INT|_INTERFACE|_STG|_STAGE|_HIST|_HISTORY|_ARC|_ARCHIVE|_LOG|_ERR|_ERROR|_DEBUG|_BKP|_BAK|_OLD|_COPY|_V|_VL|_)$/;

// Canonical Oracle Fusion cross-module master entities whose surrogate PKs are globally unambiguous
const ENTERPRISE_CORE_HUBS = [
  { table: "GL_CODE_COMBINATIONS", cols: ["CODE_COMBINATION_ID"] },
  { table: "GL_LEDGERS", cols: ["LEDGER_ID"] },
  { table: "GL_ENCUMBRANCE_TYPES_B", cols: ["ENCUMBRANCE_TYPE_ID"] },
  { table: "XLE_ENTITY_PROFILES", cols: ["LEGAL_ENTITY_ID"] },
  { table: "HZ_PARTIES", cols: ["PARTY_ID"], excludeChildren: new Set(["XLA_AE_LINES"]) },
  { table: "HZ_PARTY_SITES", cols: ["PARTY_SITE_ID"], excludeChildren: new Set(["XLA_AE_LINES"]) },
  { table: "HZ_CUST_ACCOUNTS", cols: ["CUST_ACCOUNT_ID"] },
  { table: "POZ_SUPPLIERS", cols: ["VENDOR_ID"] },
  { table: "POZ_SUPPLIER_SITES_ALL_M", cols: ["VENDOR_SITE_ID"] },
  { table: "PER_PERSONS", cols: ["PERSON_ID"] },
  { table: "PO_HEADERS_ALL", cols: ["PO_HEADER_ID"] },
  { table: "PO_LINES_ALL", cols: ["PO_LINE_ID"] },
  { table: "AP_INVOICES_ALL", cols: ["INVOICE_ID"] },
  { table: "RA_CUSTOMER_TRX_ALL", cols: ["CUSTOMER_TRX_ID"] },
  { table: "PJF_PROJECTS_ALL_B", cols: ["PROJECT_ID"] },
  { table: "EGP_SYSTEM_ITEMS_B", cols: ["INVENTORY_ITEM_ID", "ORGANIZATION_ID"] },
];

function isExcludedTable(name) {
  return EXCLUDED_SUFFIX_RE.test(name) || name.includes("_INT_") || name.includes("_TMP_");
}

function getPrefixModule(tableName) {
  const prefix = tableName.split("_")[0] || tableName;
  // Pair PER and HR for Core HCM (HR_ALL_ORGANIZATION_UNITS_F <-> PER_ALL_ASSIGNMENTS_M)
  if (prefix === "HR" || prefix === "PER") return "PER_HR";
  return prefix;
}

function keyMatchesParentName(parentName, corePk) {
  const tableTokens = parentName
    .split("_")
    .filter((t) => t.length >= 3 && !["ALL", "FUSION", "ORA", "FND"].includes(t));

  for (const col of corePk) {
    if (!/(_ID|_NUM|_NUMBER|_CODE|_KEY)$/.test(col)) continue;
    const stemTokens = col
      .replace(/(_ID|_NUM|_NUMBER|_CODE|_KEY)$/, "")
      .split("_")
      .filter((t) => t.length >= 3);

    for (const st of stemTokens) {
      for (const tt of tableTokens) {
        const a = st.replace(/IES$/, "Y").replace(/S$/, "");
        const b = tt.replace(/IES$/, "Y").replace(/S$/, "");
        if (a.length >= 3 && b.length >= 3 && (b.startsWith(a) || a.startsWith(b))) {
          return true;
        }
      }
    }
  }
  return false;
}

function parentRank(name) {
  let score = 0;
  if (name.endsWith("_TL")) score += 60;
  if (/_(EIT|EFF|EXT|LEG|DDF|ATTR|EXTRA|CATEGORY)/.test(name)) score += 50;
  if (name.endsWith("_F")) score += 8;
  if (name.endsWith("_M")) score += 6;
  if (name.endsWith("_ALL")) score += 4;
  if (name.endsWith("_B")) score -= 4;
  return score * 1000 + name.length;
}

export function buildPkMatches(db) {
  const t0 = Date.now();

  db.exec("DELETE FROM relationships WHERE rel_type = 'PK_MATCH'");

  const objects = db
    .prepare(
      "SELECT name, app_short_name, pk_columns, status FROM objects WHERE object_type = 'T'"
    )
    .all();

  const existingFkPairs = new Set();
  for (const r of db
    .prepare(
      "SELECT source_table, target_table FROM relationships WHERE rel_type IN ('FK', 'BIP_JOIN', 'VIEW_JOIN')"
    )
    .all()) {
    existingFkPairs.add(`${r.source_table}::${r.target_table}`);
    existingFkPairs.add(`${r.target_table}::${r.source_table}`);
  }

  const moduleTables = new Map();
  const realTables = [];
  const realTableSet = new Set();
  const corePkByTable = new Map();

  for (const obj of objects) {
    if (obj.status === "Obsolete") continue;
    if (isExcludedTable(obj.name)) continue;
    realTableSet.add(obj.name);

    let pk = [];
    try {
      pk = JSON.parse(obj.pk_columns || "[]");
    } catch {
      pk = [];
    }
    const corePk = pk.filter((c) => !DATE_EFFECTIVE_COLS.has(c));
    corePkByTable.set(obj.name, corePk);

    const entry = { name: obj.name, app: obj.app_short_name, corePk };
    realTables.push(entry);

    const mod = getPrefixModule(obj.name);
    if (!moduleTables.has(mod)) moduleTables.set(mod, []);
    moduleTables.get(mod).push(entry);
  }

  console.log("Loading column index and Oracle data types for real Fusion tables...");
  const tableCols = new Map(); // tableName -> Map<colName, baseType>
  const globalColToTables = new Map();
  const colRows = db
    .prepare(
      `SELECT c.table_name, c.column_name, c.data_type
       FROM columns c
       JOIN objects o ON o.name = c.table_name
       WHERE o.object_type = 'T'`
    )
    .all();

  for (const r of colRows) {
    if (!realTableSet.has(r.table_name)) continue;
    let map = tableCols.get(r.table_name);
    if (!map) {
      map = new Map();
      tableCols.set(r.table_name, map);
    }
    map.set(r.column_name, baseOracleType(r.data_type));

    let gList = globalColToTables.get(r.column_name);
    if (!gList) {
      gList = [];
      globalColToTables.set(r.column_name, gList);
    }
    gList.push(r.table_name);
  }

  const insertRel = db.prepare(`
    INSERT OR IGNORE INTO relationships
      (source_table, source_columns, target_table, target_columns, rel_type, cardinality, confidence, source_ref, join_condition)
    VALUES (?, ?, ?, ?, 'PK_MATCH', ?, 'EXACT', ?, ?)
  `);

  let sameModCount = 0;
  let crossModCount = 0;

  db.exec("BEGIN");
  try {
    // PASS 1: Strict same-prefix primary key matching (ofjdbc NAM_ algorithm)
    for (const [, tables] of moduleTables) {
      const pkOwners = new Map();
      for (const t of tables) {
        if (t.corePk.length === 0 || t.corePk.length > 3) continue;
        if (
          t.corePk.length === 1 &&
          GENERIC_SINGLE_COLS.has(t.corePk[0]) &&
          !(t.corePk[0] === "ORGANIZATION_ID" && t.name === "HR_ALL_ORGANIZATION_UNITS_F")
        ) {
          continue;
        }
        if (!keyMatchesParentName(t.name, t.corePk)) continue;
        const sig = [...t.corePk].sort().join(",");
        if (!pkOwners.has(sig)) pkOwners.set(sig, []);
        pkOwners.get(sig).push(t);
      }

      const canonicalParents = [];
      for (const [, owners] of pkOwners) {
        owners.sort((a, b) => parentRank(a.name) - parentRank(b.name));
        if (owners.length > 5) continue;
        canonicalParents.push(owners[0]);
      }

      const colToTables = new Map();
      for (const t of tables) {
        const cols = tableCols.get(t.name);
        if (!cols) continue;
        for (const c of cols.keys()) {
          let list = colToTables.get(c);
          if (!list) {
            list = [];
            colToTables.set(c, list);
          }
          list.push(t);
        }
      }

      for (const parent of canonicalParents) {
        const pkCols = parent.corePk;
        const parentCols = tableCols.get(parent.name);
        if (!parentCols) continue;
        const candidates = colToTables.get(pkCols[0]) || [];
        for (const child of candidates) {
          if (child.name === parent.name) continue;
          if (existingFkPairs.has(`${child.name}::${parent.name}`)) continue;

          const childCols = tableCols.get(child.name);
          if (
            !childCols ||
            !pkCols.every((c) => {
              if (!childCols.has(c)) return false;
              const ct = childCols.get(c);
              const pt = parentCols.get(c);
              return !ct || !pt || ct === pt;
            })
          ) {
            continue;
          }

          const samePk =
            child.corePk.length === pkCols.length &&
            pkCols.every((c) => child.corePk.includes(c));
          if (samePk && parentRank(child.name) < parentRank(parent.name)) continue;

          const card = samePk ? "1:1" : "N:1";
          const joinCond = pkCols
            .map((c) => `${child.name}.${c} = ${parent.name}.${c}`)
            .join(" AND ");
          const colJson = JSON.stringify(pkCols);

          const info = insertRel.run(
            child.name,
            colJson,
            parent.name,
            colJson,
            card,
            "ofjdbc-rule:same-module-pk",
            joinCond
          );
          if (info.changes > 0) {
            sameModCount++;
            existingFkPairs.add(`${child.name}::${parent.name}`);
            existingFkPairs.add(`${parent.name}::${child.name}`);
          }
        }
      }
    }

    // PASS 2: Cross-module Oracle Fusion Enterprise Core Hubs (GL_CODE_COMBINATIONS, GL_LEDGERS, EGP_SYSTEM_ITEMS_B, etc.)
    for (const hub of ENTERPRISE_CORE_HUBS) {
      if (!realTableSet.has(hub.table)) continue;
      const hubCols = tableCols.get(hub.table);
      if (!hubCols) continue;
      const candidates = globalColToTables.get(hub.cols[0]) || [];
      const colJson = JSON.stringify(hub.cols);

      for (const childName of candidates) {
        if (childName === hub.table) continue;
        if (hub.excludeChildren?.has(childName)) continue;
        if (existingFkPairs.has(`${childName}::${hub.table}`)) continue;

        const childCols = tableCols.get(childName);
        if (
          !childCols ||
          !hub.cols.every((c) => {
            if (!childCols.has(c)) return false;
            const ct = childCols.get(c);
            const ht = hubCols.get(c);
            return !ct || !ht || ct === ht;
          })
        ) {
          continue;
        }

        const childPk = corePkByTable.get(childName) || [];
        const samePk =
          childPk.length === hub.cols.length && hub.cols.every((c) => childPk.includes(c));
        const card = samePk ? "1:1" : "N:1";
        const joinCond = hub.cols
          .map((c) => `${childName}.${c} = ${hub.table}.${c}`)
          .join(" AND ");

        const info = insertRel.run(
          childName,
          colJson,
          hub.table,
          colJson,
          card,
          "ofjdbc-rule:enterprise-core-pk",
          joinCond
        );
        if (info.changes > 0) {
          crossModCount++;
          existingFkPairs.add(`${childName}::${hub.table}`);
          existingFkPairs.add(`${hub.table}::${childName}`);
        }
      }
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  console.log(
    `Built ${sameModCount} same-module + ${crossModCount} cross-module core PK_MATCH links (${
      sameModCount + crossModCount
    } total) in ${((Date.now() - t0) / 1000).toFixed(2)}s.`
  );
  return sameModCount + crossModCount;
}

if (
  import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("build-pk-matches.mjs")
) {
  const db = new DatabaseSync(SQLITE_PATH);
  db.exec("PRAGMA busy_timeout = 10000;");
  buildPkMatches(db);
  db.close();
}
