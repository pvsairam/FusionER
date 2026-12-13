import type {
  CatalogStats,
  DiagramGraphResponse,
  DiagramPreset,
  PathResponse,
  SearchItem,
  SqlJoinResponse,
  TableDetailResponse,
} from "./types";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export function getStats(): Promise<CatalogStats> {
  return fetchJson("/api/stats");
}

export function getPresets(): Promise<{ presets: DiagramPreset[] }> {
  return fetchJson("/api/presets");
}

export function getModules(pillar?: string): Promise<{ modules: Array<{ app: string; count: number }> }> {
  const qs = pillar && pillar !== "ALL" ? `?pillar=${encodeURIComponent(pillar)}` : "";
  return fetchJson(`/api/modules${qs}`);
}

export function searchCatalog(params: {
  q: string;
  type: string;
  pillar: string;
  app: string;
  mode: "objects" | "columns";
  onlyWithRels: boolean;
  limit?: number;
}): Promise<{ results: SearchItem[]; mode: string }> {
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

export function getTableDetails(
  name: string,
  includePkMatches = true
): Promise<TableDetailResponse> {
  const qs = includePkMatches ? "" : "?includePkMatches=0";
  return fetchJson(`/api/tables/${encodeURIComponent(name)}${qs}`);
}

export function getDiagramGraph(
  tables: string[],
  includePkMatches = true
): Promise<DiagramGraphResponse> {
  return fetchJson("/api/diagram/graph", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tables, includePkMatches }),
  });
}

export function generateSqlJoin(params: {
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
  return fetchJson("/api/sql/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export function findJoinPath(
  from: string,
  to: string,
  includePkMatches = true
): Promise<PathResponse> {
  const sp = new URLSearchParams({
    from,
    to,
    includePkMatches: includePkMatches ? "1" : "0",
  });
  return fetchJson(`/api/path?${sp.toString()}`);
}
