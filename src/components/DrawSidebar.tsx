import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  GitBranch,
  KeyRound,
  Link2,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
} from "lucide-react";
import type {
  CatalogStats,
  RelationshipInfo,
  SearchItem,
  SqlJoinResponse,
  TableDetailResponse,
  TableNodeData,
} from "../types";
import { PILLAR_COLORS, formatOracleType } from "../utils/layout";

export const TABLE_PALETTE = [
  "#6e85f7",
  "#2dd4bf",
  "#84cc16",
  "#f85149",
  "#fb923c",
  "#38bdf8",
  "#a78bfa",
  "#ec4899",
  "#eab308",
];

export type SidebarTab = "tables" | "relationships" | "catalog" | "sql";

interface DrawSidebarProps {
  width: number;
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  nodes: TableNodeData[];
  edges: RelationshipInfo[];
  tableColors: Record<string, string>;
  selectedTable: string | null;
  selectedEdgeId: number | null;
  tableDetail: TableDetailResponse | null;
  detailLoading: boolean;
  onSelectTable: (name: string) => void;
  onSelectEdge: (rel: RelationshipInfo | null) => void;
  onAddTable: (name: string) => void;
  onAddMultiple: (names: string[]) => void;
  onRemoveTable: (name: string) => void;
  onExpandNeighbors: (name: string) => void;
  onAddCustomJoin: (
    sourceTable: string,
    sourceColumn: string,
    targetTable: string,
    targetColumn: string
  ) => void;
  onDeleteCustomJoin: (id: number) => void;
  expandingTable: string | null;
  // Catalog search state
  stats: CatalogStats | null;
  modules: Array<{ app: string; count: number }>;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (q: string) => void;
  searchMode: "objects" | "columns";
  onSearchModeChange: (m: "objects" | "columns") => void;
  typeFilter: "ALL" | "T" | "V";
  onTypeFilterChange: (t: "ALL" | "T" | "V") => void;
  pillarFilter: string;
  onPillarFilterChange: (p: string) => void;
  appFilter: string;
  onAppFilterChange: (a: string) => void;
  onlyWithRels: boolean;
  onOnlyWithRelsChange: (v: boolean) => void;
  searchResults: SearchItem[];
  searching: boolean;
  canvasSet: Set<string>;
  // Full SQL tab state
  sqlData: SqlJoinResponse | null;
  sqlLoading: boolean;
  sqlSyntax: "ansi" | "oracle";
  onSqlSyntaxChange: (s: "ansi" | "oracle") => void;
  joinType: "INNER JOIN" | "LEFT OUTER JOIN";
  onJoinTypeChange: (jt: "INNER JOIN" | "LEFT OUTER JOIN") => void;
  joinOverrides: Record<string, "INNER JOIN" | "LEFT OUTER JOIN">;
  onSetJoinOverride: (table: string, jt: "INNER JOIN" | "LEFT OUTER JOIN") => void;
  selectedColumns: Record<string, string[]>;
  onSelectedColumnsChange: (next: Record<string, string[]>) => void;
  includeEffectiveDate: boolean;
  onIncludeEffectiveDateChange: (v: boolean) => void;
}

export const DrawSidebar: React.FC<DrawSidebarProps> = ({
  width,
  activeTab,
  onTabChange,
  nodes,
  edges,
  tableColors,
  selectedTable,
  selectedEdgeId,
  tableDetail,
  detailLoading,
  onSelectTable,
  onSelectEdge,
  onAddTable,
  onAddMultiple,
  onRemoveTable,
  onExpandNeighbors,
  onAddCustomJoin,
  onDeleteCustomJoin,
  expandingTable,
  stats,
  modules,
  searchInputRef,
  query,
  onQueryChange,
  searchMode,
  onSearchModeChange,
  typeFilter,
  onTypeFilterChange,
  pillarFilter,
  onPillarFilterChange,
  appFilter,
  onAppFilterChange,
  onlyWithRels,
  onOnlyWithRelsChange,
  searchResults,
  searching,
  canvasSet,
  sqlData,
  sqlLoading,
  sqlSyntax,
  onSqlSyntaxChange,
  joinType,
  onJoinTypeChange,
  joinOverrides,
  onSetJoinOverride,
  selectedColumns,
  onSelectedColumnsChange,
  includeEffectiveDate,
  onIncludeEffectiveDateChange,
}) => {
  const [tableFilter, setTableFilter] = useState("");
  const [expandedColDesc, setExpandedColDesc] = useState<string | null>(null);
  const [showAllForTable, setShowAllForTable] = useState<Record<string, boolean>>({});
  const [colFilterByTable, setColFilterByTable] = useState<Record<string, string>>({});
  const [commentOpen, setCommentOpen] = useState<Record<string, boolean>>({});
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Manual custom join form inside Relations tab
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [cjSrcTable, setCjSrcTable] = useState("");
  const [cjSrcCol, setCjSrcCol] = useState("");
  const [cjTgtTable, setCjTgtTable] = useState("");
  const [cjTgtCol, setCjTgtCol] = useState("");

  // SQL tab sub-views (Output / Join Types / Select Fields)
  const [sqlSubTab, setSqlSubTab] = useState<"sql" | "joins" | "fields">("sql");
  const [openFieldTables, setOpenFieldTables] = useState<Record<string, boolean>>({});
  const [fieldSearch, setFieldSearch] = useState("");

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  const filteredCanvasNodes = useMemo(() => {
    const q = tableFilter.trim().toUpperCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) => n.name.includes(q) || n.appShortName.includes(q) || n.pillar.toUpperCase().includes(q)
    );
  }, [nodes, tableFilter]);

  const issues = useMemo(() => {
    const list: string[] = [];
    if (sqlData?.warnings?.length) {
      list.push(...sqlData.warnings);
    }
    for (const n of nodes) {
      if (!n.oedmUrl) {
        list.push(`${n.name} is not published in Oracle's public 26D OEDM documentation.`);
      }
    }
    return list;
  }, [sqlData, nodes]);

  const nodesByName = useMemo(() => new Map(nodes.map((n) => [n.name, n])), [nodes]);

  const totalPickedCols = useMemo(
    () => Object.values(selectedColumns).reduce((sum, list) => sum + list.length, 0),
    [selectedColumns]
  );

  const toggleColumn = (tableName: string, colName: string) => {
    const cur = selectedColumns[tableName] || [];
    const nextList = cur.includes(colName)
      ? cur.filter((c) => c !== colName)
      : [...cur, colName];
    onSelectedColumnsChange({
      ...selectedColumns,
      [tableName]: nextList,
    });
  };

  const pickKeyColumns = (node: TableNodeData) => {
    const keys = node.columns
      .filter((c) => c.is_pk || c.is_fk)
      .slice(0, 8)
      .map((c) => c.column_name);
    onSelectedColumnsChange({
      ...selectedColumns,
      [node.name]: keys.length > 0 ? keys : node.columns.slice(0, 4).map((c) => c.column_name),
    });
  };

  const clearTableColumns = (tableName: string) => {
    const next = { ...selectedColumns };
    delete next[tableName];
    onSelectedColumnsChange(next);
  };

  const downloadSql = () => {
    if (!sqlData?.sql) return;
    const blob = new Blob([sqlData.sql], { type: "text/sql;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fusion-er-join.sql";
    a.click();
    URL.revokeObjectURL(url);
  };

  const openCustomForm = () => {
    if (nodes.length >= 2) {
      const s = cjSrcTable && nodesByName.has(cjSrcTable) ? cjSrcTable : nodes[0].name;
      const t =
        cjTgtTable && nodesByName.has(cjTgtTable) && cjTgtTable !== s
          ? cjTgtTable
          : nodes.find((n) => n.name !== s)?.name || nodes[1].name;
      setCjSrcTable(s);
      setCjTgtTable(t);
      setCjSrcCol(nodesByName.get(s)?.columns[0]?.column_name || "");
      setCjTgtCol(nodesByName.get(t)?.columns[0]?.column_name || "");
    }
    setCustomFormOpen((v) => !v);
  };

  const handleSubmitCustomJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cjSrcTable || !cjSrcCol || !cjTgtTable || !cjTgtCol || cjSrcTable === cjTgtTable) return;
    onAddCustomJoin(cjSrcTable, cjSrcCol, cjTgtTable, cjTgtCol);
    setCustomFormOpen(false);
  };

  const connectedSet = new Set(sqlData?.connectedTables || nodes.map((n) => n.name));
  const fieldNodes = nodes.filter((n) => connectedSet.has(n.name));
  const fq = fieldSearch.trim().toUpperCase();

  return (
    <aside className="ddb-sidebar" style={{ width }}>
      {/* Clean 4-tab sidebar: Tables | Relations | Catalog | SQL */}
      <div className="ddb-tabs">
        <button
          className={`ddb-tab ${activeTab === "tables" ? "is-active" : ""}`}
          onClick={() => onTabChange("tables")}
        >
          Tables
          <span className="ddb-tab__count">{nodes.length}</span>
        </button>
        <button
          className={`ddb-tab ${activeTab === "relationships" ? "is-active" : ""}`}
          onClick={() => onTabChange("relationships")}
        >
          Relations
          <span className="ddb-tab__count">{edges.length}</span>
        </button>
        <button
          className={`ddb-tab ${activeTab === "catalog" ? "is-active" : ""}`}
          onClick={() => {
            onTabChange("catalog");
            setTimeout(() => searchInputRef.current?.focus(), 40);
          }}
        >
          Catalog
        </button>
        <button
          className={`ddb-tab ${activeTab === "sql" ? "is-active" : ""}`}
          onClick={() => onTabChange("sql")}
        >
          SQL
        </button>
      </div>

      <div className="ddb-sidebar__body">
        {/* TAB 1: TABLES */}
        {activeTab === "tables" && (
          <div className="ddb-pane">
            <div className="ddb-pane__top">
              <div className="ddb-input-wrap">
                <Search size={13} />
                <input
                  placeholder="Search canvas tables..."
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                />
              </div>
              <button
                className="ddb-add-btn"
                onClick={() => {
                  onTabChange("catalog");
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                }}
              >
                <Plus size={13} /> Add table
              </button>
            </div>

            <div className="ddb-accordion-list">
              {filteredCanvasNodes.map((node) => {
                const isOpen = selectedTable === node.name;
                const color = tableColors[node.name] || TABLE_PALETTE[0];
                const showAllCols = Boolean(showAllForTable[node.name]);
                const colQ = (colFilterByTable[node.name] || "").trim().toUpperCase();

                const displayCols = (() => {
                  let list = node.columns;
                  if (colQ) {
                    list = list.filter(
                      (c) =>
                        c.column_name.includes(colQ) ||
                        c.data_type.includes(colQ) ||
                        c.description.toUpperCase().includes(colQ)
                    );
                  } else if (!showAllCols) {
                    const keys = list.filter((c) => c.is_pk || c.is_fk);
                    list = keys.length >= 5 ? keys.slice(0, 14) : list.slice(0, 12);
                  }
                  return list;
                })();

                return (
                  <div
                    key={node.name}
                    className={`ddb-acc ${isOpen ? "is-open" : ""}`}
                    style={{ "--acc-color": color } as React.CSSProperties}
                  >
                    <button
                      className="ddb-acc__head"
                      onClick={() => onSelectTable(isOpen ? "" : node.name)}
                    >
                      <span className="ddb-acc__title-wrap">
                        {node.objectType === "V" && (
                          <Eye size={12} className="ddb-acc__view-icon" />
                        )}
                        <span className="ddb-acc__title">{node.name}</span>
                      </span>
                      <span className="ddb-acc__chevron">
                        {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="ddb-acc__body">
                        <div className="ddb-name-row">
                          <span className="ddb-label">Name:</span>
                          <div className="ddb-name-box" title={node.name}>
                            <span>{node.name}</span>
                            <span className="ddb-app-tag">{node.appShortName}</span>
                          </div>
                        </div>

                        {node.columnCount > 12 && (
                          <div className="ddb-input-wrap ddb-input-wrap--sm">
                            <Search size={12} />
                            <input
                              placeholder={`Filter ${node.columnCount} columns...`}
                              value={colFilterByTable[node.name] || ""}
                              onChange={(e) =>
                                setColFilterByTable((p) => ({
                                  ...p,
                                  [node.name]: e.target.value,
                                }))
                              }
                            />
                          </div>
                        )}

                        <div className="ddb-field-rows">
                          {displayCols.map((c) => {
                            const rowKey = `${node.name}::${c.column_name}`;
                            const descOpen = expandedColDesc === rowKey;
                            return (
                              <div key={c.column_name} className="ddb-frow-wrap">
                                <div className="ddb-frow">
                                  <div className="ddb-frow__name" title={c.column_name}>
                                    {c.column_name}
                                  </div>
                                  <div
                                    className="ddb-frow__type"
                                    title={formatOracleType(c.data_type, c.width)}
                                  >
                                    {formatOracleType(c.data_type, c.width)}
                                  </div>
                                  <span
                                    className={`ddb-flag-btn ${!c.nullable ? "is-on" : ""}`}
                                    title={c.nullable ? "Nullable" : "NOT NULL"}
                                  >
                                    ?
                                  </span>
                                  <span
                                    className={`ddb-flag-btn ${
                                      c.is_pk ? "is-on" : c.is_fk ? "is-fk" : ""
                                    }`}
                                    title={
                                      c.is_pk
                                        ? "Primary Key"
                                        : c.is_fk
                                        ? "Foreign Key / Join Column"
                                        : "Column"
                                    }
                                  >
                                    {c.is_pk ? (
                                      <KeyRound size={11} />
                                    ) : c.is_fk ? (
                                      <Link2 size={11} />
                                    ) : (
                                      <KeyRound size={11} style={{ opacity: 0.25 }} />
                                    )}
                                  </span>
                                  <button
                                    className={`ddb-flag-btn ddb-flag-btn--more ${
                                      descOpen ? "is-on" : ""
                                    }`}
                                    title="Column comment & details"
                                    onClick={() =>
                                      setExpandedColDesc((cur) => (cur === rowKey ? null : rowKey))
                                    }
                                  >
                                    <MoreHorizontal size={12} />
                                  </button>
                                </div>
                                {descOpen && (
                                  <div className="ddb-frow__detail">
                                    <div className="ddb-frow__detail-tags">
                                      {c.is_pk && (
                                        <span className="ddb-tag ddb-tag--primary">Primary</span>
                                      )}
                                      {c.is_uk && (
                                        <span className="ddb-tag ddb-tag--unique">Unique</span>
                                      )}
                                      {!c.nullable && (
                                        <span className="ddb-tag ddb-tag--notnull">Not null</span>
                                      )}
                                      {c.is_fk && <span className="ddb-tag ddb-tag--fk">FK</span>}
                                    </div>
                                    <p>
                                      {c.description ||
                                        "No column comment documented in Oracle metadata."}
                                    </p>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {node.columnCount > displayCols.length || showAllCols ? (
                          <button
                            className="ddb-showmore-btn"
                            onClick={() =>
                              setShowAllForTable((p) => ({ ...p, [node.name]: !p[node.name] }))
                            }
                          >
                            {showAllCols
                              ? "Show key columns only"
                              : `Show all ${node.columnCount} columns`}
                          </button>
                        ) : null}

                        <div className="ddb-comment-box">
                          <button
                            className="ddb-comment-box__head"
                            onClick={() =>
                              setCommentOpen((p) => ({ ...p, [node.name]: !p[node.name] }))
                            }
                          >
                            <span>Comment & Docs</span>
                            {commentOpen[node.name] ? (
                              <ChevronUp size={13} />
                            ) : (
                              <ChevronDown size={13} />
                            )}
                          </button>
                          {commentOpen[node.name] && (
                            <div className="ddb-comment-box__body">
                              <p>
                                {node.description ||
                                  "No table summary published in Oracle Fusion metadata."}
                              </p>
                              {node.oedmUrl && (
                                <a
                                  href={node.oedmUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ddb-doc-link"
                                >
                                  <ShieldCheck size={12} /> Official Oracle 26D OEDM Docs{" "}
                                  <ExternalLink size={11} />
                                </a>
                              )}
                              {node.securedView && (
                                <div className="ddb-secured-hint">
                                  <strong>HCM Secured View (MIT ofjdbc):</strong>{" "}
                                  <button
                                    className="ddb-inline-link"
                                    onClick={() => onAddTable(node.securedView!)}
                                  >
                                    {node.securedView}
                                  </button>
                                </div>
                              )}
                              {tableDetail?.object.name === node.name &&
                                tableDetail.object.view_sql && (
                                  <div className="ddb-mini-sql">
                                    <div className="ddb-mini-sql__head">
                                      <span>Official View SQL</span>
                                      <button
                                        onClick={() =>
                                          copyText(
                                            `vsql-${node.name}`,
                                            tableDetail.object.view_sql!
                                          )
                                        }
                                      >
                                        {copiedId === `vsql-${node.name}` ? "Copied" : "Copy"}
                                      </button>
                                    </div>
                                    <pre>{tableDetail.object.view_sql}</pre>
                                  </div>
                                )}
                            </div>
                          )}
                        </div>

                        <div className="ddb-acc__footer ddb-acc__footer--end">
                          <button
                            className="ddb-soft-btn"
                            onClick={() => onExpandNeighbors(node.name)}
                            disabled={expandingTable === node.name}
                            title="Add related parent/child tables to canvas"
                          >
                            {expandingTable === node.name ? (
                              <Loader2 size={12} className="spin" />
                            ) : (
                              <GitBranch size={12} />
                            )}
                            Expand ({node.totalNeighbors})
                          </button>
                          <button
                            className="ddb-trash-btn"
                            title="Remove table from diagram"
                            onClick={() => onRemoveTable(node.name)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredCanvasNodes.length === 0 && (
                <div className="ddb-empty">
                  <Table2 size={22} />
                  <p>
                    No tables on canvas yet. Click <strong>+ Add table</strong> to search all
                    27,878 Oracle Fusion objects.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: RELATIONSHIPS (+ Manual Custom Join Builder) */}
        {activeTab === "relationships" && (
          <div className="ddb-pane">
            <div className="ddb-rel-header-row">
              <div className="ddb-section-title">Active Relationships ({edges.length})</div>
              <button
                className="ddb-add-btn"
                onClick={openCustomForm}
                disabled={nodes.length < 2}
                title="Manually link any two tables or views on the canvas"
              >
                <Plus size={12} /> Custom Join
              </button>
            </div>

            {customFormOpen && nodes.length >= 2 && (
              <form className="ddb-custom-join-form" onSubmit={handleSubmitCustomJoin}>
                <div className="ddb-cj-tip">
                  Tip: You can also drag directly from any column dot on one card to a column dot on
                  another card.
                </div>
                <div className="ddb-cj-row">
                  <label>
                    From Object
                    <select
                      value={cjSrcTable}
                      onChange={(e) => {
                        const t = e.target.value;
                        setCjSrcTable(t);
                        setCjSrcCol(nodesByName.get(t)?.columns[0]?.column_name || "");
                      }}
                    >
                      {nodes.map((n) => (
                        <option key={n.name} value={n.name}>
                          {n.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Column
                    <select value={cjSrcCol} onChange={(e) => setCjSrcCol(e.target.value)}>
                      {(nodesByName.get(cjSrcTable)?.columns || []).map((c) => (
                        <option key={c.column_name} value={c.column_name}>
                          {c.column_name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="ddb-cj-row">
                  <label>
                    To Object
                    <select
                      value={cjTgtTable}
                      onChange={(e) => {
                        const t = e.target.value;
                        setCjTgtTable(t);
                        setCjTgtCol(nodesByName.get(t)?.columns[0]?.column_name || "");
                      }}
                    >
                      {nodes
                        .filter((n) => n.name !== cjSrcTable)
                        .map((n) => (
                          <option key={n.name} value={n.name}>
                            {n.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Column
                    <select value={cjTgtCol} onChange={(e) => setCjTgtCol(e.target.value)}>
                      {(nodesByName.get(cjTgtTable)?.columns || []).map((c) => (
                        <option key={c.column_name} value={c.column_name}>
                          {c.column_name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="ddb-cj-actions">
                  <button
                    type="button"
                    className="ddb-soft-btn"
                    onClick={() => setCustomFormOpen(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="ddb-add-btn">
                    <Plus size={12} /> Add Join
                  </button>
                </div>
              </form>
            )}

            {edges.length === 0 ? (
              <div className="ddb-empty">
                <Link2 size={22} />
                <p>
                  No relationships between placed tables yet. Click <strong>+ Custom Join</strong>{" "}
                  above or drag between column dots to link any table or view.
                </p>
              </div>
            ) : (
              <div className="ddb-rel-list">
                {edges.map((rel) => {
                  const isOpen = selectedEdgeId === rel.id;
                  const joinSql = rel.joinCondition
                    ? `INNER JOIN ${rel.targetTable} ON ${rel.joinCondition}`
                    : `-- ${rel.sourceTable} -> ${rel.targetTable}`;
                  return (
                    <div
                      key={rel.id}
                      className={`ddb-rel-card ${isOpen ? "is-open" : ""}`}
                    >
                      <button
                        className="ddb-rel-card__head"
                        onClick={() => onSelectEdge(isOpen ? null : rel)}
                      >
                        <div className="ddb-rel-card__title">
                          <span>{rel.sourceTable}</span>
                          <ArrowRight size={11} />
                          <span>{rel.targetTable}</span>
                        </div>
                        {isOpen ? <ChevronUp size={13} /> : <ChevronRight size={13} />}
                      </button>

                      {isOpen && (
                        <div className="ddb-rel-card__body">
                          <div className="ddb-rel-meta">
                            {rel.relType === "CUSTOM" ? (
                              <span className="ddb-custom-pill">Custom Join</span>
                            ) : rel.relType === "PK_MATCH" ? (
                              <span className="ddb-pkmatch-pill">
                                Same-Module PK Match (ofjdbc)
                              </span>
                            ) : rel.relType === "BIP_JOIN" ? (
                              <span className="ddb-verified-pill">
                                <ShieldCheck size={11} /> Oracle 26D BIP SQL Join
                              </span>
                            ) : rel.relType === "VIEW_JOIN" ? (
                              <span className="ddb-verified-pill">
                                <ShieldCheck size={11} /> Oracle View SQL Join
                              </span>
                            ) : (
                              <span className="ddb-verified-pill">
                                <ShieldCheck size={11} /> Oracle 26D OEDM Verified
                              </span>
                            )}
                            <span className="ddb-card-pill">
                              {rel.relType === "VIEW_SOURCE"
                                ? "View Lineage"
                                : rel.cardinality === "1:1"
                                ? "One to one (1 : 1)"
                                : `Many to one (${rel.cardinality})`}
                            </span>
                          </div>

                          {rel.sourceColumns.length > 0 && (
                            <div className="ddb-rel-cols">
                              <div>
                                <span className="ddb-muted-lbl">Source:</span>{" "}
                                <code>
                                  {rel.sourceTable}.{rel.sourceColumns.join(", ")}
                                </code>
                              </div>
                              <div>
                                <span className="ddb-muted-lbl">Target:</span>{" "}
                                <code>
                                  {rel.targetTable}.
                                  {rel.targetColumns.length > 0
                                    ? rel.targetColumns.join(", ")
                                    : "Verify in Docs"}
                                </code>
                              </div>
                            </div>
                          )}

                          <div className="ddb-rel-actions">
                            <button
                              className="ddb-soft-btn"
                              onClick={() => copyText(`edge-${rel.id}`, joinSql)}
                            >
                              {copiedId === `edge-${rel.id}` ? (
                                <Check size={11} />
                              ) : (
                                <Copy size={11} />
                              )}
                              {copiedId === `edge-${rel.id}` ? "Copied ON" : "Copy JOIN"}
                            </button>

                            {rel.relType === "CUSTOM" ? (
                              <button
                                className="ddb-trash-btn"
                                onClick={() => onDeleteCustomJoin(rel.id)}
                                title="Delete custom join"
                              >
                                <Trash2 size={12} />
                              </button>
                            ) : rel.sourceRef.startsWith("http") ? (
                              <a
                                href={rel.sourceRef.split(" ")[0]}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ddb-doc-link"
                              >
                                Oracle Docs <ExternalLink size={11} />
                              </a>
                            ) : null}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {selectedTable && (
              <div className="ddb-neighbors-box">
                <div className="ddb-section-title" style={{ marginTop: 14 }}>
                  Discover Related Tables for {selectedTable}
                </div>
                {detailLoading ? (
                  <div className="ddb-inline-loading">
                    <Loader2 size={14} className="spin" /> Syncing Oracle 26D OEDM...
                  </div>
                ) : tableDetail && tableDetail.object.name === selectedTable ? (
                  (() => {
                    const missing = [
                      ...tableDetail.relationships.outgoing.map((r) => ({
                        name: r.targetTable,
                        dir: "Parent (1)",
                        cols: `${r.sourceColumns.join(",")} -> ${r.targetColumns.join(",") || "PK"}`,
                      })),
                      ...tableDetail.relationships.incoming.map((r) => ({
                        name: r.sourceTable,
                        dir: "Child (n)",
                        cols: `${r.sourceColumns.join(",")} -> ${r.targetColumns.join(",") || "PK"}`,
                      })),
                    ].filter(
                      (x, i, arr) =>
                        x.name !== selectedTable &&
                        !canvasSet.has(x.name) &&
                        arr.findIndex((y) => y.name === x.name) === i
                    );

                    if (missing.length === 0) {
                      return (
                        <p className="ddb-muted-note">
                          {tableDetail.relationships.outgoing.length +
                            tableDetail.relationships.incoming.length ===
                          0
                            ? "No relationships found for this object."
                            : "All related tables are already on your canvas."}
                        </p>
                      );
                    }
                    return (
                      <>
                        <button
                          className="ddb-add-btn ddb-add-btn--full"
                          style={{ marginBottom: 8 }}
                          onClick={() => onAddMultiple(missing.slice(0, 5).map((m) => m.name))}
                        >
                          <Plus size={12} /> Add Top {Math.min(5, missing.length)} Connected Tables
                        </button>
                        <div className="ddb-neighbor-list">
                          {missing.slice(0, 20).map((m) => (
                            <div className="ddb-neighbor-row" key={m.name}>
                              <div className="ddb-neighbor-row__info">
                                <strong>{m.name}</strong>
                                <span>
                                  {m.dir} · <code>{m.cols}</code>
                                </span>
                              </div>
                              <button
                                className="ddb-plus-mini"
                                onClick={() => onAddTable(m.name)}
                                title={`Add ${m.name} to canvas`}
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()
                ) : null}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CATALOG */}
        {activeTab === "catalog" && (
          <div className="ddb-pane">
            <div className="ddb-catalog-controls">
              <div className="ddb-input-wrap">
                <Search size={13} />
                <input
                  ref={searchInputRef}
                  placeholder={
                    searchMode === "objects"
                      ? "Search 27,878 Fusion tables & views..."
                      : "Find tables by column (e.g. INVOICE_ID)..."
                  }
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                />
                {searching && <Loader2 size={13} className="spin" />}
              </div>

              <div className="ddb-seg">
                <button
                  className={searchMode === "objects" ? "is-active" : ""}
                  onClick={() => onSearchModeChange("objects")}
                >
                  Tables & Views
                </button>
                <button
                  className={searchMode === "columns" ? "is-active" : ""}
                  onClick={() => onSearchModeChange("columns")}
                >
                  By Column
                </button>
              </div>

              <div className="ddb-filter-line">
                <div className="ddb-type-group">
                  {(["ALL", "T", "V"] as const).map((t) => (
                    <button
                      key={t}
                      className={typeFilter === t ? "is-active" : ""}
                      onClick={() => onTypeFilterChange(t)}
                    >
                      {t === "ALL" ? "All" : t === "T" ? "Tables" : "Views"}
                    </button>
                  ))}
                </div>
                <label className="ddb-check-lbl">
                  <input
                    type="checkbox"
                    checked={onlyWithRels}
                    onChange={(e) => onOnlyWithRelsChange(e.target.checked)}
                  />
                  Linked
                </label>
              </div>

              <div className="ddb-select-grid">
                <select
                  value={pillarFilter}
                  onChange={(e) => onPillarFilterChange(e.target.value)}
                >
                  <option value="ALL">All Pillars</option>
                  {stats?.pillars.map((p) => (
                    <option key={p.pillar} value={p.pillar}>
                      {p.pillar} ({p.count.toLocaleString()})
                    </option>
                  ))}
                </select>
                <select
                  value={appFilter}
                  onChange={(e) => onAppFilterChange(e.target.value)}
                >
                  <option value="ALL">All Modules</option>
                  {modules.map((m) => (
                    <option key={m.app} value={m.app}>
                      {m.app} ({m.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="ddb-catalog-list">
              {searchResults.map((item) => {
                const onCanvas = canvasSet.has(item.name);
                const dotColor =
                  PILLAR_COLORS[item.pillar] || PILLAR_COLORS["Other / Extensions"];
                return (
                  <div
                    key={item.name}
                    className={`ddb-cat-item ${onCanvas ? "is-added" : ""}`}
                    onClick={() => {
                      if (onCanvas) {
                        onSelectTable(item.name);
                        onTabChange("tables");
                      } else {
                        onAddTable(item.name);
                      }
                    }}
                  >
                    <div className="ddb-cat-item__top">
                      <span className="ddb-dot" style={{ backgroundColor: dotColor }} />
                      <span className="ddb-cat-item__name" title={item.name}>
                        {item.name}
                      </span>
                      <button
                        className={`ddb-plus-mini ${onCanvas ? "is-added" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onCanvas) onRemoveTable(item.name);
                          else onAddTable(item.name);
                        }}
                        title={onCanvas ? "Remove from canvas" : "Add to diagram"}
                      >
                        {onCanvas ? <Check size={12} /> : <Plus size={12} />}
                      </button>
                    </div>
                    <div className="ddb-cat-item__meta">
                      <span className="ddb-app-tag">{item.app_short_name}</span>
                      <span>{item.object_type === "V" ? "VIEW" : "TABLE"}</span>
                      <span>{item.column_count} cols</span>
                      {item.rel_count > 0 && (
                        <span className="ddb-rel-cnt">
                          <GitBranch size={10} /> {item.rel_count}
                        </span>
                      )}
                      {item.matched_column && (
                        <code className="ddb-match-col">{item.matched_column}</code>
                      )}
                    </div>
                    {item.description && (
                      <p className="ddb-cat-item__desc">{item.description}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: FULL ORACLE SQL BUILDER */}
        {activeTab === "sql" && (
          <div className="ddb-pane">
            <div className="ddb-sql-head">
              <div className="ddb-seg">
                <button
                  className={sqlSyntax === "ansi" ? "is-active" : ""}
                  onClick={() => onSqlSyntaxChange("ansi")}
                >
                  New ANSI
                </button>
                <button
                  className={sqlSyntax === "oracle" ? "is-active" : ""}
                  onClick={() => onSqlSyntaxChange("oracle")}
                >
                  Old Oracle (+)
                </button>
              </div>

              <div className="ddb-seg">
                <button
                  className={joinType === "INNER JOIN" ? "is-active" : ""}
                  onClick={() => onJoinTypeChange("INNER JOIN")}
                >
                  All INNER
                </button>
                <button
                  className={joinType === "LEFT OUTER JOIN" ? "is-active" : ""}
                  onClick={() => onJoinTypeChange("LEFT OUTER JOIN")}
                >
                  All LEFT
                </button>
              </div>

              <label className="ddb-check-lbl">
                <input
                  type="checkbox"
                  checked={includeEffectiveDate}
                  onChange={(e) => onIncludeEffectiveDateChange(e.target.checked)}
                />
                Add <code>SYSDATE</code> filter for <code>_F</code> tables
              </label>
            </div>

            {/* Sub-views: Output | Join Types | Fields */}
            <div className="ddb-sql-subtabs">
              <button
                className={sqlSubTab === "sql" ? "is-active" : ""}
                onClick={() => setSqlSubTab("sql")}
              >
                SQL Output
              </button>
              <button
                className={sqlSubTab === "joins" ? "is-active" : ""}
                onClick={() => setSqlSubTab("joins")}
              >
                Joins ({sqlData?.joins?.length || 0})
              </button>
              <button
                className={sqlSubTab === "fields" ? "is-active" : ""}
                onClick={() => setSqlSubTab("fields")}
              >
                Fields{totalPickedCols > 0 ? ` (${totalPickedCols})` : ""}
              </button>
            </div>

            {sqlSubTab === "sql" && (
              <>
                <div className="ddb-sql-actions">
                  <button
                    className="ddb-add-btn"
                    style={{ flex: 1 }}
                    onClick={() => sqlData?.sql && copyText("sidebar-sql", sqlData.sql)}
                    disabled={!sqlData?.sql}
                  >
                    {copiedId === "sidebar-sql" ? <Check size={12} /> : <Copy size={12} />}
                    {copiedId === "sidebar-sql" ? "Copied SQL" : "Copy Oracle SQL"}
                  </button>
                  <button
                    className="ddb-soft-btn"
                    onClick={downloadSql}
                    disabled={!sqlData?.sql}
                  >
                    <Download size={12} /> .sql
                  </button>
                </div>

                {sqlLoading ? (
                  <div className="ddb-inline-loading">
                    <Loader2 size={14} className="spin" /> Generating Oracle SQL...
                  </div>
                ) : (
                  <pre className="ddb-sql-code">{sqlData?.sql || ""}</pre>
                )}
              </>
            )}

            {sqlSubTab === "joins" && (
              <div className="ddb-perjoin-list">
                {!sqlData?.joins || sqlData.joins.length === 0 ? (
                  <div className="no-rels-box">
                    No connected joins yet. Add tables or create a Custom Join in the Relations tab.
                  </div>
                ) : (
                  sqlData.joins.map((j) => {
                    const current = joinOverrides[j.to] || j.joinType;
                    return (
                      <div className="ddb-perjoin-row ddb-perjoin-row--stack" key={`${j.from}-${j.to}`}>
                        <div className="ddb-perjoin-info">
                          <div className="ddb-perjoin-pair">
                            <strong>{j.from}</strong>
                            <ArrowRight size={11} />
                            <strong>{j.to}</strong>
                          </div>
                          <code>{j.condition}</code>
                        </div>
                        <div className="segmented">
                          <button
                            className={current === "INNER JOIN" ? "is-active" : ""}
                            onClick={() => onSetJoinOverride(j.to, "INNER JOIN")}
                          >
                            INNER
                          </button>
                          <button
                            className={current === "LEFT OUTER JOIN" ? "is-active" : ""}
                            onClick={() => onSetJoinOverride(j.to, "LEFT OUTER JOIN")}
                          >
                            LEFT
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {sqlSubTab === "fields" && (
              <div className="ddb-fieldpicker">
                <div className="ddb-fieldpicker__top">
                  <div className="ddb-input-wrap ddb-input-wrap--sm">
                    <Search size={12} />
                    <input
                      placeholder="Filter columns..."
                      value={fieldSearch}
                      onChange={(e) => setFieldSearch(e.target.value)}
                    />
                  </div>
                  {totalPickedCols > 0 && (
                    <button
                      className="ddb-soft-btn"
                      onClick={() => onSelectedColumnsChange({})}
                    >
                      Reset
                    </button>
                  )}
                </div>

                {totalPickedCols === 0 && (
                  <p className="ddb-muted-note">
                    Default: first 4 key columns per table. Check any columns below to customize{" "}
                    <code>SELECT</code>.
                  </p>
                )}

                <div className="ddb-fieldpicker__tables">
                  {fieldNodes.map((node) => {
                    const picked = selectedColumns[node.name] || [];
                    const pickedSet = new Set(picked);
                    const isOpen =
                      openFieldTables[node.name] ?? (fieldNodes.length <= 2 || Boolean(fq));
                    const filteredCols = fq
                      ? node.columns.filter((c) => c.column_name.includes(fq))
                      : node.columns;

                    return (
                      <div className="ddb-fp-table" key={node.name}>
                        <div className="ddb-fp-table__head">
                          <button
                            className="ddb-fp-table__toggle"
                            onClick={() =>
                              setOpenFieldTables((p) => ({ ...p, [node.name]: !isOpen }))
                            }
                          >
                            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                            <span>{node.name}</span>
                            {picked.length > 0 && (
                              <span className="ddb-tab__count">{picked.length}</span>
                            )}
                          </button>
                          <div className="ddb-fp-table__actions">
                            <button onClick={() => pickKeyColumns(node)}>Keys</button>
                            {picked.length > 0 && (
                              <button onClick={() => clearTableColumns(node.name)}>Clear</button>
                            )}
                          </div>
                        </div>

                        {isOpen && (
                          <div className="ddb-fp-cols">
                            {filteredCols.slice(0, 120).map((c) => (
                              <label className="ddb-fp-col" key={c.column_name}>
                                <input
                                  type="checkbox"
                                  checked={pickedSet.has(c.column_name)}
                                  onChange={() => toggleColumn(node.name, c.column_name)}
                                />
                                <span className="ddb-fp-col__name">{c.column_name}</span>
                                {c.is_pk && <span className="ddb-tag ddb-tag--primary">PK</span>}
                                {c.is_fk && !c.is_pk && (
                                  <span className="ddb-tag ddb-tag--fk">FK</span>
                                )}
                              </label>
                            ))}
                            {filteredCols.length > 120 && (
                              <div className="ddb-muted-note" style={{ padding: "4px 8px" }}>
                                Showing first 120 of {filteredCols.length} columns. Filter above to
                                narrow.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Issues Bar */}
      <div className="ddb-issues">
        <button className="ddb-issues__bar" onClick={() => setIssuesOpen((v) => !v)}>
          <span className="ddb-issues__left">
            <AlertTriangle size={14} className={issues.length > 0 ? "is-warn" : "is-ok"} />
            <span>Issues</span>
            <span className={`ddb-issues__pill ${issues.length > 0 ? "is-warn" : ""}`}>
              {issues.length}
            </span>
          </span>
          {issuesOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>

        {issuesOpen && (
          <div className="ddb-issues__list">
            {issues.length === 0 ? (
              <div className="ddb-issues__ok">
                <ShieldCheck size={14} /> All tables on the canvas connect cleanly with valid Oracle
                SQL joins.
              </div>
            ) : (
              issues.map((msg, i) => (
                <div className="ddb-issues__item" key={i}>
                  <AlertTriangle size={12} />
                  <span>{msg}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
