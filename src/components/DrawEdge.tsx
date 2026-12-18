import React from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Position,
  type EdgeProps,
} from "@xyflow/react";
import type { RelationshipInfo } from "../types";

export interface DrawEdgeData extends Record<string, unknown> {
  relationship: RelationshipInfo;
  bundledRelationships: RelationshipInfo[];
  showCardinality: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  onHoverEdge?: (edgeId: string | null) => void;
}

/**
 * drawDB-inspired orthogonal relationship connector with:
 * - Dynamic Left/Right attachment (never loops awkwardly behind cards)
 * - Parallel FK bundling (clean single line + count badge when >1 FK connects the same pair)
 * - Crisp circular cardinality badges ("1" / "n", or "v" / "t" for View lineage)
 */
export const DrawEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}) => {
  const edgeData = data as unknown as DrawEdgeData | undefined;
  const rel = edgeData?.relationship;
  const bundled = edgeData?.bundledRelationships || (rel ? [rel] : []);
  const bundleCount = bundled.length;
  const showCardinality = edgeData?.showCardinality !== false;
  const isHighlighted = Boolean(selected || edgeData?.isHighlighted);
  const isDimmed = Boolean(edgeData?.isDimmed);

  const isView = rel?.relType === "VIEW_SOURCE";
  const isBipJoin = rel?.relType === "BIP_JOIN";
  const isViewJoin = rel?.relType === "VIEW_JOIN";
  const isPkMatch = rel?.relType === "PK_MATCH";
  const isCustom = rel?.relType === "CUSTOM";
  const isExact = rel?.confidence === "EXACT";

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 14,
    offset: 26,
  });

  // Place cardinality circles neatly outside whichever side the handle sits on
  const srcOffset = sourcePosition === Position.Right ? 20 : -20;
  const tgtOffset = targetPosition === Position.Right ? 20 : -20;
  const srcBadgeX = sourceX + srcOffset;
  const srcBadgeY = sourceY;
  const tgtBadgeX = targetX + tgtOffset;
  const tgtBadgeY = targetY;

  const strokeColor = isHighlighted
    ? "#3b82f6"
    : isCustom
    ? "#10b981"
    : isView
    ? "#a78bfa"
    : isBipJoin
    ? "#0ea5e9"
    : isViewJoin
    ? "#14b8a6"
    : isPkMatch
    ? "#d97706"
    : !isExact
    ? "#f59e0b"
    : "var(--edge-stroke)";

  const srcSymbol = isView ? "v" : rel?.cardinality === "1:1" ? "1" : "n";
  const tgtSymbol = isView ? "t" : "1";

  const tooltipText = bundled
    .map((r) =>
      r.relType === "VIEW_SOURCE"
        ? `${r.sourceTable} reads ${r.targetTable}`
        : r.joinCondition || `${r.sourceTable}.${r.sourceColumns.join(",")} → ${r.targetTable}`
    )
    .join("\n");

  return (
    <>
      <g
        onMouseEnter={() => edgeData?.onHoverEdge?.(id)}
        onMouseLeave={() => edgeData?.onHoverEdge?.(null)}
      >
        {/* Invisible wide hit-target path for effortless hover & clicking */}
        <path d={edgePath} fill="none" stroke="transparent" strokeWidth={16} />

        <BaseEdge
          id={id}
          path={edgePath}
          className={isHighlighted ? "ddb-edge-animated" : undefined}
          style={{
            stroke: strokeColor,
            strokeWidth: isHighlighted ? 2.5 : 1.6,
            strokeDasharray: isHighlighted
              ? "6 4"
              : isCustom
              ? "7 3"
              : isView
              ? "5 4"
              : isPkMatch
              ? "4 4"
              : isViewJoin
              ? "8 3"
              : !isExact
              ? "6 4"
              : undefined,
            opacity: isDimmed ? 0.14 : isHighlighted ? 1 : 0.84,
            transition: "stroke 0.15s ease, opacity 0.15s ease, stroke-width 0.15s ease",
          }}
        />
      </g>

      <EdgeLabelRenderer>
        {showCardinality && (
          <>
            <div
              className={`ddb-card-badge ${isHighlighted ? "is-active" : ""} ${
                isView ? "is-view" : ""
              }`}
              style={{
                transform: `translate(-50%, -50%) translate(${srcBadgeX}px, ${srcBadgeY}px)`,
                opacity: isDimmed ? 0.12 : 1,
              }}
              title={tooltipText}
            >
              {srcSymbol}
            </div>
            <div
              className={`ddb-card-badge ${isHighlighted ? "is-active" : ""} ${
                isView ? "is-view" : ""
              }`}
              style={{
                transform: `translate(-50%, -50%) translate(${tgtBadgeX}px, ${tgtBadgeY}px)`,
                opacity: isDimmed ? 0.12 : 1,
              }}
              title={tooltipText}
            >
              {tgtSymbol}
            </div>
          </>
        )}

        {/* Parallel FK count badge */}
        {bundleCount > 1 && !isHighlighted && (
          <div
            className="ddb-bundle-pill"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              opacity: isDimmed ? 0.12 : 0.92,
            }}
            title={tooltipText}
          >
            {bundleCount} FKs
          </div>
        )}

        {/* Highlighted exact SQL join condition pill */}
        {isHighlighted && rel && (
          <div
            className="ddb-edge-pill"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            {isCustom
              ? "[Custom] "
              : isPkMatch
              ? "[PK Match] "
              : isViewJoin
              ? "[View SQL] "
              : ""}
            {bundleCount > 1
              ? `${bundleCount} joins · ${rel.sourceColumns.join(", ")} = ${
                  rel.targetColumns.join(", ") || "PK"
                }`
              : rel.relType === "VIEW_SOURCE"
              ? `${rel.sourceTable} reads ${rel.targetTable}`
              : rel.joinCondition || `${rel.sourceColumns.join(", ")} -> ${rel.targetTable}`}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
};
