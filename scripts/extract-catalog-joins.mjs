/**
 * Streaming extractor for Oracle Fusion Cloud BI Publisher `shared.catalog` archives.
 *
 * Reads the zlib-compressed OBIEE/BIP catalog stream in constant memory,
 * strictly skips `/shared/Custom/` (customer-specific reports), parses `<sql>` blocks
 * from Oracle-seeded `.xdm` Data Models, validates every table & column against our
 * `data/fusion-meta.sqlite` catalog (including Oracle data-type compatibility), and
 * outputs aggregated verified join signatures to `.cache/catalog_joins.json`.
 *
 * No raw SQL text, customer URLs, or custom folder content is ever persisted.
 *
 * Usage:
 *   node scripts/extract-catalog-joins.mjs "C:\path\to\shared.catalog"
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";

const catalogPath = process.argv[2];
if (!catalogPath || !fs.existsSync(catalogPath)) {
  console.error("Usage: node scripts/extract-catalog-joins.mjs <path-to-shared.catalog>");
  process.exit(1);
}

const DB_PATH = path.resolve("data/fusion-meta.sqlite");
const OUT_PATH = path.resolve(".cache/catalog_joins.json");
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });

// Load catalog tables, columns, PKs, UKs, and data types into memory for fast validation
const db = new DatabaseSync(DB_PATH, { readOnly: true });

const knownTables = new Set();
const tableMeta = new Map(); // name -> { type, app, pk: Set<string>, uks: Set<string> }
for (const r of db
  .prepare("SELECT name, object_type, app_short_name, pk_columns FROM objects")
  .all()) {
  knownTables.add(r.name);
  let pk = [];
  try {
    pk = JSON.parse(r.pk_columns || "[]");
  } catch {
    pk = [];
  }
  tableMeta.set(r.name, {
    type: r.object_type,
    app: r.app_short_name,
    pk: new Set(pk),
    uks: new Set(),
  });
}

function baseType(dt) {
  const s = String(dt || "").toUpperCase();
  if (s.startsWith("VARCHAR") || s.startsWith("CHAR") || s.startsWith("NVARCHAR") || s.startsWith("CLOB")) return "STR";
  if (s.startsWith("NUMBER") || s.startsWith("INT") || s.startsWith("FLOAT") || s.startsWith("BINARY_")) return "NUM";
  if (s.startsWith("DATE") || s.startsWith("TIMESTAMP")) return "DATE";
  return s;
}

const colTypes = new Map(); // "TABLE.COL" -> baseType
for (const r of db
  .prepare("SELECT table_name, column_name, data_type, is_uk FROM columns")
  .all()) {
  colTypes.set(`${r.table_name}.${r.column_name}`, baseType(r.data_type));
  if (r.is_uk === 1) {
    tableMeta.get(r.table_name)?.uks.add(r.column_name);
  }
}
db.close();

console.log(
  `Loaded ${knownTables.size.toLocaleString()} catalog objects and ${colTypes.size.toLocaleString()} columns.`
);

const SQL_KEYWORDS = new Set([
  "WHERE", "ON", "AND", "OR", "INNER", "LEFT", "RIGHT", "OUTER", "FULL", "CROSS",
  "NATURAL", "JOIN", "GROUP", "ORDER", "UNION", "INTERSECT", "MINUS", "HAVING",
  "SET", "SELECT", "FROM", "AS", "BY", "START", "CONNECT", "WITH", "INTO",
  "VALUES", "FETCH", "OFFSET", "FOR", "UPDATE", "USING", "WHEN", "THEN", "ELSE",
  "END", "CASE", "IN", "NOT", "IS", "NULL", "EXISTS", "BETWEEN", "LIKE",
]);

const AUDIT_COLS = new Set([
  "CREATED_BY",
  "LAST_UPDATED_BY",
  "CREATION_DATE",
  "LAST_UPDATE_DATE",
  "LAST_UPDATE_LOGIN",
  "OBJECT_VERSION_NUMBER",
  "REQUEST_ID",
  "JOB_DEFINITION_NAME",
  "JOB_DEFINITION_PACKAGE",
  "PROGRAM_NAME",
  "PROGRAM_APP_NAME",
  "LAST_UPDATE_SESSION_ID",
]);

function decodeXml(str) {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/**
 * Strip comments and string literals while keeping structure intact.
 */
function cleanSql(raw) {
  let s = raw;
  // Unwrap CDATA if present
  const cdata = s.match(/<!\[CDATA\[([\s\S]*?)\]\]>/i);
  if (cdata) {
    s = cdata[1];
  } else {
    s = decodeXml(s);
  }
  // Remove block comments, line comments, and single-quoted string literals
  s = s
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\r\n]*/g, " ")
    .replace(/'(?:''|[^'])*'/g, "'STR'")
    .toUpperCase();
  return s;
}

/**
 * Extract balanced parenthesized subqueries as independent blocks so aliases inside
 * subqueries do not collide with outer query aliases.
 */
function splitQueryScopes(sql) {
  const scopes = [];
  const stack = [];
  let out = "";

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "(") {
      // Check if this is Oracle outer join operator (+)
      if (sql[i + 1] === "+" && sql[i + 2] === ")") {
        out += "(+)";
        i += 2;
        continue;
      }
      stack.push(out);
      out = "";
    } else if (ch === ")") {
      const inner = out;
      if (/\bSELECT\b[\s\S]*\bFROM\b/.test(inner)) {
        scopes.push(inner);
        out = (stack.pop() ?? "") + " (SUBQ) ";
      } else {
        out = (stack.pop() ?? "") + "(" + inner + ")";
      }
    } else {
      out += ch;
    }
  }
  if (/\bSELECT\b[\s\S]*\bFROM\b/.test(out)) {
    scopes.push(out);
  }
  // Further split each scope on top-level UNION / UNION ALL / INTERSECT / MINUS
  const result = [];
  for (const sc of scopes) {
    for (const part of sc.split(/\b(?:UNION(?:\s+ALL)?|INTERSECT|MINUS)\b/)) {
      if (/\bFROM\b/.test(part)) {
        result.push(part);
      }
    }
  }
  return result;
}

/**
 * Parse a single SELECT query scope and return an array of canonical join signatures:
 *   { tA, tB, colsA, colsB, isOuter }
 * where tA < tB alphabetically (or for self-joins tA === tB skipped unless distinct business key).
 */
function parseScopeJoins(scope) {
  // 1. Collect table aliases from FROM / JOIN clauses
  // Look at everything from FROM up to GROUP BY / ORDER BY / HAVING / CONNECT BY / START WITH
  const fromIdx = scope.search(/\bFROM\b/);
  if (fromIdx < 0) return [];
  const body = scope.slice(fromIdx);

  // Extract FROM ... WHERE and JOIN clauses
  const aliasToTable = new Map(); // alias -> real table name
  const aliasCount = new Map(); // alias -> number of times defined (skip ambiguous aliases)

  function registerAlias(tbl, alias) {
    if (!knownTables.has(tbl)) return;
    // Register table's own name if no alias collision
    const key = alias && !SQL_KEYWORDS.has(alias) ? alias : tbl;
    aliasCount.set(key, (aliasCount.get(key) || 0) + 1);
    aliasToTable.set(key, tbl);
    if (!alias && key !== tbl) {
      aliasToTable.set(tbl, tbl);
    }
  }

  // Match explicit JOIN <table> [AS] [alias]
  const joinRe =
    /\bJOIN\s+(?:[A-Z0-9_$#]+\.)?([A-Z][A-Z0-9_$#]{2,60})(?:\s+(?:AS\s+)?([A-Z][A-Z0-9_$#]{0,30}))?/g;
  let m;
  while ((m = joinRe.exec(body)) !== null) {
    registerAlias(m[1], m[2]);
  }

  // Match FROM <table_list> up to next major keyword
  const fromRe =
    /\bFROM\s+([\s\S]*?)(?:\bWHERE\b|\bINNER\s+JOIN\b|\bLEFT\b|\bRIGHT\b|\bFULL\b|\bCROSS\b|\bJOIN\b|\bGROUP\s+BY\b|\bORDER\s+BY\b|\bHAVING\b|\bCONNECT\s+BY\b|\bSTART\s+WITH\b|;|$)/g;
  while ((m = fromRe.exec(body)) !== null) {
    const list = m[1];
    for (const item of list.split(",")) {
      const trimmed = item.trim();
      if (!trimmed || trimmed.startsWith("(")) continue;
      const tm = trimmed.match(
        /^(?:[A-Z0-9_$#]+\.)?([A-Z][A-Z0-9_$#]{2,60})(?:\s+(?:AS\s+)?([A-Z][A-Z0-9_$#]{0,30}))?/
      );
      if (tm) {
        registerAlias(tm[1], tm[2]);
      }
    }
  }

  // Drop ambiguous aliases defined more than once in this scope
  for (const [k, cnt] of aliasCount) {
    if (cnt > 1) aliasToTable.delete(k);
  }
  if (aliasToTable.size < 2) return [];

  // 2. Extract equality predicates: aliasA.colA [(+)] = aliasB.colB [(+)]
  // Ignore predicates inside OR clauses conservatively? We check neighboring tokens.
  // Match only standalone column = column (not preceded by function name like UPPER(a.x) or arithmetic +/-/*)
  const eqRe =
    /(?<![A-Z0-9_$#.+\-*/])\b([A-Z][A-Z0-9_$#]*)\.([A-Z][A-Z0-9_$#]*)\s*(\(\+\))?\s*=\s*([A-Z][A-Z0-9_$#]*)\.([A-Z][A-Z0-9_$#]*)\s*(\(\+\))?(?![A-Z0-9_$#.+\-*/(])/g;

  // Group by (aliasPair) so composite keys stay together per alias pair!
  const pairPreds = new Map(); // "alias1||alias2" -> { t1, t2, pairs: Set<"c1=c2">, outer: boolean }

  while ((m = eqRe.exec(body)) !== null) {
    const a1 = m[1];
    const c1 = m[2];
    const outer1 = Boolean(m[3]);
    const a2 = m[4];
    const c2 = m[5];
    const outer2 = Boolean(m[6]);

    // Skip function-wrapped left-hand side like NVL(a.x, ...)=b.y or UPPER(a.x)=b.y,
    // while ALLOWING SQL keywords before '(' such as ON (a.x = b.y), WHERE (a.x = b.y), AND (a.x = b.y)
    const prevChunk = body.slice(Math.max(0, m.index - 24), m.index);
    const fnMatch = prevChunk.match(/([A-Z0-9_]+)\s*\(\s*$/);
    if (fnMatch && !SQL_KEYWORDS.has(fnMatch[1])) continue;

    const t1 = aliasToTable.get(a1);
    const t2 = aliasToTable.get(a2);
    if (!t1 || !t2 || t1 === t2) continue;
    if (AUDIT_COLS.has(c1) || AUDIT_COLS.has(c2)) continue;

    // Validate both columns exist and have compatible Oracle data types
    const bt1 = colTypes.get(`${t1}.${c1}`);
    const bt2 = colTypes.get(`${t2}.${c2}`);
    if (!bt1 || !bt2 || bt1 !== bt2) continue;

    // Canonicalize order by table name (tA < tB)
    let tA, tB, alA, alB, colA, colB;
    if (t1 < t2) {
      tA = t1; tB = t2; alA = a1; alB = a2; colA = c1; colB = c2;
    } else {
      tA = t2; tB = t1; alA = a2; alB = a1; colA = c2; colB = c1;
    }

    const pKey = `${alA}|${tA}::${alB}|${tB}`;
    let entry = pairPreds.get(pKey);
    if (!entry) {
      entry = { tA, tB, pairs: new Map(), isOuter: false };
      pairPreds.set(pKey, entry);
    }
    entry.pairs.set(`${colA}=${colB}`, [colA, colB]);
    if (outer1 || outer2) entry.isOuter = true;
  }

  const joins = [];
  for (const entry of pairPreds.values()) {
    const sortedPairs = [...entry.pairs.values()].sort((x, y) =>
      `${x[0]}=${x[1]}`.localeCompare(`${y[0]}=${y[1]}`)
    );
    // Skip bizarre 7+ column mega-joins (usually denormalized comparison predicates, not key joins)
    if (sortedPairs.length === 0 || sortedPairs.length > 6) continue;
    joins.push({
      tA: entry.tA,
      tB: entry.tB,
      colsA: sortedPairs.map((p) => p[0]),
      colsB: sortedPairs.map((p) => p[1]),
      isOuter: entry.isOuter,
    });
  }
  return joins;
}

// Aggregated stats across the entire catalog
// sigKey = "tA|colA1,colA2|tB|colB1,colB2" -> { tA, tB, colsA, colsB, dmCount, outerCount, pillars: Set }
const joinAgg = new Map();

const topFolders = new Map();
let currentPath = "";
let isCustomPath = false;
let totalBytesIn = 0;
let totalBytesInflated = 0;
let xdmCount = 0;
let customSkipped = 0;
let sqlBlocksTotal = 0;
let sqlBlocksSeeded = 0;

// Track per-DataModel deduped join signatures so one report counts once
let currentDmSigs = new Set();

function flushDm(dmPath) {
  if (currentDmSigs.size === 0) return;
  const pillar = (dmPath.split("/")[2] || "Common").slice(0, 32);
  for (const sigKey of currentDmSigs) {
    let agg = joinAgg.get(sigKey);
    if (!agg) {
      const [tA, cA, tB, cB] = sigKey.split("|");
      agg = {
        tA,
        tB,
        colsA: cA.split(","),
        colsB: cB.split(","),
        dmCount: 0,
        pillars: new Set(),
      };
      joinAgg.set(sigKey, agg);
    }
    agg.dmCount++;
    if (agg.pillars.size < 4) agg.pillars.add(pillar);
  }
  currentDmSigs.clear();
}

const fileSize = fs.statSync(catalogPath).size;
const startTime = Date.now();
let lastLog = startTime;

const rs = fs.createReadStream(catalogPath, { highWaterMark: 256 * 1024 });
rs.on("data", (chunk) => {
  totalBytesIn += chunk.length;
});

const inf = zlib.createInflate({ chunkSize: 256 * 1024 });

let carry = "";
// Capture markers in stream order: "OriginalPath" JSON entries and <sql>...</sql> blocks
const TOKEN_RE = /"OriginalPath"\s*:\s*"([^"]{1,500})"|<sql\b[^>]*>([\s\S]*?)<\/sql>/gi;

inf.on("data", (chunk) => {
  totalBytesInflated += chunk.length;
  const text = carry + chunk.toString("latin1");

  // Find safe scan cutoff: don't cut in the middle of an open <sql> tag or "OriginalPath"
  let safeEnd = text.length;
  const lastSqlOpen = text.toLowerCase().lastIndexOf("<sql");
  if (lastSqlOpen !== -1) {
    const closeAfter = text.toLowerCase().indexOf("</sql>", lastSqlOpen);
    if (closeAfter === -1) {
      // Keep unfinished <sql> block in carry (cap at 512 KB to avoid runaway memory on malformed data)
      if (text.length - lastSqlOpen < 512 * 1024) {
        safeEnd = lastSqlOpen;
      }
    }
  }
  const lastPathIdx = text.lastIndexOf('"OriginalPath"');
  if (lastPathIdx !== -1 && lastPathIdx < safeEnd && text.length - lastPathIdx < 600) {
    safeEnd = Math.min(safeEnd, lastPathIdx);
  }

  const slice = text.slice(0, safeEnd);
  carry = text.slice(safeEnd);
  if (carry.length > 600 * 1024) {
    carry = carry.slice(-64 * 1024);
  }

  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(slice)) !== null) {
    if (m[1] !== undefined) {
      // New catalog item path
      const newPath = m[1];
      if (newPath !== currentPath) {
        flushDm(currentPath);
        currentPath = newPath;
        const parts = newPath.split("/").filter(Boolean);
        if (parts.length >= 2) {
          const top = `/${parts[0]}/${parts[1]}`;
          topFolders.set(top, (topFolders.get(top) || 0) + 1);
        }
        isCustomPath =
          /^\/shared\/custom(\/|$)/i.test(newPath) ||
          /\/custom\//i.test(newPath);
        if (newPath.toLowerCase().endsWith(".xdm")) {
          if (isCustomPath) customSkipped++;
          else xdmCount++;
        }
      }
    } else if (m[2] !== undefined) {
      sqlBlocksTotal++;
      if (isCustomPath) continue;
      sqlBlocksSeeded++;
      const cleaned = cleanSql(m[2]);
      if (!cleaned.includes("FROM") || !cleaned.includes("=")) continue;
      const scopes = splitQueryScopes(cleaned);
      for (const sc of scopes) {
        const joins = parseScopeJoins(sc);
        for (const j of joins) {
          const sigKey = `${j.tA}|${j.colsA.join(",")}|${j.tB}|${j.colsB.join(",")}`;
          currentDmSigs.add(sigKey);
        }
      }
    }
  }

  const now = Date.now();
  if (now - lastLog > 5000) {
    lastLog = now;
    const pct = ((totalBytesIn / fileSize) * 100).toFixed(1);
    const infGB = (totalBytesInflated / 1073741824).toFixed(2);
    const sec = ((now - startTime) / 1000).toFixed(0);
    console.log(
      `[${sec}s] ${pct}% read (${infGB} GB inflated) | seeded XDMs: ${xdmCount} (custom skipped: ${customSkipped}) | SQL blocks: ${sqlBlocksSeeded}/${sqlBlocksTotal} | unique join sigs: ${joinAgg.size}`
    );
  }
});

let finished = false;
function finalize(reason) {
  if (finished) return;
  finished = true;
  flushDm(currentPath);
  const sec = ((Date.now() - startTime) / 1000).toFixed(1);
  const infGB = (totalBytesInflated / 1073741824).toFixed(2);
  const pct = ((totalBytesIn / fileSize) * 100).toFixed(1);
  console.log(`\nDONE (${reason}) in ${sec}s! Read ${pct}%, inflated ${infGB} GB.`);
  console.log({
    seededXdms: xdmCount,
    customXdmsSkipped: customSkipped,
    sqlBlocksTotal,
    sqlBlocksSeeded,
    uniqueJoinSignatures: joinAgg.size,
  });
  console.log(
    "Top folders:",
    [...topFolders.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
  );

  const rows = [...joinAgg.values()]
    .map((r) => ({
      tA: r.tA,
      tB: r.tB,
      colsA: r.colsA,
      colsB: r.colsB,
      dmCount: r.dmCount,
      pillars: [...r.pillars],
    }))
    .sort((a, b) => b.dmCount - a.dmCount);

  fs.writeFileSync(
    OUT_PATH,
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      stats: {
        seededXdms: xdmCount,
        customXdmsSkipped: customSkipped,
        sqlBlocksTotal,
        sqlBlocksSeeded,
        uniqueJoinSignatures: rows.length,
      },
      joins: rows,
    })
  );
  console.log(`Saved ${rows.length.toLocaleString()} aggregated join signatures to ${OUT_PATH}`);

  console.log("\n=== SAMPLE GL JOINS FROM SEEDED ORACLE BIP ===");
  const glSet = new Set([
    "GL_LEDGERS",
    "GL_PERIODS",
    "GL_PERIOD_SETS",
    "GL_PERIOD_TYPES",
    "GL_PERIOD_STATUSES",
    "GL_BALANCES",
    "GL_JE_HEADERS",
    "GL_JE_LINES",
    "GL_CODE_COMBINATIONS",
  ]);
  for (const r of rows.filter((x) => glSet.has(x.tA) && glSet.has(x.tB)).slice(0, 30)) {
    const cond = r.colsA.map((c, i) => `${r.tA}.${c} = ${r.tB}.${r.colsB[i]}`).join(" AND ");
    console.log(`  (${r.dmCount} DMs) ${cond}`);
  }
}

inf.on("end", () => finalize("clean-eof"));

inf.on("error", (err) => {
  if (totalBytesIn > fileSize * 0.5) {
    console.warn(`Inflate ended with ${err.code || err.message} after ${((totalBytesIn / fileSize) * 100).toFixed(1)}% read; saving extracted joins.`);
    finalize(err.code || "partial-eof");
  } else {
    console.error("Inflate error:", err);
    process.exit(1);
  }
});

rs.pipe(inf);
