import type {
  CatalogStats,
  ColumnInfo,
  DiagramGraphResponse,
  DiagramPreset,
  PathResponse,
  RelationshipInfo,
  SearchItem,
  SqlJoinResponse,
  SqlJoinStep,
  TableDetailResponse,
  TableNodeData,
} from "./types";

type CatalogTuple = [
  string, // name
  "T" | "V", // objectType
  string, // app
  string, // pillar
  number, // colCount
  string[], // pkCols
  string, // oedmUrl
  number, // oedmSynced
  string, // securedView
  string // description
];

type RelTuple = [
  number, // id
  string, // sourceTable
  string[], // sourceColumns
  string, // targetTable
  string[], // targetColumns
  RelationshipInfo["relType"],
  string, // cardinality
  "EXACT" | "DOCUMENTED", // confidence
  string, // sourceRef
  string // joinCondition
];

type ColTuple = [
  string, // column_name
  string, // data_type
  number, // width
  number, // nullable (0|1)
  number, // ordinal
  number, // is_pk (0|1)
  number, // is_uk (0|1)
  string // description
];

interface CatalogObj {
  name: string;
  object_type: "T" | "V";
  app_short_name: string;
  pillar: string;
  column_count: number;
  pk_columns: string[];
  oedm_url: string | null;
  oedm_synced: number;
  secured_view: string | null;
  description: string;
}

const DATE_EFFECTIVE_COLS = new Set([
  "EFFECTIVE_START_DATE",
  "EFFECTIVE_END_DATE",
  "EFFECTIVE_SEQUENCE",
  "EFFECTIVE_LATEST_CHANGE",
]);

const PRESETS: DiagramPreset[] = [
  {
    id: "ap-p2p",
    title: "Accounts Payable & Suppliers",
    pillar: "Financials",
    description:
      "Core AP invoice lifecycle linked to distributions, payment schedules, POs, suppliers, and ledgers.",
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
    description:
      "Purchase orders, lines, shipment schedules, distributions, suppliers, and receiving transactions.",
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
    description:
      "GL ledgers, journal batches, headers, lines, code combinations, balances, period statuses, and import references.",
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
    description:
      "Customer transactions, lines, GL distributions, receipts, and Trading Community parties & accounts.",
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
    description:
      "Core person hub linked to date-effective people, assignments, periods of service, jobs, grades, and organizations.",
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
    description:
      "XLA transaction entities, accounting events, AE headers, AE lines, distribution links, code combinations, and ledgers.",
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
    description:
      "Asset additions, books, depreciation methods, categories, distributions, locations, expense accounts, and assigned employees.",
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
    description:
      "Distributed Order Orchestration headers, lines, source orders, holds, addresses, order states, and document references.",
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
    description:
      "Project definitions linked to project elements, types, statuses, billing events, contract links, and plan versions.",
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

// Singleton in-memory static store
let bootPromise: Promise<void> | null = null;
let objectsList: CatalogObj[] = [];
let objectsMap = new Map<string, CatalogObj>();
let relsList: RelationshipInfo[] = [];
let relsBySource = new Map<string, RelationshipInfo[]>();
let relsByTarget = new Map<string, RelationshipInfo[]>();
let relCountByTable = new Map<string, number>();
let viewsSqlMap: Record<string, string> = {};
let keyColumnsPromise: Promise<Record<string, string[]>> | null = null;
let keyColumnsCache: Record<string, string[]> | null = null;

const moduleCache = new Map<string, Record<string, ColTuple[]>>();
const moduleInFlight = new Map<string, Promise<Record<string, ColTuple[]>>>();
const oedmSyncDone = new Set<string>();
const oedmSyncInFlight = new Map<string, Promise<void>>();
let nextDynamicRelId = 900000;

function safeFileKey(app: string): string {
  return String(app || "FND").replace(/[^A-Za-z0-9_-]/g, "_");
}

function indexRelationship(r: RelationshipInfo) {
  let out = relsBySource.get(r.sourceTable);
  if (!out) {
    out = [];
    relsBySource.set(r.sourceTable, out);
  }
  out.push(r);

  if (r.targetTable !== r.sourceTable) {
    let inc = relsByTarget.get(r.targetTable);
    if (!inc) {
      inc = [];
      relsByTarget.set(r.targetTable, inc);
    }
    inc.push(r);
  }

  relCountByTable.set(r.sourceTable, (relCountByTable.get(r.sourceTable) || 0) + 1);
  if (r.targetTable !== r.sourceTable) {
    relCountByTable.set(r.targetTable, (relCountByTable.get(r.targetTable) || 0) + 1);
  }
}

async function ensureBooted(): Promise<void> {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    const [catRes, relRes, viewRes] = await Promise.all([
      fetch("/data/catalog.json"),
      fetch("/data/relationships.json"),
      fetch("/data/views-sql.json"),
    ]);
    if (!catRes.ok || !relRes.ok) {
      throw new Error("Static catalog files missing in /data/.");
    }
    const [catTuples, relTuples, viewsObj] = (await Promise.all([
      catRes.json(),
      relRes.json(),
      viewRes.ok ? viewRes.json() : Promise.resolve({}),
    ])) as [CatalogTuple[], RelTuple[], Record<string, string>];

    viewsSqlMap = viewsObj || {};
    objectsList = catTuples.map((t) => ({
      name: t[0],
      object_type: t[1],
      app_short_name: t[2],
      pillar: t[3],
      column_count: t[4],
      pk_columns: t[5] || [],
      oedm_url: t[6] || null,
      oedm_synced: t[7],
      secured_view: t[8] || null,
      description: t[9] || "",
    }));
    objectsMap = new Map(objectsList.map((o) => [o.name, o]));

    relsList = relTuples.map((r) => ({
      id: r[0],
      sourceTable: r[1],
      sourceColumns: r[2],
      targetTable: r[3],
      targetColumns: r[4],
      relType: r[5],
      cardinality: r[6],
      confidence: r[7],
      sourceRef: r[8],
      joinCondition: r[9] || null,
    }));

    relsBySource = new Map();
    relsByTarget = new Map();
    relCountByTable = new Map();
    for (const r of relsList) indexRelationship(r);
  })();
  return bootPromise;
}

async function loadKeyColumns(): Promise<Record<string, string[]>> {
  if (keyColumnsCache) return keyColumnsCache;
  if (!keyColumnsPromise) {
    keyColumnsPromise = fetch("/data/key-columns.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((data) => {
        keyColumnsCache = data;
        return data;
      })
      .catch(() => ({}));
  }
  return keyColumnsPromise;
}

async function loadModuleColumns(app: string): Promise<Record<string, ColTuple[]>> {
  const key = safeFileKey(app);
  if (moduleCache.has(key)) return moduleCache.get(key)!;
  if (moduleInFlight.has(key)) return moduleInFlight.get(key)!;

  const p = fetch(`/data/modules/${encodeURIComponent(key)}.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((data: Record<string, ColTuple[]>) => {
      moduleCache.set(key, data);
      return data;
    })
    .catch(() => ({}))
    .finally(() => {
      moduleInFlight.delete(key);
    });
  moduleInFlight.set(key, p);
  return p;
}

async function getColumnsForTable(tableName: string): Promise<ColumnInfo[]> {
  const obj = objectsMap.get(tableName);
  if (!obj) return [];
  const mod = await loadModuleColumns(obj.app_short_name);
  const raw = mod[tableName] || [];
  const fkCols = new Set<string>();
  for (const r of relsBySource.get(tableName) || []) {
    if (
      r.relType === "FK" ||
      r.relType === "BIP_JOIN" ||
      r.relType === "VIEW_JOIN" ||
      r.relType === "PK_MATCH"
    ) {
      for (const c of r.sourceColumns) fkCols.add(c);
    }
  }
  return raw.map((c) => ({
    column_name: c[0],
    data_type: c[1],
    width: c[2],
    nullable: Boolean(c[3]),
    ordinal: c[4],
    is_pk: Boolean(c[5]),
    is_uk: Boolean(c[6]),
    is_fk: fkCols.has(c[0]),
    description: c[7] || "",
  }));
}

/**
 * Live on-demand Oracle 26D OEDM sync via Vercel serverless function /api/oedm (non-blocking fallback).
 */
async function ensureLiveOedmSynced(tableName: string): Promise<void> {
  const obj = objectsMap.get(tableName);
  if (!obj || obj.oedm_synced === 1 || !obj.oedm_url || oedmSyncDone.has(tableName)) return;
  if (oedmSyncInFlight.has(tableName)) return oedmSyncInFlight.get(tableName);

  const p = (async () => {
    try {
      const res = await fetch(`/api/oedm?url=${encodeURIComponent(obj.oedm_url!)}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return;
      const parsed = (await res.json()) as {
        foreignKeys?: Array<{ sourceTable: string; targetTable: string; sourceColumns: string[] }>;
        primaryKeyColumns?: string[];
        viewSql?: string | null;
      };

      if (parsed.viewSql) {
        viewsSqlMap[tableName] = parsed.viewSql;
      }
      if (obj.pk_columns.length === 0 && parsed.primaryKeyColumns?.length) {
        obj.pk_columns = parsed.primaryKeyColumns;
      }

      const existingKeys = new Set(
        relsList.map((r) => `${r.sourceTable}::${r.sourceColumns.join(",")}::${r.targetTable}::${r.relType}`)
      );

      const baseOracleType = (dt: string) => {
        const s = String(dt || "").toUpperCase();
        if (!s) return "";
        if (s.startsWith("VARCHAR") || s.startsWith("CHAR") || s.startsWith("NVARCHAR") || s.startsWith("CLOB")) return "STR";
        if (s.startsWith("NUMBER") || s.startsWith("INT") || s.startsWith("FLOAT") || s.startsWith("BINARY_")) return "NUM";
        if (s.startsWith("DATE") || s.startsWith("TIMESTAMP")) return "DATE";
        return s;
      };

      for (const fk of parsed.foreignKeys || []) {
        const srcObj = objectsMap.get(fk.sourceTable);
        const tgtObj = objectsMap.get(fk.targetTable);
        if (!srcObj || !tgtObj) continue;

        const key = `${fk.sourceTable}::${fk.sourceColumns.join(",")}::${fk.targetTable}::FK`;
        if (existingKeys.has(key)) continue;

        const [srcMod, tgtMod] = await Promise.all([
          loadModuleColumns(srcObj.app_short_name),
          loadModuleColumns(tgtObj.app_short_name),
        ]);
        const srcRaw = srcMod[fk.sourceTable] || [];
        const tgtRaw = tgtMod[fk.targetTable] || [];
        const srcTypeMap = new Map(srcRaw.map((c) => [c[0], baseOracleType(c[1])]));
        const tgtColMap = new Map(
          tgtRaw.map((c) => [c[0], { baseType: baseOracleType(c[1]), isUk: Boolean(c[6]) }])
        );
        const compat = (sc: string, tc: string) => {
          const ti = tgtColMap.get(tc);
          if (!ti) return false;
          const st = srcTypeMap.get(sc) || "";
          return !st || !ti.baseType || st === ti.baseType;
        };

        const pkCols = tgtObj.pk_columns;
        const nonDatePk = pkCols.filter((c) => !DATE_EFFECTIVE_COLS.has(c));
        const ukCols = tgtRaw.filter((c) => Boolean(c[6])).map((c) => c[0]);
        let targetCols: string[] = [];

        if (fk.sourceColumns.length === 1) {
          const sc = fk.sourceColumns[0];
          const singlePk = pkCols.length === 1 ? pkCols[0] : nonDatePk.length === 1 ? nonDatePk[0] : null;
          if (pkCols.includes(sc) && compat(sc, sc)) {
            targetCols = [sc];
          } else if (ukCols.includes(sc) && compat(sc, sc)) {
            targetCols = [sc];
          } else if (
            fk.sourceTable !== fk.targetTable &&
            tgtColMap.has(sc) &&
            compat(sc, sc) &&
            (!singlePk || (sc !== singlePk && !sc.endsWith("_" + singlePk)))
          ) {
            targetCols = [sc];
          } else if (singlePk && compat(sc, singlePk)) {
            targetCols = [singlePk];
          } else {
            const sufUk = ukCols
              .filter((u) => compat(sc, u) && sc.endsWith("_" + u))
              .sort((a, b) => b.length - a.length);
            if (sufUk.length > 0) targetCols = [sufUk[0]];
            else if (tgtColMap.has(sc) && compat(sc, sc)) targetCols = [sc];
          }
        } else if (fk.sourceColumns.every((c) => compat(c, c))) {
          targetCols = [...fk.sourceColumns];
        } else {
          const pool = [...new Set([...nonDatePk, ...pkCols, ...ukCols])].filter((c) => tgtColMap.has(c));
          const used = new Set<string>();
          const matched: Array<string | null> = fk.sourceColumns.map(() => null);
          fk.sourceColumns.forEach((sc, i) => {
            if (pool.includes(sc) && !used.has(sc) && compat(sc, sc)) {
              matched[i] = sc;
              used.add(sc);
            }
          });
          fk.sourceColumns.forEach((sc, i) => {
            if (matched[i]) return;
            const hits = pool.filter(
              (cand) => !used.has(cand) && compat(sc, cand) && (sc.endsWith("_" + cand) || cand.endsWith("_" + sc))
            );
            if (hits.length === 1) {
              matched[i] = hits[0];
              used.add(hits[0]);
            }
          });
          if (matched.every(Boolean)) targetCols = matched as string[];
        }

        const isExact = targetCols.length === fk.sourceColumns.length && targetCols.length > 0;
        const joinCondition = isExact
          ? fk.sourceColumns
              .map((sc, i) => `${fk.sourceTable}.${sc} = ${fk.targetTable}.${targetCols[i]}`)
              .join(" AND ")
          : null;

        const rel: RelationshipInfo = {
          id: nextDynamicRelId++,
          sourceTable: fk.sourceTable,
          sourceColumns: fk.sourceColumns,
          targetTable: fk.targetTable,
          targetColumns: targetCols,
          relType: "FK",
          cardinality: "N:1",
          confidence: isExact ? "EXACT" : "DOCUMENTED",
          sourceRef: obj.oedm_url!,
          joinCondition,
        };
        relsList.push(rel);
        indexRelationship(rel);
        existingKeys.add(key);
      }
      obj.oedm_synced = 1;
    } catch {
      // Ignore if /api/oedm unavailable (e.g. plain static preview)
    } finally {
      oedmSyncDone.add(tableName);
      oedmSyncInFlight.delete(tableName);
    }
  })();

  oedmSyncInFlight.set(tableName, p);
  return p;
}

function makeShortAlias(tableName: string, usedAliases: Set<string>): string {
  const parts = tableName.split("_").filter(Boolean);
  let candidate = parts
    .map((p) => p[0])
    .join("")
    .toLowerCase();
  if (candidate.length < 2) candidate = tableName.slice(0, 3).toLowerCase();
  if (candidate.length > 5) candidate = candidate.slice(0, 5);
  const reserved = new Set([
    "as", "in", "is", "by", "on", "or", "to", "at", "of", "no", "all", "set", "end",
  ]);
  if (reserved.has(candidate)) candidate += "1";
  let finalAlias = candidate;
  let n = 2;
  while (usedAliases.has(finalAlias)) {
    finalAlias = `${candidate}${n++}`;
  }
  usedAliases.add(finalAlias);
  return finalAlias;
}

export async function staticGetStats(): Promise<CatalogStats> {
  await ensureBooted();
  const pillarCounts = new Map<string, number>();
  let totalTables = 0;
  let totalViews = 0;
  let totalColumns = 0;
  let oedmDocumented = 0;
  let oedmSynced = 0;

  for (const o of objectsList) {
    if (o.object_type === "T") totalTables++;
    else totalViews++;
    totalColumns += o.column_count;
    if (o.oedm_url) oedmDocumented++;
    if (o.oedm_synced === 1) oedmSynced++;
    pillarCounts.set(o.pillar, (pillarCounts.get(o.pillar) || 0) + 1);
  }

  let verifiedFkRelationships = 0;
  let pkMatchRelationships = 0;
  let exactRelationships = 0;
  for (const r of relsList) {
    if (r.relType === "PK_MATCH") pkMatchRelationships++;
    else verifiedFkRelationships++;
    if (r.confidence === "EXACT") exactRelationships++;
  }

  return {
    totalObjects: objectsList.length,
    totalTables,
    totalViews,
    totalColumns,
    oedmDocumented,
    oedmSynced,
    totalRelationships: relsList.length,
    verifiedFkRelationships,
    pkMatchRelationships,
    exactRelationships,
    pillars: [...pillarCounts.entries()]
      .map(([pillar, count]) => ({ pillar, count }))
      .sort((a, b) => b.count - a.count),
  };
}

export async function staticGetPresets(): Promise<{ presets: DiagramPreset[] }> {
  return { presets: PRESETS };
}

export async function staticGetModules(
  pillar?: string
): Promise<{ modules: Array<{ app: string; count: number }> }> {
  await ensureBooted();
  const counts = new Map<string, number>();
  for (const o of objectsList) {
    if (pillar && pillar !== "ALL" && o.pillar !== pillar) continue;
    counts.set(o.app_short_name, (counts.get(o.app_short_name) || 0) + 1);
  }
  const modules = [...counts.entries()]
    .map(([app, count]) => ({ app, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 80);
  return { modules };
}

export async function staticSearchCatalog(params: {
  q: string;
  type: string;
  pillar: string;
  app: string;
  mode: "objects" | "columns";
  onlyWithRels: boolean;
  limit?: number;
}): Promise<{ results: SearchItem[]; mode: string }> {
  await ensureBooted();
  const q = (params.q || "").trim();
  const up = q.toUpperCase();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);

  const matchesFilter = (o: CatalogObj) => {
    if ((params.type === "T" || params.type === "V") && o.object_type !== params.type) return false;
    if (params.pillar && params.pillar !== "ALL" && o.pillar !== params.pillar) return false;
    if (params.app && params.app !== "ALL" && o.app_short_name !== params.app) return false;
    if (params.onlyWithRels && (relCountByTable.get(o.name) || 0) === 0) return false;
    return true;
  };

  if (params.mode === "columns" && up.length >= 2) {
    const keyIdx = await loadKeyColumns();
    const matchedTables = new Map<string, string>(); // tableName -> matchedColumn

    // Search global key/ID column index first
    for (const [colName, tables] of Object.entries(keyIdx)) {
      if (!colName.includes(up)) continue;
      for (const t of tables) {
        if (!matchedTables.has(t) || colName === up) {
          matchedTables.set(t, colName);
        }
      }
    }
    // Also search any already-loaded module column files
    for (const mod of moduleCache.values()) {
      for (const [tName, cols] of Object.entries(mod)) {
        if (matchedTables.has(tName)) continue;
        const hit = cols.find((c) => c[0].includes(up));
        if (hit) matchedTables.set(tName, hit[0]);
      }
    }

    const out: SearchItem[] = [];
    for (const [tName, matchedCol] of matchedTables) {
      const o = objectsMap.get(tName);
      if (!o || !matchesFilter(o)) continue;
      out.push({
        name: o.name,
        object_type: o.object_type,
        app_short_name: o.app_short_name,
        pillar: o.pillar,
        description: o.description,
        column_count: o.column_count,
        oedm_url: o.oedm_url,
        oedm_synced: o.oedm_synced,
        rel_count: relCountByTable.get(o.name) || 0,
        matched_column: matchedCol,
      });
    }
    out.sort((a, b) => {
      const aEq = a.matched_column === up ? 1 : 0;
      const bEq = b.matched_column === up ? 1 : 0;
      if (aEq !== bEq) return bEq - aEq;
      if (a.rel_count !== b.rel_count) return b.rel_count - a.rel_count;
      return a.name.localeCompare(b.name);
    });
    return { results: out.slice(0, limit), mode: "columns" };
  }

  // Object search
  const scored: Array<{ obj: CatalogObj; rank: number; rels: number }> = [];
  const lowerQ = q.toLowerCase();

  for (const o of objectsList) {
    if (!matchesFilter(o)) continue;
    const rels = relCountByTable.get(o.name) || 0;
    if (!q) {
      scored.push({ obj: o, rank: o.oedm_synced === 1 ? 1 : 2, rels });
      continue;
    }
    if (o.name === up) {
      scored.push({ obj: o, rank: 1, rels });
    } else if (o.name.startsWith(up)) {
      scored.push({ obj: o, rank: 2, rels });
    } else if (o.name.includes(up)) {
      scored.push({ obj: o, rank: 3, rels });
    } else if (o.description && o.description.toLowerCase().includes(lowerQ)) {
      scored.push({ obj: o, rank: 4, rels });
    }
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.rels !== b.rels) return b.rels - a.rels;
    return a.obj.name.localeCompare(b.obj.name);
  });

  const results: SearchItem[] = scored.slice(0, limit).map(({ obj, rels }) => ({
    name: obj.name,
    object_type: obj.object_type,
    app_short_name: obj.app_short_name,
    pillar: obj.pillar,
    description: obj.description,
    column_count: obj.column_count,
    oedm_url: obj.oedm_url,
    oedm_synced: obj.oedm_synced,
    rel_count: rels,
  }));

  return { results, mode: "objects" };
}

export async function staticGetTableDetails(
  name: string,
  includePkMatches = true
): Promise<TableDetailResponse> {
  await ensureBooted();
  const up = name.toUpperCase();
  const obj = objectsMap.get(up);
  if (!obj) throw new Error(`Object '${up}' not found in Oracle Fusion catalog.`);

  await ensureLiveOedmSynced(up);
  const columns = await getColumnsForTable(up);

  const relOrder: Record<string, number> = {
    FK: 1,
    BIP_JOIN: 2,
    VIEW_JOIN: 3,
    VIEW_SOURCE: 4,
    PK_MATCH: 5,
  };
  const filterRel = (r: RelationshipInfo) => includePkMatches || r.relType !== "PK_MATCH";

  const outgoing = (relsBySource.get(up) || [])
    .filter(filterRel)
    .sort((a, b) => (relOrder[a.relType] || 9) - (relOrder[b.relType] || 9));
  const incoming = (relsByTarget.get(up) || [])
    .filter((r) => r.sourceTable !== up && filterRel(r))
    .sort((a, b) => (relOrder[a.relType] || 9) - (relOrder[b.relType] || 9));

  return {
    object: {
      table_id: 0,
      name: obj.name,
      object_type: obj.object_type,
      app_short_name: obj.app_short_name,
      pillar: obj.pillar,
      description: obj.description,
      status: "Active",
      column_count: obj.column_count,
      pk_columns: obj.pk_columns,
      oedm_url: obj.oedm_url,
      oedm_book: obj.pillar,
      oedm_synced: obj.oedm_synced,
      view_sql: viewsSqlMap[obj.name] || null,
      secured_view: obj.secured_view,
    },
    columns,
    relationships: { outgoing, incoming },
  };
}

export async function staticGetDiagramGraph(
  tables: string[],
  includePkMatches = true
): Promise<DiagramGraphResponse> {
  await ensureBooted();
  const clean = [...new Set(tables.map((t) => t.toUpperCase().trim()))].filter(Boolean).slice(0, 60);
  if (clean.length === 0) return { nodes: [], edges: [] };

  await Promise.all(clean.map((t) => ensureLiveOedmSynced(t)));

  const set = new Set(clean);
  const relOrder: Record<string, number> = {
    FK: 1,
    BIP_JOIN: 2,
    VIEW_JOIN: 3,
    VIEW_SOURCE: 4,
    PK_MATCH: 5,
  };
  const edges: RelationshipInfo[] = [];

  for (const t of clean) {
    for (const r of relsBySource.get(t) || []) {
      if (!set.has(r.targetTable)) continue;
      if (!includePkMatches && r.relType === "PK_MATCH") continue;
      edges.push(r);
    }
  }
  edges.sort((a, b) => (relOrder[a.relType] || 9) - (relOrder[b.relType] || 9));

  const nodes: TableNodeData[] = await Promise.all(
    clean
      .filter((t) => objectsMap.has(t))
      .map(async (t) => {
        const o = objectsMap.get(t)!;
        const cols = await getColumnsForTable(t);
        const neighborSet = new Set<string>();
        for (const r of relsBySource.get(t) || []) {
          if (!includePkMatches && r.relType === "PK_MATCH") continue;
          if (r.targetTable !== t) neighborSet.add(r.targetTable);
        }
        for (const r of relsByTarget.get(t) || []) {
          if (!includePkMatches && r.relType === "PK_MATCH") continue;
          if (r.sourceTable !== t) neighborSet.add(r.sourceTable);
        }
        return {
          name: o.name,
          objectType: o.object_type,
          appShortName: o.app_short_name,
          pillar: o.pillar,
          description: o.description,
          columnCount: o.column_count,
          pkColumns: o.pk_columns,
          oedmUrl: o.oedm_url,
          oedmSynced: o.oedm_synced,
          securedView: o.secured_view,
          totalNeighbors: neighborSet.size,
          columns: cols,
        };
      })
  );

  return { nodes, edges };
}

export async function staticGenerateSqlJoin(params: {
  tables: string[];
  syntax: "ansi" | "oracle";
  joinType: "INNER JOIN" | "LEFT OUTER JOIN";
  joinOverrides?: Record<string, "INNER JOIN" | "LEFT OUTER JOIN">;
  selectedColumns?: Record<string, string[]>;
  customEdges?: Array<{
    sourceTable: string;
    sourceColumns: string[];
    targetTable: string;
    targetColumns: string[];
    cardinality?: string;
  }>;
  includeEffectiveDate: boolean;
  includePkMatches?: boolean;
}): Promise<SqlJoinResponse> {
  await ensureBooted();
  const cleanTables = [...new Set(params.tables.map((t) => t.toUpperCase().trim()))].filter(Boolean);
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

  const cleanSet = new Set(cleanTables);
  const includePk = params.includePkMatches !== false;

  const dbRels: RelationshipInfo[] = [];
  for (const t of cleanTables) {
    for (const r of relsBySource.get(t) || []) {
      if (r.sourceTable === r.targetTable || !cleanSet.has(r.targetTable)) continue;
      if (r.relType === "VIEW_SOURCE") continue;
      if (!includePk && r.relType === "PK_MATCH") continue;
      dbRels.push(r);
    }
  }

  const sanitizedCustom: RelationshipInfo[] = (params.customEdges || [])
    .filter(
      (e) =>
        cleanSet.has(e.sourceTable.toUpperCase()) &&
        cleanSet.has(e.targetTable.toUpperCase()) &&
        e.sourceTable !== e.targetTable &&
        e.sourceColumns.length > 0 &&
        e.sourceColumns.length === e.targetColumns.length
    )
    .map((e, i) => ({
      id: -1000 - i,
      sourceTable: e.sourceTable.toUpperCase(),
      sourceColumns: e.sourceColumns.map((c) => c.toUpperCase()),
      targetTable: e.targetTable.toUpperCase(),
      targetColumns: e.targetColumns.map((c) => c.toUpperCase()),
      relType: "CUSTOM",
      cardinality: e.cardinality || "N:1",
      confidence: "EXACT",
      sourceRef: "user-custom",
      joinCondition: e.sourceColumns
        .map((sc, idx) => `${e.sourceTable.toUpperCase()}.${sc} = ${e.targetTable.toUpperCase()}.${e.targetColumns[idx]}`)
        .join(" AND "),
    }));

  const relPriority: Record<string, number> = {
    CUSTOM: 0,
    FK: 1,
    BIP_JOIN: 2,
    VIEW_JOIN: 3,
    PK_MATCH: 4,
  };
  const sortedRels = [...sanitizedCustom, ...dbRels].sort((a, b) => {
    const pa = relPriority[a.relType] ?? 9;
    const pb = relPriority[b.relType] ?? 9;
    if (pa !== pb) return pa - pb;
    if (a.confidence !== b.confidence) return a.confidence === "EXACT" ? -1 : 1;
    return a.id - b.id;
  });

  const usedAliases = new Set<string>();
  const aliasMap = new Map<string, string>();
  for (const t of cleanTables) aliasMap.set(t, makeShortAlias(t, usedAliases));

  const adj = new Map<string, Array<{ neighbor: string; rel: RelationshipInfo }>>();
  for (const t of cleanTables) adj.set(t, []);
  for (const r of sortedRels) {
    adj.get(r.sourceTable)?.push({ neighbor: r.targetTable, rel: r });
    adj.get(r.targetTable)?.push({ neighbor: r.sourceTable, rel: r });
  }

  const root = [...cleanTables].sort(
    (a, b) => (adj.get(b)?.length || 0) - (adj.get(a)?.length || 0)
  )[0];

  const visited = new Set<string>([root]);
  const orderedJoins: Array<{ from: string; to: string; rel: RelationshipInfo }> = [];
  const queue = [root];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const edge of adj.get(curr) || []) {
      if (!visited.has(edge.neighbor)) {
        visited.add(edge.neighbor);
        orderedJoins.push({ from: curr, to: edge.neighbor, rel: edge.rel });
        queue.push(edge.neighbor);
      }
    }
  }

  const activeTablesOrdered = [root, ...orderedJoins.map((j) => j.to)];
  const disconnected = cleanTables.filter((t) => !visited.has(t));
  const warnings: string[] = [];
  const defaultJoin = params.joinType === "LEFT OUTER JOIN" ? "LEFT OUTER JOIN" : "INNER JOIN";
  const hasCustomSelection = Object.values(params.selectedColumns || {}).some(
    (arr) => Array.isArray(arr) && arr.length > 0
  );

  // Load columns for connected tables so we know default SELECT columns & date-effective columns
  const colsByTable = new Map<string, ColumnInfo[]>();
  await Promise.all(
    activeTablesOrdered.map(async (t) => {
      colsByTable.set(t, await getColumnsForTable(t));
    })
  );

  const hasEffCols = (t: string) => {
    if (!t.endsWith("_F")) return false;
    const cols = colsByTable.get(t) || [];
    const names = new Set(cols.map((c) => c.column_name));
    return names.has("EFFECTIVE_START_DATE") && names.has("EFFECTIVE_END_DATE");
  };

  const selectCols: string[] = [];
  for (const t of activeTablesOrdered) {
    const alias = aliasMap.get(t)!;
    const picked = params.selectedColumns?.[t] || [];
    if (hasCustomSelection) {
      for (const c of picked) selectCols.push(`    ${alias}.${c}`);
    } else {
      const cols = [...(colsByTable.get(t) || [])]
        .sort((a, b) => (b.is_pk ? 1 : 0) - (a.is_pk ? 1 : 0) || a.ordinal - b.ordinal)
        .slice(0, 4);
      if (cols.length > 0) {
        for (const c of cols) selectCols.push(`    ${alias}.${c.column_name}`);
      } else {
        selectCols.push(`    ${alias}.*`);
      }
    }
  }
  if (selectCols.length === 0) selectCols.push(`    ${aliasMap.get(root)}.*`);

  const joinSummary: SqlJoinStep[] = [];
  const lines: string[] = ["SELECT", selectCols.join(",\n")];
  const isOldOracle = params.syntax === "oracle";

  if (!isOldOracle) {
    lines.push(`FROM ${root} ${aliasMap.get(root)}`);
    for (const j of orderedJoins) {
      const srcA = aliasMap.get(j.rel.sourceTable)!;
      const tgtA = aliasMap.get(j.rel.targetTable)!;
      const toAlias = aliasMap.get(j.to)!;
      const effectiveJoin = params.joinOverrides?.[j.to] || defaultJoin;

      let condText = "";
      if (j.rel.confidence === "EXACT" && j.rel.targetColumns.length === j.rel.sourceColumns.length) {
        const conds = j.rel.sourceColumns.map(
          (sc, i) => `${srcA}.${sc} = ${tgtA}.${j.rel.targetColumns[i]}`
        );
        condText = conds.join(" AND ");
        if (params.includeEffectiveDate && hasEffCols(j.to)) {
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

    if (params.includeEffectiveDate && hasEffCols(root)) {
      const ra = aliasMap.get(root);
      lines.push(`WHERE TRUNC(SYSDATE) BETWEEN ${ra}.EFFECTIVE_START_DATE AND ${ra}.EFFECTIVE_END_DATE`);
    }
  } else {
    lines.push(
      "FROM " + activeTablesOrdered.map((t) => `${t} ${aliasMap.get(t)}`).join(",\n     ")
    );
    const whereConds: string[] = [];

    for (const j of orderedJoins) {
      const srcA = aliasMap.get(j.rel.sourceTable)!;
      const tgtA = aliasMap.get(j.rel.targetTable)!;
      const toAlias = aliasMap.get(j.to)!;
      const effectiveJoin = params.joinOverrides?.[j.to] || defaultJoin;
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
        if (params.includeEffectiveDate && hasEffCols(j.to)) {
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

    if (params.includeEffectiveDate && hasEffCols(root)) {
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

export async function staticFindJoinPath(
  fromTable: string,
  toTable: string,
  includePkMatches = true
): Promise<PathResponse> {
  await ensureBooted();
  const start = fromTable.toUpperCase().trim();
  const goal = toTable.toUpperCase().trim();
  if (start === goal) return { found: true, tables: [start], edges: [] };

  await Promise.all([ensureLiveOedmSynced(start), ensureLiveOedmSynced(goal)]);

  const visited = new Set<string>([start]);
  const queue: Array<{ table: string; pathTables: string[]; pathEdges: RelationshipInfo[] }> = [
    { table: start, pathTables: [start], pathEdges: [] },
  ];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.pathEdges.length >= 4) continue;

    const incident = [
      ...(relsBySource.get(curr.table) || []),
      ...(relsByTarget.get(curr.table) || []),
    ];

    for (const r of incident) {
      if (r.confidence !== "EXACT") continue;
      if (!includePkMatches && r.relType === "PK_MATCH") continue;
      const next = r.sourceTable === curr.table ? r.targetTable : r.sourceTable;
      if (next === curr.table || visited.has(next)) continue;
      if (r.relType === "VIEW_SOURCE" && curr.table !== start && next !== goal) continue;

      const nextTables = [...curr.pathTables, next];
      const nextEdges = [...curr.pathEdges, r];
      if (next === goal) {
        return { found: true, tables: nextTables, edges: nextEdges };
      }
      visited.add(next);
      queue.push({ table: next, pathTables: nextTables, pathEdges: nextEdges });
    }
  }
  return { found: false, tables: [], edges: [] };
}
