import type {
  CatalogStats,
  DiagramGraphResponse,
  DiagramPreset,
  PathResponse,
  SearchItem,
  SqlJoinResponse,
  TableDetailResponse,
} from "./types";
import {
  staticFindJoinPath,
  staticGenerateSqlJoin,
  staticGetDiagramGraph,
  staticGetModules,
  staticGetPresets,
  staticGetStats,
  staticGetTableDetails,
  staticSearchCatalog,
} from "./staticEngine";

// Auto-detect whether local Node/SQLite API is available (localhost) or run pure static CDN engine (Vercel)
let modePromise: Promise<"server" | "static"> | null = null;

function detectMode(): Promise<"server" | "static"> {
  if (modePromise) return modePromise;
  const host = typeof window !== "undefined" ? window.location.hostname : "";
  const isLocal = host === "localhost" || host === "127.0.0.1";
  if (!isLocal) {
    modePromise = Promise.resolve("static");
    return modePromise;
  }
  modePromise = fetch("/api/stats", { signal: AbortSignal.timeout(1200) })
    .then((r) => {
      const ct = r.headers.get("content-type") || "";
      return r.ok && ct.includes("application/json") ? "server" : "static";
    })
    .catch(() => "static");
  return modePromise;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function getStats(): Promise<CatalogStats> {
  if ((await detectMode()) === "static") return staticGetStats();
  return fetchJson("/api/stats");
}

export async function getPresets(): Promise<{ presets: DiagramPreset[] }> {
  if ((await detectMode()) === "static") return staticGetPresets();
  return fetchJson("/api/presets");
}

export async function getModules(
  pillar?: string
): Promise<{ modules: Array<{ app: string; count: number }> }> {
  if ((await detectMode()) === "static") return staticGetModules(pillar);
  const qs = pillar && pillar !== "ALL" ? `?pillar=${encodeURIComponent(pillar)}` : "";
  return fetchJson(`/api/modules${qs}`);
}

export async function searchCatalog(params: {
  q: string;
  type: string;
  pillar: string;
  app: string;
  mode: "objects" | "columns";
  onlyWithRels: boolean;
  limit?: number;
}): Promise<{ results: SearchItem[]; mode: string }> {
  if ((await detectMode()) === "static") {
    return staticSearchCatalog(params);
  }
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.type && params.type !== "ALL") sp.set("type", params.type);
  if (params.pillar && params.pillar !== "ALL") sp.set("pillar", params.pillar);
  if (params.app && params.app !== "ALL") sp.set("app", params.app);
  if (params.mode) sp.set("mode", params.mode);
  if (params.onlyWithRels) sp.set("onlyWithRels", "1");
  sp.set("limit", String(params.limit ?? 50));
  return fetchJson(`/api/search?${sp.toString()}`);
}

export async function getTableDetails(
  name: string,
  includePkMatches = true
): Promise<TableDetailResponse> {
  if ((await detectMode()) === "static") return staticGetTableDetails(name, includePkMatches);
  const qs = includePkMatches ? "" : "?includePkMatches=0";
  return fetchJson(`/api/tables/${encodeURIComponent(name)}${qs}`);
}

export async function getDiagramGraph(
  tables: string[],
  includePkMatches = true
): Promise<DiagramGraphResponse> {
  if ((await detectMode()) === "static") return staticGetDiagramGraph(tables, includePkMatches);
  return fetchJson("/api/diagram/graph", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tables, includePkMatches }),
  });
}

export async function generateSqlJoin(params: {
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
  if ((await detectMode()) === "static") return staticGenerateSqlJoin(params);
  return fetchJson("/api/sql/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function findJoinPath(
  from: string,
  to: string,
  includePkMatches = true
): Promise<PathResponse> {
  if ((await detectMode()) === "static") return staticFindJoinPath(from, to, includePkMatches);
  const sp = new URLSearchParams({
    from,
    to,
    includePkMatches: includePkMatches ? "1" : "0",
  });
  return fetchJson(`/api/path?${sp.toString()}`);
}
