/**
 * Exports compact static JSON pieces from data/fusion-meta.sqlite into public/data/
 * so FusionER runs 100% statically on Vercel CDN with zero external database servers.
 *
 * Output files (all well under GitHub's 100 MB limit):
 *  - public/data/catalog.json       (27,878 tables & views as compact tuples)
 *  - public/data/relationships.json (all verified FKs, View Joins, PK Matches)
 *  - public/data/key-columns.json   (key/ID column index for fast By Column search)
 *  - public/data/views-sql.json     (official Oracle View SQL queries)
 *  - public/data/modules/<APP>.json (per-module column details, lazy-loaded on demand)
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";

const ROOT = process.cwd();
const SQLITE_PATH = path.join(ROOT, "data", "fusion-meta.sqlite");
const OUT_DIR = path.join(ROOT, "public", "data");
const MOD_DIR = path.join(OUT_DIR, "modules");

if (!fs.existsSync(SQLITE_PATH)) {
  throw new Error(`Missing ${SQLITE_PATH}. Run npm run build:meta first.`);
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(MOD_DIR, { recursive: true });

const db = new DatabaseSync(SQLITE_PATH, { readOnly: true });
const t0 = Date.now();

function safeFileKey(app) {
  return String(app || "FND").replace(/[^A-Za-z0-9_-]/g, "_");
}

// 1. Export compact catalog.json
// Tuple: [name, objectType, app, pillar, colCount, pkCols, oedmUrl, oedmSynced, securedView, description]
console.log("[1/5] Exporting public/data/catalog.json...");
const objects = db
  .prepare(
    `SELECT name, object_type, app_short_name, pillar, column_count, pk_columns,
            oedm_url, oedm_synced, secured_view, description
     FROM objects
     ORDER BY name ASC`
  )
  .all();

const catalogTuples = objects.map((o) => [
  o.name,
  o.object_type,
  o.app_short_name,
  o.pillar,
  o.column_count,
  JSON.parse(o.pk_columns || "[]"),
  o.oedm_url || "",
  o.oedm_synced,
  o.secured_view || "",
  o.description || "",
]);
const catalogStr = JSON.stringify(catalogTuples);
fs.writeFileSync(path.join(OUT_DIR, "catalog.json"), catalogStr);
console.log(
  `   catalog.json: ${(catalogStr.length / 1048576).toFixed(2)} MB raw (${(
    zlib.gzipSync(catalogStr).length / 1048576
  ).toFixed(2)} MB gz)`
);

// 2. Export compact relationships.json
// Tuple: [id, sourceTable, sourceCols, targetTable, targetCols, relType, cardinality, confidence, sourceRef, joinCondition]
console.log("[2/5] Exporting public/data/relationships.json...");
const rels = db
  .prepare(
    `SELECT id, source_table, source_columns, target_table, target_columns,
            rel_type, cardinality, confidence, source_ref, join_condition
     FROM relationships
     ORDER BY CASE rel_type WHEN 'FK' THEN 1 WHEN 'BIP_JOIN' THEN 2 WHEN 'VIEW_JOIN' THEN 3 WHEN 'VIEW_SOURCE' THEN 4 ELSE 5 END, id ASC`
  )
  .all();

const relTuples = rels.map((r) => [
  r.id,
  r.source_table,
  JSON.parse(r.source_columns || "[]"),
  r.target_table,
  JSON.parse(r.target_columns || "[]"),
  r.rel_type,
  r.cardinality,
  r.confidence,
  r.source_ref || "",
  r.join_condition || "",
]);
const relStr = JSON.stringify(relTuples);
fs.writeFileSync(path.join(OUT_DIR, "relationships.json"), relStr);
console.log(
  `   relationships.json: ${(relStr.length / 1048576).toFixed(2)} MB raw (${(
    zlib.gzipSync(relStr).length / 1048576
  ).toFixed(2)} MB gz)`
);

// 3. Export pre-seeded official View SQL queries
console.log("[3/5] Exporting public/data/views-sql.json...");
const viewSqlRows = db
  .prepare("SELECT name, view_sql FROM objects WHERE view_sql IS NOT NULL AND view_sql != ''")
  .all();
const viewSqlMap = Object.fromEntries(viewSqlRows.map((r) => [r.name, r.view_sql]));
fs.writeFileSync(path.join(OUT_DIR, "views-sql.json"), JSON.stringify(viewSqlMap));

// 4. Export per-module column JSON chunks + key-columns index
console.log("[4/5] Exporting per-module column files & key-columns index...");
const appByTable = new Map(objects.map((o) => [o.name, safeFileKey(o.app_short_name)]));
const modulesData = new Map(); // safeApp -> Record<tableName, Array<tuple>>
const keyColsIndex = new Map(); // colName -> Array<tableName>

const colRows = db
  .prepare(
    `SELECT table_name, column_name, data_type, width, nullable, ordinal, is_pk, is_uk, description
     FROM columns
     ORDER BY table_name, ordinal ASC`
  )
  .all();

for (const c of colRows) {
  const app = appByTable.get(c.table_name) || "FND";
  let modObj = modulesData.get(app);
  if (!modObj) {
    modObj = {};
    modulesData.set(app, modObj);
  }
  if (!modObj[c.table_name]) modObj[c.table_name] = [];
  // Compact tuple: [name, type, width, nullable(0|1), ordinal, isPk(0|1), isUk(0|1), desc]
  modObj[c.table_name].push([
    c.column_name,
    c.data_type,
    c.width,
    c.nullable,
    c.ordinal,
    c.is_pk,
    c.is_uk,
    c.description || "",
  ]);

  // Index PKs, UKs, and ID/CODE/NUM/KEY columns for instant global By Column search
  if (c.is_pk || c.is_uk || /(_ID|_CODE|_NUM|_NUMBER|_KEY)$/.test(c.column_name)) {
    let arr = keyColsIndex.get(c.column_name);
    if (!arr) {
      arr = [];
      keyColsIndex.set(c.column_name, arr);
    }
    if (arr.length < 150) arr.push(c.table_name);
  }
}

let totalModBytes = 0;
let maxModBytes = 0;
let maxModName = "";
for (const [app, data] of modulesData) {
  const json = JSON.stringify(data);
  fs.writeFileSync(path.join(MOD_DIR, `${app}.json`), json);
  totalModBytes += json.length;
  if (json.length > maxModBytes) {
    maxModBytes = json.length;
    maxModName = app;
  }
}

const keyColsObj = Object.fromEntries(keyColsIndex);
const keyColsStr = JSON.stringify(keyColsObj);
fs.writeFileSync(path.join(OUT_DIR, "key-columns.json"), keyColsStr);

console.log(
  `   ${modulesData.size} module files written: ${(totalModBytes / 1048576).toFixed(1)} MB total (largest: ${maxModName}.json ${(maxModBytes / 1048576).toFixed(2)} MB)`
);
console.log(
  `   key-columns.json: ${(keyColsStr.length / 1048576).toFixed(2)} MB raw (${(
    zlib.gzipSync(keyColsStr).length / 1048576
  ).toFixed(2)} MB gz)`
);

console.log(`[5/5] Done in ${((Date.now() - t0) / 1000).toFixed(1)}s!`);
db.close();
