/**
 * ETL Script: Builds compact, indexed SQLite catalog (data/fusion-meta.sqlite)
 * from user-supplied Oracle Fusion metadata.db (DuckDB) + official Oracle 26D
 * OEDM Tables & Views TOCs (docs.oracle.com/en/cloud/saas/).
 *
 * Strips ~700MB of vector embeddings and keeps ONLY accurate relational metadata:
 * tables, views, columns, primary keys, unique keys, modules, and official OEDM URLs.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { OEDM_BOOKS, HCM_SECURED_VIEWS, parseOedmToc } from "./oedm-parser.mjs";

const ROOT = process.cwd();
const CACHE_DIR = path.join(ROOT, ".cache");
const DATA_DIR = path.join(ROOT, "data");
const LOCAL_DUCKDB = path.join(
  CACHE_DIR,
  "duckdb",
  process.platform === "win32" ? "duckdb.exe" : "duckdb"
);
const DUCKDB_BIN = fs.existsSync(LOCAL_DUCKDB) ? LOCAL_DUCKDB : "duckdb";
const OFRAG_DB = path.join(CACHE_DIR, "ofrag_metadata.db");
const SQLITE_OUT = path.join(DATA_DIR, "fusion-meta.sqlite");

const TYPE_MAP = {
  V: "VARCHAR2",
  N: "NUMBER",
  D: "DATE",
  I: "INTEGER",
};

const APP_PILLAR_FALLBACK = {
  AP: "Financials", AR: "Financials", GL: "Financials", FA: "Financials",
  CE: "Financials", XLA: "Financials", ZX: "Financials", IBY: "Financials",
  FUN: "Financials", XLE: "Financials", IEX: "Financials", FV: "Financials",
  JG: "Financials", JL: "Financials", JA: "Financials", JE: "Financials",
  PO: "Procurement", POZ: "Procurement", POR: "Procurement", PON: "Procurement",
  PRC: "Procurement", OKC: "Procurement",
  INV: "SCM", EGP: "SCM", EGO: "SCM", DOO: "SCM", WSH: "SCM", RCV: "SCM",
  CST: "SCM", CMR: "SCM", WIS: "SCM", WIE: "SCM", MSC: "SCM", QP: "SCM",
  MNT: "SCM", CSE: "SCM", DOS: "SCM", VRM: "SCM",
  PER: "HCM", PAY: "HCM", HRG: "HCM", HRC: "HCM", HWM: "HCM", BEN: "HCM",
  CMP: "HCM", ANC: "HCM", IRC: "HCM", HRT: "HCM", HWR: "HCM", HLF: "HCM",
  HRQ: "HCM", ORA: "HCM",
  PJF: "Projects", PJC: "Projects", PJB: "Projects", PJO: "Projects",
  PJT: "Projects", PJS: "Projects", GMS: "Projects",
  HZ: "Common Features", FND: "Common Features", ATK: "Common Features",
  ZMM: "Common Features", RCS: "Common Features",
  MOO: "Sales & Service", ZCA: "Sales & Service", SVC: "Sales & Service",
  MKL: "Sales & Service", MKT: "Sales & Service", CN: "Sales & Service",
  OSS: "Sales & Service",
};

function ensureInputs() {
  if (!fs.existsSync(OFRAG_DB)) {
    throw new Error(`metadata.db not found at ${OFRAG_DB}. Download it into .cache/ofrag_metadata.db first.`);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function exportFromDuckDB() {
  console.log("[1/4] Exporting relational tables from DuckDB metadata.db (stripping embeddings)...");
  const t0 = Date.now();
  const exportDir = path.join(CACHE_DIR, "export_csv");
  fs.mkdirSync(exportDir, { recursive: true });

  const sql = `
    COPY (
      SELECT table_id, UPPER(TRIM(table_name)) AS table_name,
             COALESCE(NULLIF(TRIM(app_short_name), ''), 'FND') AS app_short_name,
             COALESCE(NULLIF(TRIM(table_type), ''), 'T') AS table_type,
             COALESCE(TRIM(description), '') AS description,
             COALESCE(TRIM(status), '') AS status
      FROM cached_tables
      WHERE table_name IS NOT NULL AND TRIM(table_name) != ''
    ) TO '${exportDir.replace(/\\/g, "/")}/tables.csv' (HEADER, DELIMITER ',');

    COPY (
      SELECT t.table_id, UPPER(TRIM(t.table_name)) AS table_name,
             UPPER(TRIM(c.column_name)) AS column_name,
             COALESCE(TRIM(c.column_type), 'V') AS column_type,
             COALESCE(c.width, 0) AS width,
             CASE WHEN UPPER(COALESCE(c.nullable, 'Y')) = 'N' THEN 0 ELSE 1 END AS nullable,
             COALESCE(c.column_sequence, 0) AS ordinal,
             COALESCE(TRIM(c.description), '') AS description,
             c.column_id
      FROM cached_columns c
      JOIN cached_tables t ON t.table_id = c.table_id
      WHERE c.column_name IS NOT NULL AND TRIM(c.column_name) != ''
    ) TO '${exportDir.replace(/\\/g, "/")}/columns.csv' (HEADER, DELIMITER ',');

    COPY (
      WITH ranked_pks AS (
        SELECT table_id, primary_key_id, column_id, pk_sequence,
               DENSE_RANK() OVER (PARTITION BY table_id ORDER BY primary_key_id ASC) AS key_rank
        FROM cached_primary_keys
      )
      SELECT UPPER(TRIM(t.table_name)) AS table_name,
             UPPER(TRIM(c.column_name)) AS column_name,
             r.key_rank,
             r.pk_sequence
      FROM ranked_pks r
      JOIN cached_tables t ON t.table_id = r.table_id
      JOIN cached_columns c ON c.table_id = r.table_id AND c.column_id = r.column_id
      ORDER BY t.table_name, r.key_rank, r.pk_sequence
    ) TO '${exportDir.replace(/\\/g, "/")}/pks.csv' (HEADER, DELIMITER ',');
  `;

  execFileSync(DUCKDB_BIN, ["-readonly", OFRAG_DB, "-c", sql], {
    stdio: "inherit",
  });
  console.log(`   Done exporting in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return exportDir;
}

/**
 * Fast RFC-4180 streaming CSV parser (handles quoted newlines and doubled quotes).
 */
function parseCsvFile(filePath, onRow) {
  const buf = fs.readFileSync(filePath, "utf8");
  let i = 0;
  const len = buf.length;
  let headers = null;
  let row = [];
  let field = "";
  let inQuotes = false;

  while (i < len) {
    const ch = buf[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && buf[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
    } else {
      if (ch === '"') {
        inQuotes = true;
        i++;
      } else if (ch === ",") {
        row.push(field);
        field = "";
        i++;
      } else if (ch === "\r" || ch === "\n") {
        row.push(field);
        field = "";
        if (ch === "\r" && i + 1 < len && buf[i + 1] === "\n") i++;
        i++;
        if (row.length > 1 || row[0] !== "") {
          if (!headers) {
            headers = row;
          } else {
            onRow(row, headers);
          }
        }
        row = [];
      } else {
        field += ch;
        i++;
      }
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (headers && (row.length > 1 || row[0] !== "")) {
      onRow(row, headers);
    }
  }
}

async function fetchAllOedmTocs() {
  console.log("[2/4] Fetching official Oracle 26D OEDM Tables & Views TOCs across 7 pillars...");
  const combined = new Map();
  const results = await Promise.all(
    OEDM_BOOKS.map(async (book) => {
      try {
        const res = await fetch(book.tocUrl, {
          headers: { "User-Agent": "FusionER/1.0" },
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) {
          console.warn(`   WARN: ${book.pillar} TOC returned HTTP ${res.status}`);
          return { book, entries: new Map() };
        }
        const html = await res.text();
        const entries = parseOedmToc(html, book);
        console.log(`   ${book.pillar.padEnd(16)} (${book.code}): ${entries.size} objects indexed`);
        return { book, entries };
      } catch (e) {
        console.warn(`   WARN: Failed to fetch ${book.pillar} TOC: ${e.message}`);
        return { book, entries: new Map() };
      }
    })
  );
  for (const { entries } of results) {
    for (const [name, info] of entries) {
      if (!combined.has(name)) combined.set(name, info);
    }
  }
  console.log(`   Total unique official Oracle OEDM docs mapped: ${combined.size}`);
  return combined;
}

function buildSqlite(exportDir, oedmMap) {
  console.log("[3/4] Building indexed SQLite catalog at data/fusion-meta.sqlite...");
  const t0 = Date.now();
  if (fs.existsSync(SQLITE_OUT)) fs.unlinkSync(SQLITE_OUT);

  const db = new DatabaseSync(SQLITE_OUT);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = OFF;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -64000;

    CREATE TABLE objects (
      table_id INTEGER PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      object_type TEXT NOT NULL,
      app_short_name TEXT NOT NULL,
      pillar TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      column_count INTEGER NOT NULL DEFAULT 0,
      pk_columns TEXT NOT NULL DEFAULT '[]',
      oedm_url TEXT,
      oedm_book TEXT,
      oedm_synced INTEGER NOT NULL DEFAULT 0,
      view_sql TEXT,
      secured_view TEXT
    );

    CREATE TABLE columns (
      table_name TEXT NOT NULL,
      column_name TEXT NOT NULL,
      data_type TEXT NOT NULL,
      width INTEGER NOT NULL DEFAULT 0,
      nullable INTEGER NOT NULL DEFAULT 1,
      ordinal INTEGER NOT NULL DEFAULT 0,
      is_pk INTEGER NOT NULL DEFAULT 0,
      is_uk INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE relationships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_table TEXT NOT NULL,
      source_columns TEXT NOT NULL,
      target_table TEXT NOT NULL,
      target_columns TEXT NOT NULL,
      rel_type TEXT NOT NULL,
      cardinality TEXT NOT NULL,
      confidence TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      join_condition TEXT,
      UNIQUE(source_table, source_columns, target_table, rel_type)
    );

    CREATE TABLE meta_info (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Load PKs & UKs into memory maps first
  const pkMap = new Map(); // table -> string[]
  const pkSet = new Set(); // "table::col"
  const ukSet = new Set(); // "table::col"

  parseCsvFile(path.join(exportDir, "pks.csv"), (row) => {
    const [tableName, colName, keyRankStr] = row;
    const rank = Number(keyRankStr);
    if (rank === 1) {
      if (!pkMap.has(tableName)) pkMap.set(tableName, []);
      const arr = pkMap.get(tableName);
      if (!arr.includes(colName)) arr.push(colName);
      pkSet.add(`${tableName}::${colName}`);
    } else {
      ukSet.add(`${tableName}::${colName}`);
    }
  });

  // Insert objects
  const insertObj = db.prepare(`
    INSERT OR IGNORE INTO objects
      (table_id, name, object_type, app_short_name, pillar, description, status, pk_columns, oedm_url, oedm_book, secured_view)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let objCount = 0;
  let oedmMatched = 0;

  db.exec("BEGIN");
  parseCsvFile(path.join(exportDir, "tables.csv"), (row) => {
    const [tableIdStr, name, appShort, tableType, desc, status] = row;
    const oedm = oedmMap.get(name);
    const pillar = oedm?.pillar || APP_PILLAR_FALLBACK[appShort] || "Other / Extensions";
    const pks = pkMap.get(name) || [];
    const securedView = HCM_SECURED_VIEWS[name] || null;
    if (oedm) oedmMatched++;
    insertObj.run(
      Number(tableIdStr),
      name,
      tableType === "V" ? "V" : "T",
      appShort,
      pillar,
      desc,
      status,
      JSON.stringify(pks),
      oedm?.url || null,
      oedm?.pillar || null,
      securedView
    );
    objCount++;
  });
  db.exec("COMMIT");
  console.log(`   Inserted ${objCount} objects (${oedmMatched} matched to official Oracle 26D OEDM pages)`);

  // Insert columns & track counts
  const insertCol = db.prepare(`
    INSERT INTO columns
      (table_name, column_name, data_type, width, nullable, ordinal, is_pk, is_uk, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const colCounts = new Map();
  let colCount = 0;

  db.exec("BEGIN");
  parseCsvFile(path.join(exportDir, "columns.csv"), (row) => {
    const [, tableName, colName, rawType, widthStr, nullableStr, ordinalStr, desc] = row;
    const dataType = TYPE_MAP[rawType] || rawType;
    const key = `${tableName}::${colName}`;
    insertCol.run(
      tableName,
      colName,
      dataType,
      Number(widthStr) || 0,
      Number(nullableStr),
      Number(ordinalStr) || 0,
      pkSet.has(key) ? 1 : 0,
      ukSet.has(key) ? 1 : 0,
      desc
    );
    colCounts.set(tableName, (colCounts.get(tableName) || 0) + 1);
    colCount++;
  });
  db.exec("COMMIT");
  console.log(`   Inserted ${colCount} columns`);

  // Update column counts
  const updCount = db.prepare("UPDATE objects SET column_count = ? WHERE name = ?");
  db.exec("BEGIN");
  for (const [tName, cnt] of colCounts) {
    updCount.run(cnt, tName);
  }
  db.exec("COMMIT");

  // Create indexes & FTS5 search index
  console.log("[4/4] Creating indexes and FTS5 search index...");
  db.exec(`
    CREATE INDEX idx_objects_app ON objects(app_short_name);
    CREATE INDEX idx_objects_pillar ON objects(pillar);
    CREATE INDEX idx_objects_type ON objects(object_type);
    CREATE INDEX idx_columns_table ON columns(table_name, ordinal);
    CREATE INDEX idx_columns_name ON columns(column_name);
    CREATE INDEX idx_rel_source ON relationships(source_table);
    CREATE INDEX idx_rel_target ON relationships(target_table);

    CREATE VIRTUAL TABLE objects_fts USING fts5(
      name,
      app_short_name,
      pillar,
      description,
      content='objects',
      content_rowid='table_id',
      tokenize='unicode61 tokenchars ''_'''
    );
    INSERT INTO objects_fts(objects_fts) VALUES('rebuild');
  `);

  const setMeta = db.prepare("INSERT OR REPLACE INTO meta_info (key, value) VALUES (?, ?)");
  setMeta.run("built_at", new Date().toISOString());
  setMeta.run("oedm_toc_mapped", String(oedmMatched));
  setMeta.run("schema_source", "Oracle Fusion FND metadata (local ETL) + Official Oracle 26D OEDM Documentation");

  db.exec("PRAGMA journal_mode = DELETE;");
  db.close();

  const sizeMb = (fs.statSync(SQLITE_OUT).size / (1024 * 1024)).toFixed(1);
  console.log(`Done! SQLite catalog ready at data/fusion-meta.sqlite (${sizeMb} MB) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

ensureInputs();
const exportDir = exportFromDuckDB();
const oedmMap = await fetchAllOedmTocs();
buildSqlite(exportDir, oedmMap);
