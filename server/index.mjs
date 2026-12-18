import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { syncOedmForTable } from "../scripts/oedm-parser.mjs";

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = process.cwd();
const SQLITE_PATH = path.join(ROOT, "data", "fusion-meta.sqlite");
const DIST_DIR = path.join(ROOT, "dist");

if (!fs.existsSync(SQLITE_PATH)) {
  console.error(`ERROR: Metadata catalog not found at ${SQLITE_PATH}.`);
  console.error("Run: npm run build:meta && npm run seed:oedm");
  process.exit(1);
}

const db = new DatabaseSync(SQLITE_PATH);
db.exec("PRAGMA busy_timeout = 8000;");
db.exec("PRAGMA cache_size = -32000;");

// In-flight deduplication for on-demand Oracle OEDM syncs
const syncInFlight = new Map();

async function ensureOedmSynced(tableName) {
  const row = db
    .prepare("SELECT oedm_synced, oedm_url FROM objects WHERE name = ?")
    .get(tableName);
  if (!row || row.oedm_synced !== 0 || !row.oedm_url) return;

  if (syncInFlight.has(tableName)) {
    return syncInFlight.get(tableName);
  }
  const p = syncOedmForTable(db, tableName)
    .catch((err) => {
      console.warn(`[OEDM Sync] ${tableName} failed: ${err.message}`);
    })
    .finally(() => {
      syncInFlight.delete(tableName);
    });
  syncInFlight.set(tableName, p);
  return p;
}

const PRESETS = [
  {
    id: "ap-p2p",
    title: "Accounts Payable & Suppliers",
    pillar: "Financials",
    description: "Core AP invoice lifecycle linked to distributions, payment schedules, POs, suppliers, and ledgers.",
    tables: [
      "AP_INVOICES_ALL",
      "AP_INVOICE_LINES_ALL",
      "AP_INVOICE_DISTRIBUTIONS_ALL",
      "AP_PAYMENT_SCHEDULES_ALL",
      "POZ_SUPPLIERS",
      "HZ_PARTIES",
      "GL_LEDGERS",
      "PO_HEADERS_ALL",
    ],
  },
  {
    id: "po-procurement",
    title: "Procure-to-Pay (PO & Receipts)",
    pillar: "Procurement",
    description: "Purchase orders, lines, shipment schedules, distributions, suppliers, and receiving transactions.",
    tables: [
      "PO_HEADERS_ALL",
      "PO_LINES_ALL",
      "PO_LINE_LOCATIONS_ALL",
      "PO_DISTRIBUTIONS_ALL",
      "POZ_SUPPLIERS",
      "POZ_SUPPLIER_SITES_ALL_M",
      "RCV_SHIPMENT_LINES",
      "RCV_TRANSACTIONS",
    ],
  },
  {
    id: "gl-core",
    title: "General Ledger & Journals (GL)",
    pillar: "Financials",
    description: "GL ledgers, journal batches, headers, lines, code combinations, balances, period statuses, and import references.",
    tables: [
      "GL_LEDGERS",
      "GL_JE_BATCHES",
      "GL_JE_HEADERS",
      "GL_JE_LINES",
      "GL_CODE_COMBINATIONS",
      "GL_BALANCES",
      "GL_PERIOD_STATUSES",
      "GL_IMPORT_REFERENCES",
    ],
  },
  {
    id: "ar-o2c",
    title: "Receivables & Trading Community (AR/TCA)",
    pillar: "Financials",
    description: "Customer transactions, lines, GL distributions, receipts, and Trading Community parties & accounts.",
    tables: [
      "RA_CUSTOMER_TRX_ALL",
      "RA_CUSTOMER_TRX_LINES_ALL",
      "RA_CUST_TRX_LINE_GL_DIST_ALL",
      "AR_PAYMENT_SCHEDULES_ALL",
      "AR_CASH_RECEIPTS_ALL",
      "HZ_CUST_ACCOUNTS",
      "HZ_PARTIES",
      "HZ_PARTY_SITES",
    ],
  },
  {
    id: "hcm-core",
    title: "Core HCM Worker & Assignments (PER/HR)",
    pillar: "HCM",
    description: "Core person hub linked to date-effective people, assignments, periods of service, jobs, grades, and organizations.",
    tables: [
      "PER_PERSONS",
      "PER_ALL_PEOPLE_F",
      "PER_ALL_ASSIGNMENTS_M",
      "PER_PERIODS_OF_SERVICE",
      "PER_JOBS_F",
      "PER_GRADES_F",
      "HR_ALL_ORGANIZATION_UNITS_F",
    ],
  },
  {
    id: "xla-subledger",
    title: "Subledger Accounting & GL (XLA/GL)",
    pillar: "Financials",
    description: "XLA transaction entities, accounting events, AE headers, AE lines, distribution links, code combinations, and ledgers.",
    tables: [
      "XLA_TRANSACTION_ENTITIES",
      "XLA_EVENTS",
      "XLA_AE_HEADERS",
      "XLA_AE_LINES",
      "XLA_DISTRIBUTION_LINKS",
      "GL_CODE_COMBINATIONS",
      "GL_LEDGERS",
      "XLA_LEDGER_OPTIONS",
    ],
  },
  {
    id: "fa-assets",
    title: "Fixed Assets (FA)",
    pillar: "Financials",
    description: "Asset additions, books, depreciation methods, categories, distributions, locations, expense accounts, and assigned employees.",
    tables: [
      "FA_ADDITIONS_B",
      "FA_ADDITIONS_TL",
      "FA_BOOKS",
      "FA_METHODS",
      "FA_CATEGORIES_B",
      "FA_CATEGORY_BOOKS",
      "FA_DISTRIBUTION_HISTORY",
      "FA_LOCATIONS",
      "GL_CODE_COMBINATIONS",
      "PER_PERSONS",
    ],
  },
  {
    id: "scm-order-inv",
    title: "SCM Order Management (DOO)",
    pillar: "SCM",
    description: "Distributed Order Orchestration headers, lines, source orders, holds, addresses, order states, and document references.",
    tables: [
      "DOO_HEADERS_ALL",
      "DOO_LINES_ALL",
      "DOO_SOURCE_ORDERS",
      "DOO_HOLD_INSTANCES",
      "DOO_ORDER_ADDRESSES",
      "DOO_ORDER_STATES",
      "DOO_DOCUMENT_REFERENCES",
    ],
  },
  {
    id: "projects-core",
    title: "Project Portfolio & Billing (PJF/PJB)",
    pillar: "Projects",
    description: "Project definitions linked to project elements, types, statuses, billing events, contract links, and plan versions.",
    tables: [
      "PJF_PROJECTS_ALL_B",
      "PJF_PROJ_ELEMENTS_B",
      "PJF_PROJECT_TYPES_B",
      "PJF_PROJECT_STATUSES_B",
      "PJB_BILLING_EVENTS",
      "PJB_CNTRCT_PROJ_LINKS",
      "PJO_PLAN_VERSIONS_B",
    ],
  },
];

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function hydrateRelationship(row) {
  return {
    id: row.id,
    sourceTable: row.source_table,
    sourceColumns: JSON.parse(row.source_columns || "[]"),
    targetTable: row.target_table,
    targetColumns: JSON.parse(row.target_columns || "[]"),
    relType: row.rel_type,
    cardinality: row.cardinality,
    confidence: row.confidence,
    sourceRef: row.source_ref,
    joinCondition: row.join_condition,
  };
}

function makeShortAlias(tableName, usedAliases) {
  const parts = tableName.split("_").filter(Boolean);
  let candidate = parts
    .map((p) => p[0])
    .join("")
    .toLowerCase();
  if (candidate.length < 2) candidate = tableName.slice(0, 3).toLowerCase();
  if (candidate.length > 5) candidate = candidate.slice(0, 5);
  // Avoid common Oracle reserved words
  const reserved = new Set(["as", "in", "is", "by", "on", "or", "to", "at", "of", "no", "all", "set", "end"]);
  if (reserved.has(candidate)) candidate += "1";
  let finalAlias = candidate;
  let n = 2;
  while (usedAliases.has(finalAlias)) {
    finalAlias = `${candidate}${n++}`;
  }
  usedAliases.add(finalAlias);
  return finalAlias;
}

/**
 * Generates accurate, copy-ready Oracle SQL JOIN statement from validated relationships.
 * Supports:
 *  - syntax: "ansi" (New ANSI JOIN ... ON) or "oracle" (Old Oracle comma FROM ... WHERE (+))
 *  - joinType: default "INNER JOIN" | "LEFT OUTER JOIN"
 *  - joinOverrides: Record<tableName, "INNER JOIN" | "LEFT OUTER JOIN"> per joined table
 *  - selectedColumns: Record<tableName, string[]> custom SELECT column list per table
 */
function buildSqlJoin(
  tables,
  {
    syntax = "ansi",
    joinType = "INNER JOIN",
    joinOverrides = {},
    selectedColumns = {},
    customEdges = [],
    includeEffectiveDate = true,
    maxColumnsPerTable = 4,
    includePkMatches = true,
  } = {}
) {
  const cleanTables = [...new Set(tables.map((t) => String(t).toUpperCase().trim()))].filter(Boolean);
  if (cleanTables.length === 0) {
    return {
      sql: "-- Add one or more Oracle Fusion tables to the canvas to generate SQL.",
      warnings: [],
      edgeCount: 0,
      joins: [],
      connectedTables: [],
      disconnectedTables: [],
      aliases: {},
    };
  }

  const cleanTableSet = new Set(cleanTables);
  const placeholders = cleanTables.map(() => "?").join(",");
  const allowedRelTypes = includePkMatches
    ? "('FK', 'BIP_JOIN', 'VIEW_JOIN', 'PK_MATCH')"
    : "('FK', 'BIP_JOIN', 'VIEW_JOIN')";

  const dbRels = db
    .prepare(
      `SELECT * FROM relationships
       WHERE rel_type IN ${allowedRelTypes}
         AND source_table IN (${placeholders})
         AND target_table IN (${placeholders})
         AND source_table != target_table`
    )
    .all(...cleanTables, ...cleanTables)
    .map(hydrateRelationship);

  // Merge user-defined custom joins (validated to belong to currently selected canvas tables)
  const sanitizedCustom = (Array.isArray(customEdges) ? customEdges : [])
    .filter(
      (e) =>
        e &&
        cleanTableSet.has(String(e.sourceTable || "").toUpperCase()) &&
        cleanTableSet.has(String(e.targetTable || "").toUpperCase()) &&
        e.sourceTable !== e.targetTable &&
        Array.isArray(e.sourceColumns) &&
        Array.isArray(e.targetColumns) &&
        e.sourceColumns.length > 0 &&
        e.sourceColumns.length === e.targetColumns.length
    )
    .map((e, i) => ({
      id: -1000 - i,
      sourceTable: String(e.sourceTable).toUpperCase(),
      sourceColumns: e.sourceColumns.map((c) => String(c).toUpperCase()),
      targetTable: String(e.targetTable).toUpperCase(),
      targetColumns: e.targetColumns.map((c) => String(c).toUpperCase()),
      relType: "CUSTOM",
      cardinality: e.cardinality || "N:1",
      confidence: "EXACT",
      sourceRef: "user-custom",
      joinCondition: e.sourceColumns
        .map(
          (sc, idx) =>
            `${String(e.sourceTable).toUpperCase()}.${String(sc).toUpperCase()} = ${String(
              e.targetTable
            ).toUpperCase()}.${String(e.targetColumns[idx]).toUpperCase()}`
        )
        .join(" AND "),
    }));

  const relRows = [...sanitizedCustom, ...dbRels];

  const usedAliases = new Set();
  const aliasMap = new Map();
  for (const t of cleanTables) {
    aliasMap.set(t, makeShortAlias(t, usedAliases));
  }

  // Prefer user's explicit CUSTOM joins, then official OEDM FK > BIP_JOIN > VIEW_JOIN > PK_MATCH
  const relPriority = { CUSTOM: 0, FK: 1, BIP_JOIN: 2, VIEW_JOIN: 3, PK_MATCH: 4 };
  const adj = new Map();
  for (const t of cleanTables) adj.set(t, []);
  const sortedRels = [...relRows].sort((a, b) => {
    const pa = relPriority[a.relType] || 9;
    const pb = relPriority[b.relType] || 9;
    if (pa !== pb) return pa - pb;
    if (a.confidence === "EXACT" && b.confidence !== "EXACT") return -1;
    if (b.confidence === "EXACT" && a.confidence !== "EXACT") return 1;
    return a.id - b.id;
  });

  for (const r of sortedRels) {
    adj.get(r.sourceTable)?.push({ neighbor: r.targetTable, rel: r });
    adj.get(r.targetTable)?.push({ neighbor: r.sourceTable, rel: r });
  }

  const root = [...cleanTables].sort(
    (a, b) => (adj.get(b)?.length || 0) - (adj.get(a)?.length || 0)
  )[0];

  const visited = new Set([root]);
  const orderedJoins = [];
  const queue = [root];

  while (queue.length > 0) {
    const curr = queue.shift();
    for (const edge of adj.get(curr) || []) {
      if (!visited.has(edge.neighbor)) {
        visited.add(edge.neighbor);
        orderedJoins.push({ from: curr, to: edge.neighbor, rel: edge.rel });
        queue.push(edge.neighbor);
      }
    }
  }

  const disconnected = cleanTables.filter((t) => !visited.has(t));
  const warnings = [];
  const defaultJoin = joinType === "LEFT OUTER JOIN" ? "LEFT OUTER JOIN" : "INNER JOIN";
  const hasCustomSelection = Object.values(selectedColumns || {}).some(
    (arr) => Array.isArray(arr) && arr.length > 0
  );

  const hasEffColsStmt = db.prepare(
    "SELECT COUNT(*) as c FROM columns WHERE table_name = ? AND column_name IN ('EFFECTIVE_START_DATE', 'EFFECTIVE_END_DATE')"
  );
  const getColsStmt = db.prepare(
    `SELECT column_name, is_pk FROM columns
     WHERE table_name = ?
     ORDER BY is_pk DESC, ordinal ASC
     LIMIT ?`
  );

  // Build SELECT column list (respect user's custom checked fields when provided)
  const selectCols = [];
  const activeTablesOrdered = [root, ...orderedJoins.map((j) => j.to)];
  for (const t of activeTablesOrdered) {
    const alias = aliasMap.get(t);
    const picked = Array.isArray(selectedColumns?.[t]) ? selectedColumns[t] : [];
    if (hasCustomSelection) {
      for (const colName of picked) {
        selectCols.push(`    ${alias}.${colName}`);
      }
    } else {
      const cols = getColsStmt.all(t, maxColumnsPerTable);
      if (cols.length > 0) {
        for (const c of cols) selectCols.push(`    ${alias}.${c.column_name}`);
      } else {
        selectCols.push(`    ${alias}.*`);
      }
    }
  }
  if (selectCols.length === 0) {
    selectCols.push(`    ${aliasMap.get(root)}.*`);
  }

  const joinSummary = [];
  const lines = [];
  const isOldOracle = syntax === "oracle";

  lines.push("SELECT");
  lines.push(selectCols.join(",\n"));

  if (!isOldOracle) {
    // NEW STYLE: ANSI INNER JOIN / LEFT OUTER JOIN ... ON ...
    lines.push(`FROM ${root} ${aliasMap.get(root)}`);

    for (const j of orderedJoins) {
      const srcA = aliasMap.get(j.rel.sourceTable);
      const tgtA = aliasMap.get(j.rel.targetTable);
      const toAlias = aliasMap.get(j.to);
      const effectiveJoin =
        joinOverrides?.[j.to] === "LEFT OUTER JOIN" || joinOverrides?.[j.to] === "INNER JOIN"
          ? joinOverrides[j.to]
          : defaultJoin;

      let condText = "";
      if (j.rel.confidence === "EXACT" && j.rel.targetColumns.length === j.rel.sourceColumns.length) {
        const conds = j.rel.sourceColumns.map(
          (sc, i) => `${srcA}.${sc} = ${tgtA}.${j.rel.targetColumns[i]}`
        );
        condText = conds.join(" AND ");
        if (includeEffectiveDate && j.to.endsWith("_F") && hasEffColsStmt.get(j.to)?.c === 2) {
          conds.push(
            `TRUNC(SYSDATE) BETWEEN ${toAlias}.EFFECTIVE_START_DATE AND ${toAlias}.EFFECTIVE_END_DATE`
          );
        }
        lines.push(`${effectiveJoin} ${j.to} ${toAlias}`);
        lines.push(`    ON ${conds.join("\n   AND ")}`);
      } else {
        warnings.push(
          `Oracle OEDM documents FK ${j.rel.sourceTable}(${j.rel.sourceColumns.join(", ")}) -> ${j.rel.targetTable}, but target key column requires manual verification.`
        );
        condText = `${srcA}.${j.rel.sourceColumns[0]} = ${tgtA}.<VERIFY_PK>`;
        lines.push(`${effectiveJoin} ${j.to} ${toAlias}`);
        lines.push(`    ON ${srcA}.${j.rel.sourceColumns[0]} = ${tgtA}./* VERIFY_PK_COLUMN */`);
      }

      joinSummary.push({
        from: j.from,
        to: j.to,
        joinType: effectiveJoin,
        relType: j.rel.relType,
        condition: condText,
      });
    }

    if (includeEffectiveDate && root.endsWith("_F") && hasEffColsStmt.get(root)?.c === 2) {
      const ra = aliasMap.get(root);
      lines.push(`WHERE TRUNC(SYSDATE) BETWEEN ${ra}.EFFECTIVE_START_DATE AND ${ra}.EFFECTIVE_END_DATE`);
    }
  } else {
    // OLD STYLE: Oracle comma-separated FROM + WHERE with (+) on outer-joined side
    const fromEntries = activeTablesOrdered.map((t) => `${t} ${aliasMap.get(t)}`);
    lines.push("FROM " + fromEntries.join(",\n     "));

    const whereConds = [];
    for (const j of orderedJoins) {
      const srcA = aliasMap.get(j.rel.sourceTable);
      const tgtA = aliasMap.get(j.rel.targetTable);
      const toAlias = aliasMap.get(j.to);
      const effectiveJoin =
        joinOverrides?.[j.to] === "LEFT OUTER JOIN" || joinOverrides?.[j.to] === "INNER JOIN"
          ? joinOverrides[j.to]
          : defaultJoin;
      const isOuter = effectiveJoin === "LEFT OUTER JOIN";

      let condText = "";
      if (j.rel.confidence === "EXACT" && j.rel.targetColumns.length === j.rel.sourceColumns.length) {
        const pairConds = j.rel.sourceColumns.map((sc, i) => {
          const leftExpr = `${srcA}.${sc}${isOuter && j.rel.sourceTable === j.to ? "(+)" : ""}`;
          const rightExpr = `${tgtA}.${j.rel.targetColumns[i]}${
            isOuter && j.rel.targetTable === j.to ? "(+)" : ""
          }`;
          return `${leftExpr} = ${rightExpr}`;
        });
        condText = pairConds.join(" AND ");
        whereConds.push(...pairConds);
        if (includeEffectiveDate && j.to.endsWith("_F") && hasEffColsStmt.get(j.to)?.c === 2) {
          const plus = isOuter ? "(+)" : "";
          whereConds.push(
            `TRUNC(SYSDATE) BETWEEN ${toAlias}.EFFECTIVE_START_DATE${plus} AND ${toAlias}.EFFECTIVE_END_DATE${plus}`
          );
        }
      } else {
        warnings.push(
          `Oracle OEDM documents FK ${j.rel.sourceTable}(${j.rel.sourceColumns.join(", ")}) -> ${j.rel.targetTable}, but target key column requires manual verification.`
        );
        const plus = isOuter ? "(+)" : "";
        condText = `${srcA}.${j.rel.sourceColumns[0]} = ${tgtA}.<VERIFY_PK>${plus}`;
        whereConds.push(`${srcA}.${j.rel.sourceColumns[0]} = ${tgtA}./* VERIFY_PK_COLUMN */${plus}`);
      }

      joinSummary.push({
        from: j.from,
        to: j.to,
        joinType: effectiveJoin,
        relType: j.rel.relType,
        condition: condText,
      });
    }

    if (includeEffectiveDate && root.endsWith("_F") && hasEffColsStmt.get(root)?.c === 2) {
      const ra = aliasMap.get(root);
      whereConds.push(`TRUNC(SYSDATE) BETWEEN ${ra}.EFFECTIVE_START_DATE AND ${ra}.EFFECTIVE_END_DATE`);
    }

    if (whereConds.length > 0) {
      lines.push("WHERE " + whereConds.join("\n  AND "));
    }
  }

  lines.push("FETCH FIRST 100 ROWS ONLY;");

  if (disconnected.length > 0) {
    warnings.push(
      `No direct join path connects: ${disconnected.join(", ")} to ${root} among the currently selected tables.`
    );
  }

  return {
    sql: lines.join("\n"),
    warnings,
    edgeCount: orderedJoins.length,
    joins: joinSummary,
    connectedTables: activeTablesOrdered,
    disconnectedTables: disconnected,
    aliases: Object.fromEntries(aliasMap),
  };
}

/**
 * Find shortest join path (up to 4 hops) between any two tables or views using BFS.
 * Generic view support: if either endpoint is a View (object_type = 'V'), also traverses
 * its official Oracle VIEW_SOURCE base tables so views connect cleanly to tables.
 */
function findShortestJoinPath(fromTable, toTable, maxHops = 4, includePkMatches = true) {
  const start = fromTable.toUpperCase().trim();
  const goal = toTable.toUpperCase().trim();
  if (start === goal) return { found: true, tables: [start], edges: [] };

  const allowedTypes = includePkMatches
    ? "('FK', 'BIP_JOIN', 'VIEW_JOIN', 'PK_MATCH', 'VIEW_SOURCE')"
    : "('FK', 'BIP_JOIN', 'VIEW_JOIN', 'VIEW_SOURCE')";

  const getAdjStmt = db.prepare(`
    SELECT * FROM relationships
    WHERE rel_type IN ${allowedTypes} AND confidence = 'EXACT'
      AND (source_table = ? OR target_table = ?)
      AND source_table != target_table
    ORDER BY CASE rel_type WHEN 'FK' THEN 1 WHEN 'BIP_JOIN' THEN 2 WHEN 'VIEW_JOIN' THEN 3 WHEN 'PK_MATCH' THEN 4 ELSE 5 END
  `);

  const visited = new Set([start]);
  const queue = [{ table: start, pathTables: [start], pathEdges: [] }];

  while (queue.length > 0) {
    const curr = queue.shift();
    if (curr.pathEdges.length >= maxHops) continue;

    const rows = getAdjStmt.all(curr.table, curr.table);
    for (const r of rows) {
      // Only traverse VIEW_SOURCE edges when stepping directly out of start or directly into goal
      const next = r.source_table === curr.table ? r.target_table : r.source_table;
      if (r.rel_type === "VIEW_SOURCE" && curr.table !== start && next !== goal) {
        continue;
      }
      if (visited.has(next)) continue;
      const hydrated = hydrateRelationship(r);
      const nextTables = [...curr.pathTables, next];
      const nextEdges = [...curr.pathEdges, hydrated];
      if (next === goal) {
        return { found: true, tables: nextTables, edges: nextEdges };
      }
      visited.add(next);
      queue.push({ table: next, pathTables: nextTables, pathEdges: nextEdges });
    }
  }
  return { found: false, tables: [], edges: [] };
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      res.end();
      return;
    }

    const url = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = url.pathname;

    // 1. GET /api/stats
    if (req.method === "GET" && pathname === "/api/stats") {
      const stats = {
        totalObjects: db.prepare("SELECT COUNT(*) as c FROM objects").get().c,
        totalTables: db.prepare("SELECT COUNT(*) as c FROM objects WHERE object_type='T'").get().c,
        totalViews: db.prepare("SELECT COUNT(*) as c FROM objects WHERE object_type='V'").get().c,
        totalColumns: db.prepare("SELECT COUNT(*) as c FROM columns").get().c,
        oedmDocumented: db.prepare("SELECT COUNT(*) as c FROM objects WHERE oedm_url IS NOT NULL").get().c,
        oedmSynced: db.prepare("SELECT COUNT(*) as c FROM objects WHERE oedm_synced = 1").get().c,
        totalRelationships: db.prepare("SELECT COUNT(*) as c FROM relationships").get().c,
        verifiedFkRelationships: db.prepare("SELECT COUNT(*) as c FROM relationships WHERE rel_type IN ('FK','BIP_JOIN','VIEW_JOIN','VIEW_SOURCE')").get().c,
        pkMatchRelationships: db.prepare("SELECT COUNT(*) as c FROM relationships WHERE rel_type = 'PK_MATCH'").get().c,
        exactRelationships: db.prepare("SELECT COUNT(*) as c FROM relationships WHERE confidence='EXACT'").get().c,
        pillars: db
          .prepare("SELECT pillar, COUNT(*) as count FROM objects GROUP BY pillar ORDER BY count DESC")
          .all(),
      };
      return sendJson(res, 200, stats);
    }

    // 2. GET /api/modules
    if (req.method === "GET" && pathname === "/api/modules") {
      const pillar = url.searchParams.get("pillar");
      const rows = pillar && pillar !== "ALL"
        ? db
            .prepare(
              `SELECT app_short_name as app, pillar, COUNT(*) as count
               FROM objects WHERE pillar = ?
               GROUP BY app_short_name, pillar ORDER BY count DESC LIMIT 80`
            )
            .all(pillar)
        : db
            .prepare(
              `SELECT app_short_name as app, COUNT(*) as count
               FROM objects
               GROUP BY app_short_name ORDER BY count DESC LIMIT 80`
            )
            .all();
      return sendJson(res, 200, { modules: rows });
    }

    // 3. GET /api/presets
    if (req.method === "GET" && pathname === "/api/presets") {
      return sendJson(res, 200, { presets: PRESETS });
    }

    // 4. GET /api/search
    if (req.method === "GET" && pathname === "/api/search") {
      const q = (url.searchParams.get("q") || "").trim();
      const type = (url.searchParams.get("type") || "ALL").toUpperCase();
      const pillar = (url.searchParams.get("pillar") || "ALL").trim();
      const app = (url.searchParams.get("app") || "ALL").toUpperCase().trim();
      const mode = (url.searchParams.get("mode") || "objects").toLowerCase();
      const onlyWithRels = url.searchParams.get("onlyWithRels") === "1";
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 40), 1), 100);
      const offset = Math.max(Number(url.searchParams.get("offset") || 0), 0);

      const filters = [];
      const params = [];
      if (type === "T" || type === "V") {
        filters.push("o.object_type = ?");
        params.push(type);
      }
      if (pillar && pillar !== "ALL") {
        filters.push("o.pillar = ?");
        params.push(pillar);
      }
      if (app && app !== "ALL") {
        filters.push("o.app_short_name = ?");
        params.push(app);
      }
      if (onlyWithRels) {
        filters.push(
          "(EXISTS (SELECT 1 FROM relationships r WHERE r.source_table = o.name OR r.target_table = o.name))"
        );
      }

      const whereExtra = filters.length > 0 ? " AND " + filters.join(" AND ") : "";

      // Column-search mode: find tables containing a matching column name
      if (mode === "columns" && q.length >= 2) {
        const up = q.toUpperCase();
        const rows = db
          .prepare(
            `SELECT o.name, o.object_type, o.app_short_name, o.pillar, o.description,
                    o.column_count, o.oedm_url, o.oedm_synced,
                    c.column_name AS matched_column, c.data_type AS matched_type,
                    (SELECT COUNT(*) FROM relationships r WHERE r.source_table = o.name OR r.target_table = o.name) AS rel_count
             FROM columns c
             JOIN objects o ON o.name = c.table_name
             WHERE c.column_name LIKE ? ${whereExtra}
             GROUP BY o.name
             ORDER BY (c.column_name = ?) DESC, rel_count DESC, o.name ASC
             LIMIT ? OFFSET ?`
          )
          .all(`%${up}%`, ...params, up, limit, offset);
        return sendJson(res, 200, { results: rows, mode: "columns" });
      }

      // Empty query: return high-value connected/hub tables first
      if (!q) {
        const rows = db
          .prepare(
            `SELECT o.name, o.object_type, o.app_short_name, o.pillar, o.description,
                    o.column_count, o.oedm_url, o.oedm_synced,
                    (SELECT COUNT(*) FROM relationships r WHERE r.source_table = o.name OR r.target_table = o.name) AS rel_count
             FROM objects o
             WHERE 1=1 ${whereExtra}
             ORDER BY o.oedm_synced DESC, rel_count DESC, o.name ASC
             LIMIT ? OFFSET ?`
          )
          .all(...params, limit, offset);
        return sendJson(res, 200, { results: rows, mode: "objects" });
      }

      const up = q.toUpperCase();
      // Combine exact/prefix/substring match on name with FTS5 on descriptions
      const ftsTokens = q
        .replace(/[^\w\s]/g, " ")
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .map((t) => `"${t}"*`)
        .join(" AND ");

      const nameRows = db
        .prepare(
          `SELECT o.name, o.object_type, o.app_short_name, o.pillar, o.description,
                  o.column_count, o.oedm_url, o.oedm_synced,
                  (SELECT COUNT(*) FROM relationships r WHERE r.source_table = o.name OR r.target_table = o.name) AS rel_count,
                  CASE
                    WHEN o.name = ? THEN 1
                    WHEN o.name LIKE ? THEN 2
                    ELSE 3
                  END AS match_rank
           FROM objects o
           WHERE o.name LIKE ? ${whereExtra}
           ORDER BY match_rank ASC, rel_count DESC, o.name ASC
           LIMIT ? OFFSET ?`
        )
        .all(up, `${up}%`, `%${up}%`, ...params, limit, offset);

      let results = nameRows;
      if (results.length < limit && ftsTokens && offset === 0) {
        const seen = new Set(results.map((r) => r.name));
        try {
          const ftsRows = db
            .prepare(
              `SELECT o.name, o.object_type, o.app_short_name, o.pillar, o.description,
                      o.column_count, o.oedm_url, o.oedm_synced,
                      (SELECT COUNT(*) FROM relationships r WHERE r.source_table = o.name OR r.target_table = o.name) AS rel_count
               FROM objects_fts f
               JOIN objects o ON o.table_id = f.rowid
               WHERE objects_fts MATCH ? ${whereExtra}
               ORDER BY bm25(objects_fts), rel_count DESC
               LIMIT ?`
            )
            .all(ftsTokens, ...params, limit);
          for (const r of ftsRows) {
            if (!seen.has(r.name) && results.length < limit) {
              seen.add(r.name);
              results.push(r);
            }
          }
        } catch {
          // Ignore malformed FTS query gracefully
        }
      }

      return sendJson(res, 200, { results, mode: "objects" });
    }

    // 5. GET /api/tables/:name
    const tableMatch = pathname.match(/^\/api\/tables\/([A-Za-z0-9_$#]+)$/);
    if (req.method === "GET" && tableMatch) {
      const tableName = decodeURIComponent(tableMatch[1]).toUpperCase();
      const shouldSync = url.searchParams.get("sync") !== "0";
      const includePkMatches = url.searchParams.get("includePkMatches") !== "0";
      const relFilterSql = includePkMatches
        ? ""
        : "AND rel_type != 'PK_MATCH'";

      const exists = db.prepare("SELECT 1 FROM objects WHERE name = ?").get(tableName);
      if (!exists) {
        return sendJson(res, 404, { error: `Object '${tableName}' not found in Oracle Fusion catalog.` });
      }

      if (shouldSync) {
        await ensureOedmSynced(tableName);
      }

      const obj = db.prepare("SELECT * FROM objects WHERE name = ?").get(tableName);
      const cols = db
        .prepare(
          `SELECT column_name, data_type, width, nullable, ordinal, is_pk, is_uk, description
           FROM columns WHERE table_name = ? ORDER BY ordinal ASC`
        )
        .all(tableName);

      const outgoing = db
        .prepare(
          `SELECT * FROM relationships WHERE source_table = ? ${relFilterSql}
           ORDER BY CASE rel_type WHEN 'FK' THEN 1 WHEN 'BIP_JOIN' THEN 2 WHEN 'VIEW_JOIN' THEN 3 WHEN 'VIEW_SOURCE' THEN 4 ELSE 5 END, target_table`
        )
        .all(tableName)
        .map(hydrateRelationship);

      const incoming = db
        .prepare(
          `SELECT * FROM relationships WHERE target_table = ? AND source_table != ? ${relFilterSql}
           ORDER BY CASE rel_type WHEN 'FK' THEN 1 WHEN 'BIP_JOIN' THEN 2 WHEN 'VIEW_JOIN' THEN 3 WHEN 'VIEW_SOURCE' THEN 4 ELSE 5 END, source_table`
        )
        .all(tableName, tableName)
        .map(hydrateRelationship);

      const fkColSet = new Set();
      for (const r of outgoing) {
        for (const c of r.sourceColumns) fkColSet.add(c);
      }

      return sendJson(res, 200, {
        object: {
          ...obj,
          pk_columns: JSON.parse(obj.pk_columns || "[]"),
        },
        columns: cols.map((c) => ({
          ...c,
          nullable: Boolean(c.nullable),
          is_pk: Boolean(c.is_pk),
          is_uk: Boolean(c.is_uk),
          is_fk: fkColSet.has(c.column_name),
        })),
        relationships: {
          outgoing,
          incoming,
        },
      });
    }

    // 6. POST /api/diagram/graph — fetch hydrated nodes + all validated edges between canvas tables
    if (req.method === "POST" && pathname === "/api/diagram/graph") {
      const body = await readJsonBody(req);
      const rawTables = Array.isArray(body.tables) ? body.tables : [];
      const includePkMatches = body.includePkMatches !== false;
      const relFilterSql = includePkMatches ? "" : "AND rel_type != 'PK_MATCH'";
      const tableNames = [...new Set(rawTables.map((t) => String(t).toUpperCase().trim()))]
        .filter(Boolean)
        .slice(0, 60);

      if (tableNames.length === 0) {
        return sendJson(res, 200, { nodes: [], edges: [] });
      }

      // Trigger on-demand OEDM sync for any unsynced tables on the canvas (in parallel, bounded)
      await Promise.all(tableNames.map((t) => ensureOedmSynced(t)));

      const placeholders = tableNames.map(() => "?").join(",");
      const objects = db
        .prepare(`SELECT * FROM objects WHERE name IN (${placeholders})`)
        .all(...tableNames);

      const edges = db
        .prepare(
          `SELECT * FROM relationships
           WHERE source_table IN (${placeholders})
             AND target_table IN (${placeholders})
             ${relFilterSql}
           ORDER BY CASE rel_type WHEN 'FK' THEN 1 WHEN 'BIP_JOIN' THEN 2 WHEN 'VIEW_JOIN' THEN 3 WHEN 'VIEW_SOURCE' THEN 4 ELSE 5 END, confidence DESC, id ASC`
        )
        .all(...tableNames, ...tableNames)
        .map(hydrateRelationship);

      // Count total known neighbors per node (for the "+N expand" badge on each card)
      const neighborCountStmt = db.prepare(
        `SELECT COUNT(DISTINCT CASE WHEN source_table = ? THEN target_table ELSE source_table END) as cnt
         FROM relationships
         WHERE (source_table = ? OR target_table = ?)
           AND source_table != target_table
           ${relFilterSql}`
      );

      // All FK/BIP_JOIN/PK_MATCH columns per table
      const fkColsStmt = db.prepare(
        `SELECT source_columns FROM relationships WHERE source_table = ? AND rel_type IN ('FK', 'BIP_JOIN', 'VIEW_JOIN'${
          includePkMatches ? ", 'PK_MATCH'" : ""
        })`
      );

      const colsStmt = db.prepare(
        `SELECT column_name, data_type, width, nullable, ordinal, is_pk, is_uk, description
         FROM columns WHERE table_name = ? ORDER BY ordinal ASC`
      );

      const nodes = objects.map((o) => {
        const fkSet = new Set();
        for (const r of fkColsStmt.all(o.name)) {
          for (const c of JSON.parse(r.source_columns || "[]")) fkSet.add(c);
        }
        const cols = colsStmt.all(o.name).map((c) => ({
          ...c,
          nullable: Boolean(c.nullable),
          is_pk: Boolean(c.is_pk),
          is_uk: Boolean(c.is_uk),
          is_fk: fkSet.has(c.column_name),
        }));
        const totalNeighbors = neighborCountStmt.get(o.name, o.name, o.name)?.cnt || 0;
        return {
          name: o.name,
          objectType: o.object_type,
          appShortName: o.app_short_name,
          pillar: o.pillar,
          description: o.description,
          columnCount: o.column_count,
          pkColumns: JSON.parse(o.pk_columns || "[]"),
          oedmUrl: o.oedm_url,
          oedmSynced: o.oedm_synced,
          securedView: o.secured_view,
          totalNeighbors,
          columns: cols,
        };
      });

      return sendJson(res, 200, { nodes, edges });
    }

    // 7. POST /api/sql/join - generate accurate Oracle SQL join query for canvas tables
    if (req.method === "POST" && pathname === "/api/sql/join") {
      const body = await readJsonBody(req);
      const tables = Array.isArray(body.tables) ? body.tables : [];
      const result = buildSqlJoin(tables, {
        syntax: body.syntax === "oracle" ? "oracle" : "ansi",
        joinType: body.joinType || "INNER JOIN",
        joinOverrides: body.joinOverrides || {},
        selectedColumns: body.selectedColumns || {},
        customEdges: Array.isArray(body.customEdges) ? body.customEdges : [],
        includeEffectiveDate: body.includeEffectiveDate !== false,
        maxColumnsPerTable: Number(body.maxColumnsPerTable || 4),
        includePkMatches: body.includePkMatches !== false,
      });
      return sendJson(res, 200, result);
    }

    // 8. GET /api/path?from=TABLE_A&to=TABLE_B - shortest path between two tables or views
    if (req.method === "GET" && pathname === "/api/path") {
      const from = (url.searchParams.get("from") || "").toUpperCase().trim();
      const to = (url.searchParams.get("to") || "").toUpperCase().trim();
      const includePkMatches = url.searchParams.get("includePkMatches") !== "0";
      if (!from || !to) {
        return sendJson(res, 400, { error: "Both 'from' and 'to' query params are required." });
      }
      await Promise.all([ensureOedmSynced(from), ensureOedmSynced(to)]);
      const pathRes = findShortestJoinPath(from, to, 4, includePkMatches);
      return sendJson(res, 200, pathRes);
    }

    // Static file serving for production build (dist/)
    if (req.method === "GET" && fs.existsSync(DIST_DIR)) {
      const safePath = pathname === "/" ? "/index.html" : pathname;
      const fullPath = path.resolve(DIST_DIR, "." + safePath);
      if (fullPath.startsWith(DIST_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
      const indexHtml = path.join(DIST_DIR, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        fs.createReadStream(indexHtml).pipe(res);
        return;
      }
    }

    sendJson(res, 404, { error: "Endpoint not found" });
  } catch (err) {
    console.error("[Server Error]", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`FusionER Metadata & SQL API listening on http://${HOST}:${PORT}`);
});
