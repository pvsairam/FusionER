/**
 * Shared parser for official Oracle Fusion Cloud OEDM HTML documentation
 * (https://docs.oracle.com/en/cloud/saas/...)
 *
 * Extracts ONLY explicitly documented Foreign Keys, Primary Keys, and View SQL
 * queries. Never fabricates relationships.
 */

export const OEDM_BOOKS = [
  {
    pillar: "Financials",
    code: "oedmf",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/financials/26d/oedmf/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/financials/26d/oedmf/toc.htm",
  },
  {
    pillar: "SCM",
    code: "oedsc",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/supply-chain-and-manufacturing/26d/oedsc/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/supply-chain-and-manufacturing/26d/oedsc/toc.htm",
  },
  {
    pillar: "HCM",
    code: "oedmh",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/human-resources/oedmh/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/human-resources/oedmh/toc.htm",
  },
  {
    pillar: "Procurement",
    code: "oedmp",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/procurement/26d/oedmp/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/procurement/26d/oedmp/toc.htm",
  },
  {
    pillar: "Projects",
    code: "oedpp",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/project-management/26d/oedpp/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/project-management/26d/oedpp/toc.htm",
  },
  {
    pillar: "Sales & Service",
    code: "oedms",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/sales/oedms/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/sales/oedms/toc.htm",
  },
  {
    pillar: "Common Features",
    code: "oedma",
    baseUrl: "https://docs.oracle.com/en/cloud/saas/applications-common/26d/oedma/",
    tocUrl: "https://docs.oracle.com/en/cloud/saas/applications-common/26d/oedma/toc.htm",
  },
];

// MIT-licensed HCM Secured View mappings from krokozyab/ofjdbc SecuredViewMappings.kt
// Displayed strictly as advisory HCM security hints, NEVER as foreign keys.
export const HCM_SECURED_VIEWS = {
  HR_ALL_ORGANIZATION_UNITS_F: "PER_DEPARTMENT_SECURED_LIST_V",
  HR_ALL_POSITIONS_F: "PER_POSITION_SECURED_LIST_V",
  PER_JOBS_F: "PER_JOB_SECURED_LIST_V",
  PER_LOCATIONS: "PER_LOCATION_SECURED_LIST_V",
  PER_GRADES_F: "PER_GRADE_SECURED_LIST_V",
  PER_ALL_PEOPLE_F: "PER_PERSON_SECURED_LIST_V",
  PER_PERSONS: "PER_PUB_PERS_SECURED_LIST_V",
  PER_LEGISLATIVE_DATA_GROUPS: "PER_LDG_SECURED_LIST_V",
  PAY_ALL_PAYROLLS_F: "PAY_PAYROLL_SECURED_LIST_V",
  CMP_SALARY: "CMP_SALARY_SECURED_LIST_V",
  PER_ALL_ASSIGNMENTS_M: "PER_ASSIGNMENT_SECURED_LIST_V",
};

const DATE_EFFECTIVE_COLS = new Set([
  "EFFECTIVE_START_DATE",
  "EFFECTIVE_END_DATE",
  "EFFECTIVE_SEQUENCE",
  "EFFECTIVE_LATEST_CHANGE",
]);

export function baseOracleType(dt) {
  const s = String(dt || "").toUpperCase();
  if (!s) return "";
  if (
    s.startsWith("VARCHAR") ||
    s.startsWith("CHAR") ||
    s.startsWith("NVARCHAR") ||
    s.startsWith("CLOB")
  ) {
    return "STR";
  }
  if (
    s.startsWith("NUMBER") ||
    s.startsWith("INT") ||
    s.startsWith("FLOAT") ||
    s.startsWith("BINARY_")
  ) {
    return "NUM";
  }
  if (s.startsWith("DATE") || s.startsWith("TIMESTAMP")) {
    return "DATE";
  }
  return s;
}

function decodeEntities(str) {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse an Oracle OEDM toc.htm page into a Map<OBJECT_NAME, { url, book }>.
 */
export function parseOedmToc(html, book) {
  const entries = new Map();
  const linkRe = /<a[^>]+href="([^"]+\.html(?:#[^"]*)?)"[^>]*>([^<]+)<\/a>/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const href = m[1].split("#")[0].trim();
    const label = decodeEntities(m[2]).trim();
    // Oracle database object names are UPPER_SNAKE_CASE (allow digits, $, _, #)
    if (/^[A-Z][A-Z0-9_$#]{2,60}$/.test(label)) {
      if (!entries.has(label)) {
        entries.set(label, {
          url: book.baseUrl + href,
          pillar: book.pillar,
        });
      }
    }
  }
  return entries;
}

/**
 * Parse an Oracle OEDM table/view HTML page to extract:
 * - foreignKeys: Array<{ sourceTable, targetTable, sourceColumns }>
 * - primaryKeyColumns: string[]
 * - viewSql: string | null
 */
export function parseOedmPage(html) {
  const foreignKeys = [];
  const primaryKeyColumns = [];
  let viewSql = null;

  // 1. Extract Foreign Keys table
  const fkTableMatch = html.match(
    /<table[^>]*summary="Foreign Keys"[^>]*>([\s\S]*?)<\/table>/i
  );
  if (fkTableMatch) {
    const tbodyMatch = fkTableMatch[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const body = tbodyMatch ? tbodyMatch[1] : fkTableMatch[1];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let r;
    while ((r = rowRe.exec(body)) !== null) {
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
        stripTags(c[1])
      );
      if (cells.length >= 3) {
        const sourceTable = cells[0].toUpperCase().trim();
        const targetTable = cells[1].toUpperCase().trim();
        const rawCols = cells[2]
          .split(/[,\s]+/)
          .map((s) => s.toUpperCase().trim())
          .filter((s) => /^[A-Z][A-Z0-9_$#]*$/.test(s));

        if (
          /^[A-Z][A-Z0-9_$#]+$/.test(sourceTable) &&
          /^[A-Z][A-Z0-9_$#]+$/.test(targetTable) &&
          rawCols.length > 0
        ) {
          foreignKeys.push({
            sourceTable,
            targetTable,
            sourceColumns: rawCols,
          });
        }
      }
    }
  }

  // 2. Extract Primary Key table (if present)
  const pkTableMatch = html.match(
    /<table[^>]*summary="Primary Key"[^>]*>([\s\S]*?)<\/table>/i
  );
  if (pkTableMatch) {
    const tbodyMatch = pkTableMatch[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const body = tbodyMatch ? tbodyMatch[1] : pkTableMatch[1];
    const cells = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      stripTags(c[1])
    );
    if (cells.length >= 2) {
      const cols = cells[1]
        .split(/[,\s]+/)
        .map((s) => s.toUpperCase().trim())
        .filter((s) => /^[A-Z][A-Z0-9_$#]*$/.test(s));
      primaryKeyColumns.push(...cols);
    }
  }

  // 3. Extract View SQL Query (for views)
  const querySection = html.match(
    /<h2[^>]*>\s*Query\s*<\/h2>([\s\S]*?)(?:<h2|<\/section>|<\/article>|$)/i
  );
  if (querySection) {
    const tdMatch = querySection[1].match(/<td[^>]*>([\s\S]*?)<\/td>/i);
    const preMatch = querySection[1].match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    const rawSql = tdMatch
      ? decodeEntities(tdMatch[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
      : preMatch
      ? decodeEntities(preMatch[1].replace(/<[^>]+>/g, ""))
      : null;
    if (rawSql && /\bSELECT\b/i.test(rawSql)) {
      viewSql = rawSql.trim();
    }
  }

  return { foreignKeys, primaryKeyColumns, viewSql };
}

/**
 * Extract validated underlying base tables referenced in an official Oracle View SQL query.
 * Only returns identifiers that exist in the provided knownTables Set.
 */
export function extractViewSourceTables(viewName, viewSql, knownTables) {
  if (!viewSql) return [];
  const found = new Set();
  // Match tables after FROM or JOIN (also comma-separated tables in Oracle legacy FROM clauses)
  const upperSql = viewSql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const tokenRe = /\b([A-Z][A-Z0-9_$#]{2,60})\b/g;
  // Find FROM ... (WHERE|GROUP|ORDER|UNION|CONNECT|START|HAVING|;|$) blocks and JOIN <table>
  const joinRe = /\bJOIN\s+(?:[A-Z0-9_$#]+\.)?([A-Z][A-Z0-9_$#]{2,60})\b/gi;
  let m;
  while ((m = joinRe.exec(upperSql)) !== null) {
    const t = m[1].toUpperCase();
    if (t !== viewName && knownTables.has(t)) found.add(t);
  }
  const fromRe = /\bFROM\s+([\s\S]*?)(?:\bWHERE\b|\bGROUP\s+BY\b|\bORDER\s+BY\b|\bUNION\b|\bCONNECT\s+BY\b|\bSTART\s+WITH\b|\bHAVING\b|\)|;|$)/gi;
  while ((m = fromRe.exec(upperSql)) !== null) {
    const clause = m[1];
    let tm;
    tokenRe.lastIndex = 0;
    while ((tm = tokenRe.exec(clause.toUpperCase())) !== null) {
      const t = tm[1];
      if (t !== viewName && knownTables.has(t)) found.add(t);
    }
  }
  return [...found];
}

/**
 * Extracts explicit plain equality joins (aliasA.colA = aliasB.colB) written by Oracle
 * inside an official Oracle View SQL query, keeping only pairs where one side holds
 * the referenced table's primary key (ofjdbc `INF_` rule).
 */
export function extractViewSqlJoins(viewSql, knownTables, db) {
  if (!viewSql) return [];
  const cleaned = viewSql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .toUpperCase();

  // Map table aliases from FROM / JOIN clauses
  const aliasToTable = new Map();
  const aliasRe =
    /\b(?:FROM|JOIN|,)\s+(?:[A-Z0-9_$#]+\.)?([A-Z][A-Z0-9_$#]{2,60})(?:\s+(?:AS\s+)?([A-Z][A-Z0-9_$#]{0,30}))?/g;
  const sqlKw = new Set([
    "WHERE", "ON", "AND", "OR", "INNER", "LEFT", "RIGHT", "OUTER", "FULL", "CROSS",
    "JOIN", "GROUP", "ORDER", "UNION", "HAVING", "SET", "SELECT", "FROM", "AS",
  ]);

  let m;
  while ((m = aliasRe.exec(cleaned)) !== null) {
    const tbl = m[1];
    if (!knownTables.has(tbl)) continue;
    aliasToTable.set(tbl, tbl);
    const alias = m[2];
    if (alias && !sqlKw.has(alias)) {
      aliasToTable.set(alias, tbl);
    }
  }
  if (aliasToTable.size < 2) return [];

  // Extract plain column = column predicates (ignoring Oracle (+) outer join markers)
  const eqRe =
    /\b([A-Z][A-Z0-9_$#]*)\.([A-Z][A-Z0-9_$#]*)\s*(?:\(\+\)\s*)?=\s*([A-Z][A-Z0-9_$#]*)\.([A-Z][A-Z0-9_$#]*)/g;
  const pairCols = new Map(); // "tblA::tblB" -> Array<[colA, colB]>

  while ((m = eqRe.exec(cleaned)) !== null) {
    const tA = aliasToTable.get(m[1]);
    const tB = aliasToTable.get(m[3]);
    if (!tA || !tB || tA === tB) continue;
    const key = tA < tB ? `${tA}::${tB}` : `${tB}::${tA}`;
    const pair = tA < tB ? [m[2], m[4]] : [m[4], m[2]];
    if (!pairCols.has(key)) pairCols.set(key, []);
    const arr = pairCols.get(key);
    if (!arr.some((p) => p[0] === pair[0] && p[1] === pair[1])) {
      arr.push(pair);
    }
  }

  const getPkStmt = db.prepare("SELECT pk_columns FROM objects WHERE name = ?");
  const joins = [];

  for (const [key, cols] of pairCols) {
    const [tA, tB] = key.split("::");
    const pkA = JSON.parse(getPkStmt.get(tA)?.pk_columns || "[]").filter(
      (c) => !DATE_EFFECTIVE_COLS.has(c)
    );
    const pkB = JSON.parse(getPkStmt.get(tB)?.pk_columns || "[]").filter(
      (c) => !DATE_EFFECTIVE_COLS.has(c)
    );

    const aCols = cols.map((p) => p[0]);
    const bCols = cols.map((p) => p[1]);
    const aIsPk = pkA.length > 0 && pkA.every((c) => aCols.includes(c));
    const bIsPk = pkB.length > 0 && pkB.every((c) => bCols.includes(c));

    if (bIsPk && !aIsPk) {
      const matched = cols.filter((p) => pkB.includes(p[1]));
      joins.push({
        sourceTable: tA,
        sourceColumns: matched.map((p) => p[0]),
        targetTable: tB,
        targetColumns: matched.map((p) => p[1]),
      });
    } else if (aIsPk && !bIsPk) {
      const matched = cols.filter((p) => pkA.includes(p[0]));
      joins.push({
        sourceTable: tB,
        sourceColumns: matched.map((p) => p[1]),
        targetTable: tA,
        targetColumns: matched.map((p) => p[0]),
      });
    }
  }
  return joins;
}

/**
 * Deterministically resolve target primary/unique key column(s) for a verified Oracle OEDM FK.
 * Enforces Oracle base data-type compatibility (never joins VARCHAR2 to NUMBER) and checks
 * Primary Keys, Unique Keys (is_uk), and exact/suffix natural keys before falling back.
 * Never fabricates a column name that doesn't exist in targetTable.
 */
export function resolveTargetColumns(db, fk) {
  const { sourceTable, targetTable, sourceColumns } = fk;

  const targetObj = db
    .prepare("SELECT pk_columns FROM objects WHERE name = ?")
    .get(targetTable);
  if (!targetObj) {
    return { targetColumns: [], confidence: "DOCUMENTED", joinCondition: null };
  }

  let pkCols = [];
  try {
    pkCols = JSON.parse(targetObj.pk_columns || "[]");
  } catch {
    pkCols = [];
  }

  const targetColRows = db
    .prepare("SELECT column_name, data_type, is_pk, is_uk FROM columns WHERE table_name = ?")
    .all(targetTable);
  const targetColMap = new Map(
    targetColRows.map((r) => [
      r.column_name,
      { ...r, baseType: baseOracleType(r.data_type) },
    ])
  );

  // Verify source columns exist and capture their Oracle data types
  const srcColRows = db
    .prepare("SELECT column_name, data_type FROM columns WHERE table_name = ?")
    .all(sourceTable);
  const srcColMap = new Map(
    srcColRows.map((r) => [r.column_name, baseOracleType(r.data_type)])
  );
  if (srcColRows.length > 0) {
    const validSrc = sourceColumns.every((c) => srcColMap.has(c));
    if (!validSrc) {
      return { targetColumns: [], confidence: "DOCUMENTED", joinCondition: null };
    }
  }

  const typesCompatible = (srcCol, tgtColName) => {
    const tInfo = targetColMap.get(tgtColName);
    if (!tInfo) return false;
    const sType = srcColMap.get(srcCol) || "";
    const tType = tInfo.baseType || "";
    if (sType && tType && sType !== tType) return false;
    return true;
  };

  const nonDatePk = pkCols.filter((c) => !DATE_EFFECTIVE_COLS.has(c));
  const ukCols = targetColRows.filter((r) => r.is_uk === 1).map((r) => r.column_name);

  let resolved = [];

  if (sourceColumns.length === 1) {
    const srcCol = sourceColumns[0];
    const singlePk =
      pkCols.length === 1
        ? pkCols[0]
        : nonDatePk.length === 1
        ? nonDatePk[0]
        : null;

    // 1. Exact column name is part of target PK and data type matches
    if (pkCols.includes(srcCol) && typesCompatible(srcCol, srcCol)) {
      resolved = [srcCol];
    }
    // 2. Exact column name is a target Unique Key (e.g., PERIOD_SET_NAME, PERIOD_TYPE) and type matches
    else if (ukCols.includes(srcCol) && typesCompatible(srcCol, srcCol)) {
      resolved = [srcCol];
    }
    // 3. Non-self table has the exact same column name (compatible type) AND srcCol is NOT a
    //    role-prefixed alias of target's single PK (e.g., AP_INVOICE_LINES_ALL.PO_LINE_ID ->
    //    PO_LINE_LOCATIONS_ALL.PO_LINE_ID instead of LINE_LOCATION_ID, while keeping
    //    BILL_TO_SITE_USE_ID -> SITE_USE_ID)
    else if (
      sourceTable !== targetTable &&
      targetColMap.has(srcCol) &&
      typesCompatible(srcCol, srcCol) &&
      (!singlePk || (srcCol !== singlePk && !srcCol.endsWith("_" + singlePk)))
    ) {
      resolved = [srcCol];
    }
    // 4. Target has a single PK (or single non-date PK) with compatible Oracle data type
    else if (singlePk && typesCompatible(srcCol, singlePk)) {
      resolved = [singlePk];
    }
    // 5. Target has a compatible Unique Key whose name is a suffix of srcCol
    //    (e.g., ACCOUNTED_PERIOD_TYPE -> PERIOD_TYPE, FROM_ASSET_NUMBER -> ASSET_NUMBER,
    //     TARGET_LEDGER_NAME -> NAME)
    else {
      const suffixUks = ukCols
        .filter((u) => typesCompatible(srcCol, u) && srcCol.endsWith("_" + u))
        .sort((a, b) => b.length - a.length);
      if (suffixUks.length > 0) {
        resolved = [suffixUks[0]];
      } else {
        // Fallback: compatible non-PK natural key suffix (e.g. ASSET_NUMBER, PERIOD_TYPE, NAME)
        const naturalSuffix = targetColRows
          .filter(
            (r) =>
              typesCompatible(srcCol, r.column_name) &&
              r.column_name.length >= 4 &&
              srcCol.endsWith("_" + r.column_name) &&
              /(?:_NAME|_TYPE|_CODE|_NUMBER|_NUM|_KEY)$/.test(r.column_name)
          )
          .sort((a, b) => b.column_name.length - a.column_name.length);
        if (naturalSuffix.length === 1) {
          resolved = [naturalSuffix[0].column_name];
        } else if (targetColMap.has(srcCol) && typesCompatible(srcCol, srcCol)) {
          resolved = [srcCol];
        }
      }
    }
  } else {
    // Composite FK (2+ columns)
    if (sourceColumns.every((c) => typesCompatible(c, c))) {
      resolved = [...sourceColumns];
    } else {
      // Order-independent smart matching against target PK / nonDatePk / UK columns
      const candPool = [
        ...new Set([...nonDatePk, ...pkCols, ...ukCols]),
      ].filter((c) => targetColMap.has(c));

      const used = new Set();
      const matched = new Array(sourceColumns.length).fill(null);

      // Pass A: exact column name matches
      for (let i = 0; i < sourceColumns.length; i++) {
        const sc = sourceColumns[i];
        if (candPool.includes(sc) && !used.has(sc) && typesCompatible(sc, sc)) {
          matched[i] = sc;
          used.add(sc);
        }
      }
      // Pass B: suffix/stem matches (e.g. ASSET_CATEGORY_ID -> CATEGORY_ID)
      for (let i = 0; i < sourceColumns.length; i++) {
        if (matched[i]) continue;
        const sc = sourceColumns[i];
        const hits = candPool.filter(
          (cand) =>
            !used.has(cand) &&
            typesCompatible(sc, cand) &&
            (sc.endsWith("_" + cand) || cand.endsWith("_" + sc))
        );
        if (hits.length === 1) {
          matched[i] = hits[0];
          used.add(hits[0]);
        }
      }
      // Pass C: if target PK has exact same cardinality and only 1 unmatched col left
      const pkBasis =
        nonDatePk.length === sourceColumns.length
          ? nonDatePk
          : pkCols.length === sourceColumns.length
          ? pkCols
          : null;
      if (pkBasis) {
        const unmatchedIdx = matched
          .map((v, idx) => (v ? -1 : idx))
          .filter((idx) => idx >= 0);
        const unusedPk = pkBasis.filter((c) => !used.has(c));
        if (
          unmatchedIdx.length === 1 &&
          unusedPk.length === 1 &&
          typesCompatible(sourceColumns[unmatchedIdx[0]], unusedPk[0])
        ) {
          matched[unmatchedIdx[0]] = unusedPk[0];
          used.add(unusedPk[0]);
        }
      }

      if (matched.every(Boolean)) {
        resolved = matched;
      }
    }
  }

  if (resolved.length === sourceColumns.length && resolved.length > 0) {
    const joinCondition = sourceColumns
      .map((sc, i) => `${sourceTable}.${sc} = ${targetTable}.${resolved[i]}`)
      .join(" AND ");
    return {
      targetColumns: resolved,
      confidence: "EXACT",
      joinCondition,
    };
  }

  return {
    targetColumns: [],
    confidence: "DOCUMENTED",
    joinCondition: null,
  };
}

/**
 * Fetch and persist validated relationships from an object's official Oracle OEDM page into SQLite.
 */
export async function syncOedmForTable(db, tableName) {
  const obj = db
    .prepare("SELECT name, object_type, oedm_url, oedm_synced, pk_columns FROM objects WHERE name = ?")
    .get(tableName);

  if (!obj) return { synced: false, reason: "not_found" };
  if (obj.oedm_synced === 1) return { synced: true, cached: true };
  if (!obj.oedm_url) {
    db.prepare("UPDATE objects SET oedm_synced = -1 WHERE name = ?").run(tableName);
    return { synced: false, reason: "no_oedm_url" };
  }

  const res = await fetch(obj.oedm_url, {
    headers: { "User-Agent": "FusionER/1.0 (Oracle Fusion ER Explorer)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    return { synced: false, reason: `http_${res.status}` };
  }
  const html = await res.text();
  const parsed = parseOedmPage(html);

  const insertRel = db.prepare(`
    INSERT OR IGNORE INTO relationships
      (source_table, source_columns, target_table, target_columns, rel_type, cardinality, confidence, source_ref, join_condition)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateRelIfBetter = db.prepare(`
    UPDATE relationships
    SET target_columns = ?, confidence = ?, join_condition = ?, source_ref = ?
    WHERE source_table = ? AND source_columns = ? AND target_table = ? AND rel_type = 'FK'
      AND confidence != 'EXACT' AND ? = 'EXACT'
  `);

  const deleteDupPkMatch = db.prepare(
    "DELETE FROM relationships WHERE rel_type = 'PK_MATCH' AND ((source_table = ? AND target_table = ?) OR (source_table = ? AND target_table = ?))"
  );

  const tableExistsStmt = db.prepare("SELECT 1 FROM objects WHERE name = ?");

  let added = 0;

  db.exec("BEGIN");
  try {
    // Update PK from OEDM if object had no PK in metadata.db
    const existingPk = JSON.parse(obj.pk_columns || "[]");
    if (existingPk.length === 0 && parsed.primaryKeyColumns.length > 0) {
      db.prepare("UPDATE objects SET pk_columns = ? WHERE name = ?").run(
        JSON.stringify(parsed.primaryKeyColumns),
        tableName
      );
      const markPk = db.prepare(
        "UPDATE columns SET is_pk = 1 WHERE table_name = ? AND column_name = ?"
      );
      for (const c of parsed.primaryKeyColumns) {
        markPk.run(tableName, c);
      }
    }

    // Persist validated Foreign Keys
    for (const fk of parsed.foreignKeys) {
      // Only include relationships where both tables exist in our catalog
      if (!tableExistsStmt.get(fk.sourceTable) || !tableExistsStmt.get(fk.targetTable)) {
        continue;
      }
      const { targetColumns, confidence, joinCondition } = resolveTargetColumns(db, fk);
      const srcJson = JSON.stringify(fk.sourceColumns);
      const tgtJson = JSON.stringify(targetColumns);
      const info = insertRel.run(
        fk.sourceTable,
        srcJson,
        fk.targetTable,
        tgtJson,
        "FK",
        "N:1",
        confidence,
        obj.oedm_url,
        joinCondition
      );
      if (info.changes > 0) {
        added++;
        deleteDupPkMatch.run(fk.sourceTable, fk.targetTable, fk.targetTable, fk.sourceTable);
      } else if (confidence === "EXACT") {
        updateRelIfBetter.run(
          tgtJson,
          confidence,
          joinCondition,
          obj.oedm_url,
          fk.sourceTable,
          srcJson,
          fk.targetTable,
          confidence
        );
      }
    }

    // Persist View SQL & View-to-Base-Table Lineage
    if (parsed.viewSql) {
      db.prepare("UPDATE objects SET view_sql = ? WHERE name = ?").run(
        parsed.viewSql,
        tableName
      );
      // Extract base tables validated against our objects catalog
      const allKnown = new Set(
        db.prepare("SELECT name FROM objects").all().map((r) => r.name)
      );
      const baseTables = extractViewSourceTables(tableName, parsed.viewSql, allKnown);
      for (const bt of baseTables) {
        const info = insertRel.run(
          tableName,
          "[]",
          bt,
          "[]",
          "VIEW_SOURCE",
          "VIEW",
          "EXACT",
          obj.oedm_url,
          null
        );
        if (info.changes > 0) added++;
      }

      // Extract Oracle-authored table-to-table JOIN predicates from the View SQL (ofjdbc INF_ rule)
      const viewJoins = extractViewSqlJoins(parsed.viewSql, allKnown, db);
      for (const vj of viewJoins) {
        const joinCond = vj.sourceColumns
          .map((sc, i) => `${vj.sourceTable}.${sc} = ${vj.targetTable}.${vj.targetColumns[i]}`)
          .join(" AND ");
        const info = insertRel.run(
          vj.sourceTable,
          JSON.stringify(vj.sourceColumns),
          vj.targetTable,
          JSON.stringify(vj.targetColumns),
          "VIEW_JOIN",
          "N:1",
          "EXACT",
          `${obj.oedm_url} (via ${tableName})`,
          joinCond
        );
        if (info.changes > 0) added++;
      }
    }

    db.prepare("UPDATE objects SET oedm_synced = 1 WHERE name = ?").run(tableName);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    synced: true,
    cached: false,
    foreignKeysFound: parsed.foreignKeys.length,
    relationshipsAdded: added,
    hasViewSql: Boolean(parsed.viewSql),
  };
}
