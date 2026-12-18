import dagre from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { RelationshipInfo, TableNodeData } from "../types";

export const NODE_WIDTH = 312;

export const PILLAR_COLORS: Record<string, string> = {
  Financials: "#10b981",
  Procurement: "#06b6d4",
  HCM: "#a855f7",
  SCM: "#f59e0b",
  Projects: "#f43f5e",
  "Sales & Service": "#6366f1",
  "Common Features": "#3b82f6",
  "Other / Extensions": "#64748b",
};

export function formatOracleType(dataType: string, width: number): string {
  if (!width || width <= 0) return dataType;
  if (
    dataType === "DATE" ||
    dataType === "CLOB" ||
    dataType === "BLOB" ||
    dataType === "TIMESTAMP"
  ) {
    return dataType;
  }
  return `${dataType}(${width})`;
}

export function getVisibleColumns(
  table: TableNodeData,
  activeEdgeColumns: Set<string>,
  showAll: boolean,
  filterText = ""
) {
  const q = filterText.trim().toUpperCase();
  if (showAll || q) {
    return q
      ? table.columns.filter(
          (c) =>
            c.column_name.includes(q) ||
            c.description.toUpperCase().includes(q)
        )
      : table.columns;
  }

  const primary = table.columns.filter(
    (c) => c.is_pk || activeEdgeColumns.has(c.column_name)
  );
  const picked = new Set(primary.map((c) => c.column_name));
  const extraFks = table.columns
    .filter((c) => c.is_fk && !picked.has(c.column_name))
    .slice(0, 5);
  for (const c of extraFks) picked.add(c.column_name);

  const result = [...primary, ...extraFks];
  if (result.length < 4) {
    for (const c of table.columns) {
      if (!picked.has(c.column_name)) {
        result.push(c);
        picked.add(c.column_name);
        if (result.length >= 7) break;
      }
    }
  }
  return result.sort((a, b) => {
    if (a.is_pk !== b.is_pk) return a.is_pk ? -1 : 1;
    const aAct = activeEdgeColumns.has(a.column_name);
    const bAct = activeEdgeColumns.has(b.column_name);
    if (aAct !== bAct) return aAct ? -1 : 1;
    if (a.is_fk !== b.is_fk) return a.is_fk ? -1 : 1;
    return a.ordinal - b.ordinal;
  });
}

export interface BundledEdgeGroup {
  key: string;
  primary: RelationshipInfo;
  all: RelationshipInfo[];
}

export function bundleRelationships(
  edges: RelationshipInfo[],
  bundleParallel: boolean
): BundledEdgeGroup[] {
  if (!bundleParallel) {
    return edges.map((r) => ({
      key: `rel-${r.id}`,
      primary: r,
      all: [r],
    }));
  }

  const groups = new Map<string, RelationshipInfo[]>();
  for (const r of edges) {
    if (r.sourceTable === r.targetTable) continue;
    const pairKey = [r.sourceTable, r.targetTable].sort().join("::");
    const kind = r.relType === "VIEW_SOURCE" ? "VIEW" : "JOIN";
    const key = `${kind}::${pairKey}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const relOrder: Record<string, number> = {
    CUSTOM: 0,
    FK: 1,
    BIP_JOIN: 2,
    VIEW_JOIN: 3,
    PK_MATCH: 4,
    VIEW_SOURCE: 5,
  };
  const out: BundledEdgeGroup[] = [];
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => {
      const ra = relOrder[a.relType] || 9;
      const rb = relOrder[b.relType] || 9;
      if (ra !== rb) return ra - rb;
      if (a.confidence !== b.confidence) return a.confidence === "EXACT" ? -1 : 1;
      const aSameName =
        a.sourceColumns.length === 1 &&
        a.targetColumns.length === 1 &&
        a.sourceColumns[0] === a.targetColumns[0];
      const bSameName =
        b.sourceColumns.length === 1 &&
        b.targetColumns.length === 1 &&
        b.sourceColumns[0] === b.targetColumns[0];
      if (aSameName !== bSameName) return aSameName ? -1 : 1;
      return a.sourceColumns.length - b.sourceColumns.length;
    });
    out.push({
      key,
      primary: sorted[0],
      all: sorted,
    });
  }
  return out;
}

export function estimateNodeHeight(visibleColCount: number): number {
  return Math.min(430, 74 + Math.min(visibleColCount, 14) * 30);
}

export function layoutDiagram(
  nodes: Node[],
  edges: Edge[],
  direction: "LR" | "TB" = "LR"
): Node[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: direction,
    nodesep: direction === "LR" ? 78 : 96,
    ranksep: direction === "LR" ? 165 : 115,
    edgesep: 42,
    marginx: 60,
    marginy: 60,
  });

  for (const node of nodes) {
    const visibleCount = Number(
      (node.data as { visibleColCount?: number }).visibleColCount ?? 7
    );
    const height = estimateNodeHeight(visibleCount);
    g.setNode(node.id, { width: NODE_WIDTH, height });
  }

  for (const edge of edges) {
    if (edge.source !== edge.target) {
      g.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(g);

  return nodes.map((node) => {
    const pos = g.node(node.id);
    if (!pos) return node;
    const visibleCount = Number(
      (node.data as { visibleColCount?: number }).visibleColCount ?? 7
    );
    const height = estimateNodeHeight(visibleCount);
    return {
      ...node,
      position: {
        x: Math.round(pos.x - NODE_WIDTH / 2),
        y: Math.round(pos.y - height / 2),
      },
    };
  });
}

export function assignSmartHandles(
  tableNodes: Node[],
  edges: Edge[],
  visibleColLookup: Map<string, Set<string>>
): Edge[] {
  const posMap = new Map<string, { x: number; y: number }>();
  for (const n of tableNodes) {
    posMap.set(n.id, n.position);
  }

  return edges.map((edge) => {
    const sp = posMap.get(edge.source);
    const tp = posMap.get(edge.target);
    const rel = (edge.data as { relationship?: RelationshipInfo } | undefined)?.relationship;
    const srcCol = rel?.sourceColumns?.[0];
    const tgtCol = rel?.targetColumns?.[0];
    const srcVisible = Boolean(srcCol && visibleColLookup.get(edge.source)?.has(srcCol));
    const tgtVisible = Boolean(tgtCol && visibleColLookup.get(edge.target)?.has(tgtCol));

    const sourceIsLeftOfTarget = !sp || !tp ? true : sp.x <= tp.x;
    const srcSide = sourceIsLeftOfTarget ? "R" : "L";
    const tgtSide = sourceIsLeftOfTarget ? "L" : "R";

    return {
      ...edge,
      sourceHandle: srcVisible ? `${srcSide}-src:${srcCol}` : `__table_${srcSide}_src`,
      targetHandle: tgtVisible ? `${tgtSide}-tgt:${tgtCol}` : `__table_${tgtSide}_tgt`,
    };
  });
}
