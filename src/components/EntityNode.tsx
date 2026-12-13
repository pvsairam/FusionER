import React, { useEffect, useMemo, useState } from "react";
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  GitBranch,
  KeyRound,
  Link2,
  MoreHorizontal,
  Pencil,
  Search,
  X,
} from "lucide-react";
import type { ColumnInfo, TableNodeData } from "../types";
import { formatOracleType, getVisibleColumns } from "../utils/layout";

export interface EntityNodeFlowData extends Record<string, unknown> {
  table: TableNodeData;
  accentColor: string;
  activeEdgeColumns: string[];
  globalShowAll: boolean;
  showDataTypes: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  visibleColCount: number;
  onInspect: (name: string) => void;
  onExpandNeighbors: (name: string) => void;
  onRemove: (name: string) => void;
  onHoverTable: (name: string | null) => void;
  onTableContextMenu: (e: React.MouseEvent, name: string) => void;
  expanding?: boolean;
}

export const EntityNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeInternals = useUpdateNodeInternals();
  const {
    table,
    accentColor,
    activeEdgeColumns,
    globalShowAll,
    showDataTypes,
    isSelected,
    isDimmed,
    onInspect,
    onExpandNeighbors,
    onRemove,
    onHoverTable,
    onTableContextMenu,
    expanding,
  } = data as unknown as EntityNodeFlowData;

  const [localExpanded, setLocalExpanded] = useState(false);
  const [colFilter, setColFilter] = useState("");
  const [hoveredCol, setHoveredCol] = useState<{ col: ColumnInfo; top: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const showAll = globalShowAll || localExpanded;
  const activeSet = useMemo(() => new Set(activeEdgeColumns), [activeEdgeColumns]);
  const visibleCols = useMemo(
    () => getVisibleColumns(table, activeSet, showAll, colFilter),
    [table, activeSet, showAll, colFilter]
  );

  // Notify React Flow whenever rendered column handles change so edges attach accurately
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, visibleCols.length, showAll, activeEdgeColumns.length, updateNodeInternals]);

  const hiddenCount = Math.max(0, table.columnCount - visibleCols.length);

  return (
    <div
      className={`ddb-table ${isSelected ? "ddb-table--selected" : ""} ${
        isDimmed ? "ddb-table--dimmed" : ""
      }`}
      style={{ "--table-accent": accentColor } as React.CSSProperties}
      onClick={() => onInspect(table.name)}
      onContextMenu={(e) => onTableContextMenu(e, table.name)}
      onMouseEnter={() => onHoverTable(table.name)}
      onMouseLeave={() => {
        onHoverTable(null);
        setHoveredCol(null);
        setMenuOpen(false);
      }}
    >
      {/* Dual-sided table-level fallback handles for smart Left/Right routing */}
      <Handle type="target" position={Position.Left} id="__table_L_tgt" className="ddb-handle-hidden" style={{ top: 24 }} />
      <Handle type="source" position={Position.Left} id="__table_L_src" className="ddb-handle-hidden" style={{ top: 24 }} />
      <Handle type="target" position={Position.Right} id="__table_R_tgt" className="ddb-handle-hidden" style={{ top: 24 }} />
      <Handle type="source" position={Position.Right} id="__table_R_src" className="ddb-handle-hidden" style={{ top: 24 }} />

      {/* Thick drawDB top accent bar */}
      <div className="ddb-table__bar" />

      {/* Table Header */}
      <div className="ddb-table__header">
        <div className="ddb-table__title-group">
          {table.objectType === "V" && (
            <span className="ddb-view-chip" title="Oracle Fusion View">
              <Eye size={12} />
            </span>
          )}
          <span
            className="ddb-table__name"
            title={`${table.name} (${table.appShortName} · ${table.pillar})`}
          >
            {table.name}
          </span>
        </div>

        <div className="ddb-table__actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="ddb-node-btn ddb-node-btn--blue"
            title="Inspect in left sidebar"
            onClick={() => onInspect(table.name)}
          >
            <Pencil size={11} />
          </button>
          <button
            className="ddb-node-btn"
            title={`Expand related tables (${table.totalNeighbors} verified)`}
            onClick={() => onExpandNeighbors(table.name)}
            disabled={expanding}
          >
            <GitBranch size={11} />
          </button>
          <div className="ddb-node-menu-wrap">
            <button
              className="ddb-node-btn"
              title="More table options"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <MoreHorizontal size={12} />
            </button>
            {menuOpen && (
              <div className="ddb-node-popover-menu">
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setLocalExpanded((v) => !v);
                  }}
                >
                  {localExpanded
                    ? "Show keys & active joins"
                    : `Show all ${table.columnCount} columns`}
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onExpandNeighbors(table.name);
                  }}
                >
                  Add related tables ({table.totalNeighbors})
                </button>
                {table.oedmUrl && (
                  <a href={table.oedmUrl} target="_blank" rel="noopener noreferrer">
                    Oracle 26D OEDM Docs ↗
                  </a>
                )}
                <button
                  className="is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    onRemove(table.name);
                  }}
                >
                  <X size={11} /> Remove from canvas
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline column search when expanded */}
      {showAll && table.columnCount > 12 && (
        <div className="ddb-table__search" onClick={(e) => e.stopPropagation()}>
          <Search size={11} />
          <input
            type="text"
            placeholder={`Filter ${table.columnCount} columns...`}
            value={colFilter}
            onChange={(e) => setColFilter(e.target.value)}
            className="nodrag"
          />
        </div>
      )}

      {/* Field Rows */}
      <div
        className={`ddb-table__fields ${
          showAll ? "ddb-table__fields--scroll nodrag nowheel" : ""
        }`}
      >
        {visibleCols.map((col) => {
          const isActive = activeSet.has(col.column_name);
          const isHovered = hoveredCol?.col.column_name === col.column_name;
          return (
            <div
              key={col.column_name}
              className={`ddb-field ${isActive ? "ddb-field--connected" : ""} ${
                isHovered ? "ddb-field--hover" : ""
              }`}
              onMouseEnter={(e) => {
                const rowEl = e.currentTarget;
                setHoveredCol({ col, top: Math.max(8, rowEl.offsetTop - 8) });
              }}
              onMouseLeave={() =>
                setHoveredCol((cur) =>
                  cur?.col.column_name === col.column_name ? null : cur
                )
              }
            >
              {/* Dual-sided column handles (Left & Right both support source & target) */}
              <Handle
                type="target"
                position={Position.Left}
                id={`L-tgt:${col.column_name}`}
                className={`ddb-col-handle ${isActive ? "is-connected" : ""}`}
              />
              <Handle
                type="source"
                position={Position.Left}
                id={`L-src:${col.column_name}`}
                className="ddb-handle-hidden"
              />

              <div className="ddb-field__left">
                <span className={`ddb-field__dot ${isActive ? "is-active" : ""}`} />
                <span className="ddb-field__name">{col.column_name}</span>
              </div>

              <div className="ddb-field__right">
                {col.is_pk && (
                  <span className="ddb-field__icon ddb-field__icon--pk" title="Primary Key">
                    <KeyRound size={11} />
                  </span>
                )}
                {col.is_fk && !col.is_pk && (
                  <span className="ddb-field__icon ddb-field__icon--fk" title="Foreign Key">
                    <Link2 size={10} />
                  </span>
                )}
                {col.nullable && !col.is_pk && (
                  <span className="ddb-field__nullable" title="Nullable">
                    ?
                  </span>
                )}
                {showDataTypes && (
                  <span className="ddb-field__type">
                    {formatOracleType(col.data_type, col.width)}
                  </span>
                )}
              </div>

              <Handle
                type="source"
                position={Position.Right}
                id={`R-src:${col.column_name}`}
                className={`ddb-col-handle ${isActive ? "is-connected" : ""}`}
              />
              <Handle
                type="target"
                position={Position.Right}
                id={`R-tgt:${col.column_name}`}
                className="ddb-handle-hidden"
              />
            </div>
          );
        })}
        {visibleCols.length === 0 && (
          <div className="ddb-field__empty">No matching columns</div>
        )}
      </div>

      {/* Row-Aligned drawDB Field Detail Popover */}
      {hoveredCol && (
        <div
          className="ddb-field-popover"
          style={{ top: hoveredCol.top }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="ddb-field-popover__head">
            <span className="ddb-field-popover__name">{hoveredCol.col.column_name}</span>
            <span className="ddb-field-popover__type">
              {formatOracleType(hoveredCol.col.data_type, hoveredCol.col.width)}
            </span>
          </div>
          <div className="ddb-field-popover__tags">
            {hoveredCol.col.is_pk && <span className="ddb-tag ddb-tag--primary">Primary</span>}
            {hoveredCol.col.is_uk && <span className="ddb-tag ddb-tag--unique">Unique</span>}
            {!hoveredCol.col.nullable && (
              <span className="ddb-tag ddb-tag--notnull">Not null</span>
            )}
            {hoveredCol.col.is_fk && <span className="ddb-tag ddb-tag--fk">Foreign Key</span>}
            {hoveredCol.col.nullable &&
              !hoveredCol.col.is_pk &&
              !hoveredCol.col.is_fk &&
              !hoveredCol.col.is_uk && (
                <span className="ddb-tag ddb-tag--muted">Nullable</span>
              )}
          </div>
          <div className="ddb-field-popover__meta">
            <div>
              <strong>Module:</strong> {table.appShortName} · {table.pillar}
            </div>
            <div>
              <strong>Comment:</strong>{" "}
              {hoveredCol.col.description ||
                "No description documented in Oracle metadata."}
            </div>
          </div>
        </div>
      )}

      {/* Subtle footer toggle for wide Fusion tables */}
      {(table.columnCount > visibleCols.length || localExpanded) && (
        <button
          className="ddb-table__footer nodrag"
          onClick={(e) => {
            e.stopPropagation();
            setLocalExpanded((v) => !v);
            if (localExpanded) setColFilter("");
          }}
        >
          {localExpanded ? (
            <>
              <ChevronUp size={11} /> Compact keys
            </>
          ) : (
            <>
              <ChevronDown size={11} /> +{hiddenCount} columns
            </>
          )}
        </button>
      )}
    </div>
  );
};
