import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toPng, toSvg } from "html-to-image";
import {
  Columns3,
  Contrast,
  Database,
  Expand,
  Grid3X3,
  Hash,
  ImageDown,
  Layers,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Redo2,
  Route,
  TableProperties,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  generateSqlJoin,
  getDiagramGraph,
  getModules,
  getPresets,
  getStats,
  getTableDetails,
  searchCatalog,
} from "./api";
import { DrawEdge, type DrawEdgeData } from "./components/DrawEdge";
import { DrawSidebar, TABLE_PALETTE, type SidebarTab } from "./components/DrawSidebar";
import { EntityNode, type EntityNodeFlowData } from "./components/EntityNode";
import {
  PathFinderModal,
  ProvenanceModal,
} from "./components/SqlBuilderModal";
import type {
  CatalogStats,
  DiagramPreset,
  RelationshipInfo,
  SearchItem,
  SqlJoinResponse,
  TableDetailResponse,
  TableNodeData,
} from "./types";
import {
  assignSmartHandles,
  bundleRelationships,
  getVisibleColumns,
  layoutDiagram,
} from "./utils/layout";

const nodeTypes = {
  entityNode: EntityNode,
};

const edgeTypes = {
  drawEdge: DrawEdge,
};

function FusionERWorkspace() {
  const { fitView, zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  // UI chrome state
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(348);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [presentationMode, setPresentationMode] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>("tables");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [activePresetTitle, setActivePresetTitle] = useState("Accounts Payable & Suppliers");

  // Canvas view preferences
  const [layoutDir, setLayoutDir] = useState<"LR" | "TB">("LR");
  const [globalShowAllCols, setGlobalShowAllCols] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showCardinality, setShowCardinality] = useState(true);
  const [showDataTypes, setShowDataTypes] = useState(true);
  const [bundleParallelFks, setBundleParallelFks] = useState(true);
  const [includePkMatches, setIncludePkMatches] = useState(true);
  const [showMinimap, setShowMinimap] = useState(false);

  // Diagram state & Undo/Redo
  const [canvasTables, setCanvasTables] = useState<string[]>([]);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [undoStack, setUndoStack] = useState<string[][]>([]);
  const [redoStack, setRedoStack] = useState<string[][]>([]);

  // Catalog metadata & presets
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [presets, setPresets] = useState<DiagramPreset[]>([]);
  const [modules, setModules] = useState<Array<{ app: string; count: number }>>([]);

  // Catalog search
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"objects" | "columns">("objects");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "T" | "V">("ALL");
  const [pillarFilter, setPillarFilter] = useState("ALL");
  const [appFilter, setAppFilter] = useState("ALL");
  const [onlyWithRels, setOnlyWithRels] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  // Graph data from backend + user custom joins
  const [rawNodes, setRawNodes] = useState<TableNodeData[]>([]);
  const [rawEdges, setRawEdges] = useState<RelationshipInfo[]>([]);
  const [customEdges, setCustomEdges] = useState<RelationshipInfo[]>([]);
  const [graphLoading, setGraphLoading] = useState(false);
  const [expandingTable, setExpandingTable] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Selection & hover isolation
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [hoveredTable, setHoveredTable] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [tableDetail, setTableDetail] = useState<TableDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedEdge, setSelectedEdge] = useState<RelationshipInfo | null>(null);

  // Right-click context menu
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    tableName?: string;
  } | null>(null);

  // Live SQL Join state (ANSI vs Old Oracle (+), per-join overrides, custom SELECT columns)
  const [sqlSyntax, setSqlSyntax] = useState<"ansi" | "oracle">("ansi");
  const [joinType, setJoinType] = useState<"INNER JOIN" | "LEFT OUTER JOIN">("INNER JOIN");
  const [joinOverrides, setJoinOverrides] = useState<
    Record<string, "INNER JOIN" | "LEFT OUTER JOIN">
  >({});
  const [selectedColumns, setSelectedColumns] = useState<Record<string, string[]>>({});
  const [includeEffectiveDate, setIncludeEffectiveDate] = useState(true);
  const [sqlData, setSqlData] = useState<SqlJoinResponse | null>(null);
  const [sqlLoading, setSqlLoading] = useState(false);

  // Modals
  const [pathOpen, setPathOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<Node>([]);
  const [flowEdges, setFlowEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const visibleColLookupRef = useRef<Map<string, Set<string>>>(new Map());
  const nodePositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const lastLayoutVersionRef = useRef<number>(-1);
  const isDraggingRef = useRef(false);
  const canvasSet = useMemo(() => new Set(canvasTables), [canvasTables]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3000);
  }, []);

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-24), [...canvasTables]]);
    setRedoStack([]);
  }, [canvasTables]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, [...canvasTables]]);
      setCanvasTables(last);
      return prev.slice(0, -1);
    });
  }, [canvasTables]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, [...canvasTables]]);
      setCanvasTables(next);
      return prev.slice(0, -1);
    });
  }, [canvasTables]);

  const tableColors = useMemo(() => {
    const map: Record<string, string> = {};
    canvasTables.forEach((name, idx) => {
      map[name] = TABLE_PALETTE[idx % TABLE_PALETTE.length];
    });
    return map;
  }, [canvasTables]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!resizingSidebar) return;
    const onMove = (e: MouseEvent) => {
      setSidebarWidth(Math.min(520, Math.max(260, e.clientX)));
    };
    const onUp = () => setResizingSidebar(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizingSidebar]);

  useEffect(() => {
    const closeAll = () => {
      setOpenMenu(null);
      setContextMenu(null);
    };
    window.addEventListener("click", closeAll);
    return () => window.removeEventListener("click", closeAll);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        if (presentationMode) setPresentationMode(false);
        setContextMenu(null);
        setOpenMenu(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPresentationMode(false);
        setSidebarOpen(true);
        setActiveTab("catalog");
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if ((e.ctrlKey || e.metaKey) && !inInput && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && !inInput && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "/" && !inInput) {
        e.preventDefault();
        setPresentationMode(false);
        setSidebarOpen(true);
        setActiveTab("catalog");
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presentationMode, handleUndo, handleRedo]);

  useEffect(() => {
    getStats().then(setStats).catch(console.error);
    getPresets()
      .then(({ presets: list }) => {
        setPresets(list);
        if (list.length > 0) {
          setActivePresetTitle(list[0].title);
          setCanvasTables(list[0].tables);
          setSelectedTable(list[0].tables[0]);
        }
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    getModules(pillarFilter)
      .then((res) => setModules(res.modules))
      .catch(console.error);
    setAppFilter("ALL");
  }, [pillarFilter]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      searchCatalog({
        q: query,
        type: typeFilter,
        pillar: pillarFilter,
        app: appFilter,
        mode: searchMode,
        onlyWithRels,
        limit: 60,
      })
        .then((res) => {
          if (active) setSearchResults(res.results);
        })
        .catch(console.error)
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 160);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, typeFilter, pillarFilter, appFilter, searchMode, onlyWithRels]);

  useEffect(() => {
    let active = true;
    if (canvasTables.length === 0) {
      setRawNodes([]);
      setRawEdges([]);
      setFlowNodes([]);
      setFlowEdges([]);
      setSqlData(null);
      return;
    }
    setGraphLoading(true);
    getDiagramGraph(canvasTables, includePkMatches)
      .then((res) => {
        if (!active) return;
        setRawNodes(res.nodes);
        setRawEdges(res.edges);
      })
      .catch((err) => showToast(`Failed to load graph: ${err.message}`))
      .finally(() => {
        if (active) setGraphLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canvasTables, includePkMatches, showToast]);

  // Active custom edges filtered to tables currently on canvas
  const activeCustomEdges = useMemo(
    () =>
      customEdges.filter(
        (e) => canvasSet.has(e.sourceTable) && canvasSet.has(e.targetTable)
      ),
    [customEdges, canvasSet]
  );

  const allDisplayEdges = useMemo(
    () => [...activeCustomEdges, ...rawEdges],
    [activeCustomEdges, rawEdges]
  );

  // Live SQL Join generation
  useEffect(() => {
    let active = true;
    if (canvasTables.length === 0) return;
    setSqlLoading(true);
    generateSqlJoin({
      tables: canvasTables,
      syntax: sqlSyntax,
      joinType,
      joinOverrides,
      selectedColumns,
      customEdges: activeCustomEdges.map((e) => ({
        sourceTable: e.sourceTable,
        sourceColumns: e.sourceColumns,
        targetTable: e.targetTable,
        targetColumns: e.targetColumns,
        cardinality: e.cardinality,
      })),
      includeEffectiveDate,
      includePkMatches,
    })
      .then((res) => {
        if (active) setSqlData(res);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setSqlLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    canvasTables,
    sqlSyntax,
    joinType,
    joinOverrides,
    selectedColumns,
    activeCustomEdges,
    includeEffectiveDate,
    includePkMatches,
    rawEdges.length,
  ]);

  useEffect(() => {
    let active = true;
    if (!selectedTable) {
      setTableDetail(null);
      return;
    }
    setDetailLoading(true);
    getTableDetails(selectedTable, includePkMatches)
      .then((res) => {
        if (active) setTableDetail(res);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTable, includePkMatches]);

  const bundledGroups = useMemo(
    () => bundleRelationships(allDisplayEdges, bundleParallelFks),
    [allDisplayEdges, bundleParallelFks]
  );

  const focusNeighbors = useMemo(() => {
    const activeTbl = hoveredTable;
    const activeEdge = hoveredEdgeId
      ? bundledGroups.find((g) => g.key === hoveredEdgeId)
      : selectedEdge
      ? bundledGroups.find((g) => g.all.some((r) => r.id === selectedEdge.id))
      : null;

    if (activeEdge) {
      return {
        mode: "edge" as const,
        edgeKey: activeEdge.key,
        tables: new Set([activeEdge.primary.sourceTable, activeEdge.primary.targetTable]),
      };
    }
    if (activeTbl) {
      const neighbors = new Set<string>([activeTbl]);
      const edgeKeys = new Set<string>();
      for (const g of bundledGroups) {
        if (g.primary.sourceTable === activeTbl || g.primary.targetTable === activeTbl) {
          neighbors.add(g.primary.sourceTable);
          neighbors.add(g.primary.targetTable);
          edgeKeys.add(g.key);
        }
      }
      return { mode: "table" as const, tables: neighbors, edgeKeys };
    }
    return null;
  }, [hoveredTable, hoveredEdgeId, selectedEdge, bundledGroups]);

  const handleInspect = useCallback((name: string) => {
    setSelectedEdge(null);
    setSelectedTable(name || null);
    if (name) {
      setSidebarOpen(true);
      setActiveTab("tables");
    }
  }, []);

  const handleAddTable = useCallback(
    (name: string) => {
      const up = name.toUpperCase();
      pushUndo();
      setActivePresetTitle("Custom Diagram");
      setCanvasTables((prev) => (prev.includes(up) ? prev : [...prev, up]));
      setSelectedEdge(null);
      setSelectedTable(up);
    },
    [pushUndo]
  );

  const handleAddMultiple = useCallback(
    (names: string[]) => {
      pushUndo();
      setActivePresetTitle("Custom Diagram");
      setCanvasTables((prev) => {
        const next = [...prev];
        for (const n of names) {
          const up = n.toUpperCase();
          if (!next.includes(up)) next.push(up);
        }
        return next;
      });
    },
    [pushUndo]
  );

  const handleRemoveTable = useCallback(
    (name: string) => {
      pushUndo();
      setCanvasTables((prev) => prev.filter((t) => t !== name));
      setSelectedTable((cur) => (cur === name ? null : cur));
      setSelectedColumns((prev) => {
        if (!prev[name]) return prev;
        const next = { ...prev };
        delete next[name];
        return next;
      });
    },
    [pushUndo]
  );

  const handleExpandNeighbors = useCallback(
    async (name: string) => {
      setExpandingTable(name);
      try {
        const detail = await getTableDetails(name, includePkMatches);
        const candidates = [
          ...detail.relationships.outgoing.map((r) => r.targetTable),
          ...detail.relationships.incoming.map((r) => r.sourceTable),
        ].filter((t, i, arr) => t !== name && !canvasSet.has(t) && arr.indexOf(t) === i);

        if (candidates.length === 0) {
          showToast(
            detail.relationships.outgoing.length + detail.relationships.incoming.length === 0
              ? `No relationships found for ${name}.`
              : `All related tables for ${name} are already on the canvas.`
          );
          return;
        }
        const batch = candidates.slice(0, 5);
        handleAddMultiple(batch);
        showToast(`Added ${batch.length} related objects for ${name}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to expand relationships");
      } finally {
        setExpandingTable(null);
      }
    },
    [canvasSet, includePkMatches, handleAddMultiple, showToast]
  );

  const handleAddCustomJoin = useCallback(
    (sourceTable: string, sourceColumn: string, targetTable: string, targetColumn: string) => {
      if (!sourceTable || !targetTable || sourceTable === targetTable) return;
      const srcT = sourceTable.toUpperCase();
      const tgtT = targetTable.toUpperCase();
      const srcC = sourceColumn.toUpperCase();
      const tgtC = targetColumn.toUpperCase();
      const joinCondition = `${srcT}.${srcC} = ${tgtT}.${tgtC}`;

      setCustomEdges((prev) => {
        const dup = prev.some(
          (e) =>
            e.sourceTable === srcT &&
            e.targetTable === tgtT &&
            e.sourceColumns[0] === srcC &&
            e.targetColumns[0] === tgtC
        );
        if (dup) return prev;
        const nextEdge: RelationshipInfo = {
          id: -Date.now(),
          sourceTable: srcT,
          sourceColumns: [srcC],
          targetTable: tgtT,
          targetColumns: [tgtC],
          relType: "CUSTOM",
          cardinality: "N:1",
          confidence: "EXACT",
          sourceRef: "user-custom",
          joinCondition,
        };
        return [...prev, nextEdge];
      });
      showToast(`Added custom join: ${joinCondition}`);
    },
    [showToast]
  );

  const handleDeleteCustomJoin = useCallback(
    (id: number) => {
      setCustomEdges((prev) => prev.filter((e) => e.id !== id));
      setSelectedEdge((cur) => (cur?.id === id ? null : cur));
      showToast("Removed custom join.");
    },
    [showToast]
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      const parseCol = (handleId: string | null | undefined, tblName: string) => {
        if (handleId && handleId.includes(":")) {
          return handleId.split(":")[1];
        }
        const node = rawNodes.find((n) => n.name === tblName);
        return node?.pkColumns[0] || node?.columns[0]?.column_name || "";
      };
      const srcCol = parseCol(conn.sourceHandle, conn.source);
      const tgtCol = parseCol(conn.targetHandle, conn.target);
      if (!srcCol || !tgtCol) return;
      handleAddCustomJoin(conn.source, srcCol, conn.target, tgtCol);
    },
    [rawNodes, handleAddCustomJoin]
  );

  const handleTableContextMenu = useCallback((e: React.MouseEvent, name: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, tableName: name });
  }, []);

  // EFFECT 1: Structural layout ONLY (never runs on hover/selection so dragging is 60fps smooth)
  useEffect(() => {
    if (rawNodes.length === 0) {
      nodePositionsRef.current.clear();
      setFlowNodes([]);
      setFlowEdges([]);
      return;
    }

    const activeColsByTable = new Map<string, Set<string>>();
    for (const n of rawNodes) activeColsByTable.set(n.name, new Set());
    for (const g of bundledGroups) {
      for (const c of g.primary.sourceColumns) activeColsByTable.get(g.primary.sourceTable)?.add(c);
      for (const c of g.primary.targetColumns) activeColsByTable.get(g.primary.targetTable)?.add(c);
    }

    const visibleColLookup = new Map<string, Set<string>>();
    const rfTableNodes: Node[] = rawNodes.map((table) => {
      const actSet = activeColsByTable.get(table.name) || new Set<string>();
      const visibleCols = getVisibleColumns(table, actSet, globalShowAllCols);
      visibleColLookup.set(table.name, new Set(visibleCols.map((c) => c.column_name)));

      const data: EntityNodeFlowData = {
        table,
        accentColor: tableColors[table.name] || TABLE_PALETTE[0],
        activeEdgeColumns: [...actSet],
        globalShowAll: globalShowAllCols,
        showDataTypes,
        isSelected: false,
        isDimmed: false,
        visibleColCount: visibleCols.length,
        onInspect: handleInspect,
        onExpandNeighbors: handleExpandNeighbors,
        onRemove: handleRemoveTable,
        onHoverTable: (name) => {
          if (!isDraggingRef.current) setHoveredTable(name);
        },
        onTableContextMenu: handleTableContextMenu,
        expanding: false,
      };
      return {
        id: table.name,
        type: "entityNode",
        position: { x: 0, y: 0 },
        zIndex: 2,
        data,
      };
    });
    visibleColLookupRef.current = visibleColLookup;

    const rawRfEdges: Edge[] = bundledGroups.map((group) => {
      const rel = group.primary;
      const edgeData: DrawEdgeData = {
        relationship: rel,
        bundledRelationships: group.all,
        showCardinality,
        isHighlighted: false,
        isDimmed: false,
        onHoverEdge: (eid) => {
          if (!isDraggingRef.current) setHoveredEdgeId(eid);
        },
      };
      return {
        id: group.key,
        source: rel.sourceTable,
        target: rel.targetTable,
        type: "drawEdge",
        selected: false,
        data: edgeData,
      };
    });

    // Compute positions synchronously outside state updaters (prevents React 19 StrictMode dropped edges!)
    const layoutResetRequested = lastLayoutVersionRef.current !== layoutVersion;
    lastLayoutVersionRef.current = layoutVersion;

    const allHaveKnownPos =
      !layoutResetRequested &&
      rfTableNodes.length > 0 &&
      rfTableNodes.every((n) => nodePositionsRef.current.has(n.id));

    const positionedTables = allHaveKnownPos
      ? rfTableNodes.map((n) => ({
          ...n,
          position: nodePositionsRef.current.get(n.id) || n.position,
        }))
      : layoutDiagram(rfTableNodes, rawRfEdges, layoutDir);

    const nextPosMap = new Map<string, { x: number; y: number }>();
    for (const n of positionedTables) {
      nextPosMap.set(n.id, n.position);
    }
    nodePositionsRef.current = nextPosMap;

    const smartEdges = assignSmartHandles(positionedTables, rawRfEdges, visibleColLookup);
    setFlowNodes(positionedTables);
    setFlowEdges(smartEdges);
  }, [
    rawNodes,
    bundledGroups,
    layoutDir,
    layoutVersion,
    globalShowAllCols,
    handleInspect,
    handleExpandNeighbors,
    handleRemoveTable,
    handleTableContextMenu,
    setFlowNodes,
    setFlowEdges,
  ]);

  // EFFECT 2: Visual-only node highlight/selection/display updates (never touches positions)
  useEffect(() => {
    setFlowNodes((prev) =>
      prev.map((node) => {
        const d = node.data as unknown as EntityNodeFlowData;
        const nextSelected = selectedTable === node.id;
        const nextDimmed = Boolean(focusNeighbors && !focusNeighbors.tables.has(node.id));
        const nextAccent = tableColors[node.id] || TABLE_PALETTE[0];
        const nextExpanding = expandingTable === node.id;
        if (
          d.isSelected === nextSelected &&
          d.isDimmed === nextDimmed &&
          d.accentColor === nextAccent &&
          d.showDataTypes === showDataTypes &&
          d.expanding === nextExpanding
        ) {
          return node;
        }
        return {
          ...node,
          data: {
            ...d,
            isSelected: nextSelected,
            isDimmed: nextDimmed,
            accentColor: nextAccent,
            showDataTypes,
            expanding: nextExpanding,
          },
        };
      })
    );
  }, [selectedTable, focusNeighbors, tableColors, showDataTypes, expandingTable, setFlowNodes]);

  // EFFECT 3: Visual-only edge highlight/animation updates
  useEffect(() => {
    setFlowEdges((prev) =>
      prev.map((edge) => {
        const d = edge.data as unknown as DrawEdgeData | undefined;
        if (!d) return edge;
        const isSelected = Boolean(
          selectedEdge && d.bundledRelationships.some((r) => r.id === selectedEdge.id)
        );
        const isHighlighted =
          isSelected ||
          (focusNeighbors?.mode === "edge" && focusNeighbors.edgeKey === edge.id) ||
          (focusNeighbors?.mode === "table" && focusNeighbors.edgeKeys.has(edge.id));
        const isDimmed = Boolean(focusNeighbors && !isHighlighted);
        if (
          edge.selected === isSelected &&
          d.isHighlighted === isHighlighted &&
          d.isDimmed === isDimmed &&
          d.showCardinality === showCardinality
        ) {
          return edge;
        }
        return {
          ...edge,
          selected: isSelected,
          data: {
            ...d,
            isHighlighted,
            isDimmed,
            showCardinality,
          },
        };
      })
    );
  }, [selectedEdge, focusNeighbors, showCardinality, setFlowEdges]);

  useEffect(() => {
    if (rawNodes.length === 0) return;
    const t = setTimeout(() => fitView({ padding: 0.16, duration: 300 }), 80);
    return () => clearTimeout(t);
  }, [rawNodes.length, layoutDir, layoutVersion, fitView]);

  const handleNodeDragStart = useCallback(() => {
    isDraggingRef.current = true;
    setHoveredTable(null);
    setHoveredEdgeId(null);
  }, []);

  const handleNodeDragStop = useCallback(
    (_: React.MouseEvent | MouseEvent | TouchEvent, node: Node) => {
      isDraggingRef.current = false;
      nodePositionsRef.current.set(node.id, node.position);
      setFlowEdges((currEdges) => {
        const updatedTables = flowNodes.map((n) => (n.id === node.id ? node : n));
        return assignSmartHandles(updatedTables, currEdges, visibleColLookupRef.current);
      });
    },
    [flowNodes, setFlowEdges]
  );

  const handleGoHome = () => {
    setOpenMenu(null);
    setContextMenu(null);
    setPathOpen(false);
    setAuditOpen(false);
    setPresentationMode(false);
    setSidebarOpen(true);
    setQuery("");
    setTypeFilter("ALL");
    setPillarFilter("ALL");
    setAppFilter("ALL");
    setOnlyWithRels(false);
    setSelectedEdge(null);
    setCustomEdges([]);
    setJoinOverrides({});
    setSelectedColumns({});
    if (presets.length > 0) {
      pushUndo();
      const homePreset = presets[0];
      setActivePresetTitle(homePreset.title);
      setLayoutVersion((v) => v + 1);
      setCanvasTables(homePreset.tables);
      setSelectedTable(homePreset.tables[0]);
      setActiveTab("tables");
    } else {
      window.location.href = "/";
    }
  };

  const handleSelectPreset = (preset: DiagramPreset) => {
    setOpenMenu(null);
    pushUndo();
    setActivePresetTitle(preset.title);
    setSelectedEdge(null);
    setJoinOverrides({});
    setSelectedColumns({});
    setLayoutVersion((v) => v + 1);
    setCanvasTables(preset.tables);
    setSelectedTable(preset.tables[0]);
    setActiveTab("tables");
  };

  const handleDownloadExport = async (format: "sql" | "png" | "svg") => {
    setOpenMenu(null);
    setContextMenu(null);

    if (format === "png" || format === "svg") {
      const targetEl = canvasRef.current?.querySelector(".react-flow") as HTMLElement | null;
      if (!targetEl) return;
      try {
        const bg = theme === "dark" ? "#13161d" : "#f4f6f9";
        const dataUrl =
          format === "png"
            ? await toPng(targetEl, {
                backgroundColor: bg,
                pixelRatio: 2,
                filter: (n) =>
                  !(n instanceof HTMLElement && n.classList.contains("ddb-float-controls")),
              })
            : await toSvg(targetEl, {
                backgroundColor: bg,
                filter: (n) =>
                  !(n instanceof HTMLElement && n.classList.contains("ddb-float-controls")),
              });
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `fusion-er.${format}`;
        a.click();
        showToast(`Exported ${format.toUpperCase()} image.`);
      } catch (err) {
        showToast(`Image export failed: ${err instanceof Error ? err.message : "error"}`);
      }
      return;
    }

    if (!sqlData?.sql) return;
    const blob = new Blob([sqlData.sql], { type: "text/sql;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fusion-er-join.sql";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported Oracle SQL file.");
  };

  const triggerCleanAutoLayout = (dir: "LR" | "TB") => {
    setLayoutDir(dir);
    setLayoutVersion((v) => v + 1);
  };

  const zoomPct = Math.round(zoom * 100);

  return (
    <div className={`ddb-shell ${presentationMode ? "is-presentation" : ""}`}>
      {/* ROW 1: Clean Menubar */}
      {!presentationMode && (
        <header className="ddb-menubar">
          <div className="ddb-menubar__left">
            <button
              type="button"
              className="ddb-logo"
              onClick={handleGoHome}
              title="FusionER - Back to Home"
              aria-label="FusionER Home"
            >
              <Database size={18} />
            </button>

            <div className="ddb-title-block">
              <div className="ddb-title-line">
                <button
                  type="button"
                  className="ddb-title-prefix ddb-title-prefix--btn"
                  onClick={handleGoHome}
                  title="Back to Home"
                >
                  FusionER /
                </button>
                <span className="ddb-title-static">{activePresetTitle}</span>
              </div>

              <nav className="ddb-menus" onClick={(e) => e.stopPropagation()}>
                {/* File Menu */}
                <div className="ddb-menu-wrap">
                  <button
                    className={openMenu === "file" ? "is-open" : ""}
                    onClick={() => setOpenMenu((m) => (m === "file" ? null : "file"))}
                  >
                    File
                  </button>
                  {openMenu === "file" && (
                    <div className="ddb-dropdown">
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          pushUndo();
                          setActivePresetTitle("Blank Canvas");
                          setCanvasTables([]);
                          setSelectedTable(null);
                          setSelectedEdge(null);
                          setJoinOverrides({});
                          setSelectedColumns({});
                          setActiveTab("catalog");
                        }}
                      >
                        New blank canvas
                      </button>
                      <div className="ddb-dropdown__sep" />
                      <button
                        onClick={() => handleDownloadExport("png")}
                        disabled={rawNodes.length === 0}
                      >
                        Export PNG image (.png)
                      </button>
                      <button
                        onClick={() => handleDownloadExport("svg")}
                        disabled={rawNodes.length === 0}
                      >
                        Export SVG vector (.svg)
                      </button>
                      <button onClick={() => handleDownloadExport("sql")} disabled={!sqlData?.sql}>
                        Export Oracle SQL (.sql)
                      </button>
                    </div>
                  )}
                </div>

                {/* Presets Menu */}
                <div className="ddb-menu-wrap">
                  <button
                    className={openMenu === "presets" ? "is-open" : ""}
                    onClick={() => setOpenMenu((m) => (m === "presets" ? null : "presets"))}
                  >
                    Presets
                  </button>
                  {openMenu === "presets" && (
                    <div className="ddb-dropdown ddb-dropdown--wide">
                      {presets.map((p) => (
                        <button key={p.id} onClick={() => handleSelectPreset(p)}>
                          <span className="ddb-dropdown__pill">{p.pillar}</span>
                          <span>{p.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* View Menu */}
                <div className="ddb-menu-wrap">
                  <button
                    className={openMenu === "view" ? "is-open" : ""}
                    onClick={() => setOpenMenu((m) => (m === "view" ? null : "view"))}
                  >
                    View
                  </button>
                  {openMenu === "view" && (
                    <div className="ddb-dropdown">
                      <button
                        onClick={() => {
                          setIncludePkMatches((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {includePkMatches ? "✓ " : "   "}Same-Module PK Matches (ofjdbc)
                      </button>
                      <button
                        onClick={() => {
                          setBundleParallelFks((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {bundleParallelFks ? "✓ " : "   "}Bundle parallel FKs (Clean)
                      </button>
                      <button
                        onClick={() => {
                          setShowCardinality((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {showCardinality ? "✓ " : "   "}Show cardinality (1 / n)
                      </button>
                      <button
                        onClick={() => {
                          setShowDataTypes((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {showDataTypes ? "✓ " : "   "}Show Oracle data types
                      </button>
                      <button
                        onClick={() => {
                          setShowGrid((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {showGrid ? "✓ " : "   "}Show canvas grid
                      </button>
                      <button
                        onClick={() => {
                          setGlobalShowAllCols((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {globalShowAllCols ? "✓ " : "   "}Expand all table columns
                      </button>
                      <button
                        onClick={() => {
                          setShowMinimap((v) => !v);
                          setOpenMenu(null);
                        }}
                      >
                        {showMinimap ? "✓ " : "   "}Show minimap
                      </button>
                      <div className="ddb-dropdown__sep" />
                      <button
                        onClick={() => {
                          triggerCleanAutoLayout("LR");
                          setOpenMenu(null);
                        }}
                      >
                        Auto-layout Left → Right
                      </button>
                      <button
                        onClick={() => {
                          triggerCleanAutoLayout("TB");
                          setOpenMenu(null);
                        }}
                      >
                        Auto-layout Top → Bottom
                      </button>
                      <button
                        onClick={() => {
                          setPresentationMode(true);
                          setOpenMenu(null);
                        }}
                      >
                        Presentation mode (Esc to exit)
                      </button>
                    </div>
                  )}
                </div>

                {/* Help Menu */}
                <div className="ddb-menu-wrap">
                  <button
                    className={openMenu === "help" ? "is-open" : ""}
                    onClick={() => setOpenMenu((m) => (m === "help" ? null : "help"))}
                  >
                    Help
                  </button>
                  {openMenu === "help" && (
                    <div className="ddb-dropdown">
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          setAuditOpen(true);
                        }}
                      >
                        Data Provenance & License Audit
                      </button>
                    </div>
                  )}
                </div>

                {stats && (
                  <span className="ddb-saved-pill">
                    Oracle 26D · {stats.totalObjects.toLocaleString()} objects
                  </span>
                )}
              </nav>
            </div>
          </div>

          <div className="ddb-menubar__right" />
        </header>
      )}

      {/* ROW 2: Focused, Uncluttered Icon Toolbar */}
      {!presentationMode && (
        <div className="ddb-toolbar-wrap">
          <div className="ddb-toolbar">
            <div className="ddb-toolbar__group">
              <button
                className={`ddb-tbtn ${sidebarOpen ? "is-active" : ""}`}
                onClick={() => setSidebarOpen((v) => !v)}
                title="Toggle left sidebar"
              >
                <PanelLeft size={15} />
              </button>

              <span className="ddb-tsep" />

              <button
                className="ddb-tbtn"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (Ctrl+Z)"
              >
                <Undo2 size={15} />
              </button>
              <button
                className="ddb-tbtn"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Ctrl+Y)"
              >
                <Redo2 size={15} />
              </button>

              <span className="ddb-tsep" />

              <button
                className="ddb-tbtn ddb-tbtn--text"
                onClick={() => {
                  setSidebarOpen(true);
                  setActiveTab("catalog");
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                }}
                title="Search & add Oracle Fusion tables or views (Ctrl+K)"
              >
                <Plus size={14} /> Add Table
              </button>
              <button
                className="ddb-tbtn ddb-tbtn--text"
                onClick={() => setPathOpen(true)}
                title="Find shortest join path between any two tables"
              >
                <Route size={14} /> Join Path
              </button>

              <span className="ddb-tsep" />

              <button
                className={`ddb-tbtn ${layoutDir === "LR" ? "is-active" : ""}`}
                onClick={() => triggerCleanAutoLayout("LR")}
                title="Auto-Layout Left-to-Right"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                className={`ddb-tbtn ${layoutDir === "TB" ? "is-active" : ""}`}
                onClick={() => triggerCleanAutoLayout("TB")}
                title="Auto-Layout Top-to-Bottom"
              >
                <TableProperties size={15} />
              </button>
              <button
                className={`ddb-tbtn ${globalShowAllCols ? "is-active" : ""}`}
                onClick={() => setGlobalShowAllCols((v) => !v)}
                title={globalShowAllCols ? "Showing All Columns" : "Showing Keys & Active Joins"}
              >
                <Columns3 size={15} />
              </button>
              <button
                className={`ddb-tbtn ddb-tbtn--text ${includePkMatches ? "is-active" : ""}`}
                onClick={() => setIncludePkMatches((v) => !v)}
                title="Toggle Same-Module Primary Key Matches (ofjdbc rule) for HCM/XLA tables"
              >
                PK Links
              </button>
              <button
                className={`ddb-tbtn ${showCardinality ? "is-active" : ""}`}
                onClick={() => setShowCardinality((v) => !v)}
                title="Toggle 1 / n cardinality badges"
              >
                <Hash size={15} />
              </button>
              <button
                className={`ddb-tbtn ${showGrid ? "is-active" : ""}`}
                onClick={() => setShowGrid((v) => !v)}
                title="Toggle canvas dot grid"
              >
                <Grid3X3 size={15} />
              </button>

              <span className="ddb-tsep" />

              <button
                className="ddb-tbtn"
                onClick={() => handleDownloadExport("png")}
                disabled={rawNodes.length === 0}
                title="Export PNG Image"
              >
                <ImageDown size={15} />
              </button>
              <button
                className="ddb-tbtn"
                onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                title={`Switch to ${theme === "dark" ? "Light" : "Dark"} mode`}
              >
                <Contrast size={15} />
              </button>
              <button
                className="ddb-tbtn ddb-tbtn--danger"
                onClick={() => {
                  pushUndo();
                  setActivePresetTitle("Blank Canvas");
                  setCanvasTables([]);
                  setSelectedTable(null);
                  setSelectedEdge(null);
                  setJoinOverrides({});
                  setSelectedColumns({});
                }}
                disabled={canvasTables.length === 0}
                title="Clear canvas"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN 2-PANE WORKSPACE */}
      <div className="ddb-workspace">
        {!presentationMode && sidebarOpen && (
          <>
            <DrawSidebar
              width={sidebarWidth}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              nodes={rawNodes}
              edges={allDisplayEdges}
              tableColors={tableColors}
              selectedTable={selectedTable}
              selectedEdgeId={selectedEdge?.id ?? null}
              tableDetail={tableDetail}
              detailLoading={detailLoading}
              onSelectTable={(name) => {
                setSelectedEdge(null);
                setSelectedTable(name || null);
              }}
              onSelectEdge={(rel) => {
                setSelectedEdge(rel);
                if (rel) setActiveTab("relationships");
              }}
              onAddTable={handleAddTable}
              onAddMultiple={handleAddMultiple}
              onRemoveTable={handleRemoveTable}
              onExpandNeighbors={handleExpandNeighbors}
              onAddCustomJoin={handleAddCustomJoin}
              onDeleteCustomJoin={handleDeleteCustomJoin}
              expandingTable={expandingTable}
              stats={stats}
              modules={modules}
              searchInputRef={searchInputRef}
              query={query}
              onQueryChange={setQuery}
              searchMode={searchMode}
              onSearchModeChange={setSearchMode}
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              pillarFilter={pillarFilter}
              onPillarFilterChange={setPillarFilter}
              appFilter={appFilter}
              onAppFilterChange={setAppFilter}
              onlyWithRels={onlyWithRels}
              onOnlyWithRelsChange={setOnlyWithRels}
              searchResults={searchResults}
              searching={searching}
              canvasSet={canvasSet}
              sqlData={sqlData}
              sqlLoading={sqlLoading}
              sqlSyntax={sqlSyntax}
              onSqlSyntaxChange={setSqlSyntax}
              joinType={joinType}
              onJoinTypeChange={(jt) => {
                setJoinType(jt);
                setJoinOverrides({});
              }}
              joinOverrides={joinOverrides}
              onSetJoinOverride={(tbl, jt) =>
                setJoinOverrides((prev) => ({ ...prev, [tbl]: jt }))
              }
              selectedColumns={selectedColumns}
              onSelectedColumnsChange={setSelectedColumns}
              includeEffectiveDate={includeEffectiveDate}
              onIncludeEffectiveDateChange={setIncludeEffectiveDate}
            />
            <div
              className={`ddb-resize-handle ${resizingSidebar ? "is-dragging" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                setResizingSidebar(true);
              }}
              title="Drag to resize sidebar"
            />
          </>
        )}

        {/* Full-Bleed Infinite ER Canvas */}
        <main
          ref={canvasRef}
          className="ddb-canvas"
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          {presentationMode && (
            <button
              className="ddb-exit-present"
              onClick={() => setPresentationMode(false)}
            >
              <Minimize2 size={14} /> Exit Presentation (Esc)
            </button>
          )}

          {graphLoading && (
            <div className="ddb-floating-pill">
              <Loader2 size={14} className="spin" /> Loading Oracle Fusion metadata...
            </div>
          )}

          {toast && <div className="ddb-toast">{toast}</div>}

          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={handleConnect}
            onNodeDragStart={handleNodeDragStart}
            onNodeDragStop={handleNodeDragStop}
            onEdgeClick={(_, edge) => {
              const rel = (edge.data as unknown as DrawEdgeData)?.relationship;
              if (rel) {
                setSelectedEdge(rel);
                if (!presentationMode) {
                  setSidebarOpen(true);
                  setActiveTab("relationships");
                }
              }
            }}
            onPaneClick={() => {
              setSelectedEdge(null);
              setSelectedTable(null);
              setContextMenu(null);
            }}
            minZoom={0.18}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            fitView
          >
            {showGrid && (
              <Background
                variant={BackgroundVariant.Dots}
                gap={22}
                size={1.25}
                color={theme === "dark" ? "#2c3342" : "#cbd5e1"}
              />
            )}
            {showMinimap && (
              <MiniMap
                pannable
                zoomable
                style={{ bottom: 62, right: 16 }}
                nodeColor={(n) =>
                  (n.data as unknown as EntityNodeFlowData)?.accentColor || "#6e85f7"
                }
                maskColor={theme === "dark" ? "rgba(20,23,31,0.78)" : "rgba(244,245,247,0.78)"}
              />
            )}
          </ReactFlow>

          {/* Bottom-Right Floating Zoom / Fit / Minimap / Presentation Controls */}
          <div className="ddb-float-controls">
            <button onClick={() => zoomOut({ duration: 160 })} title="Zoom out">
              <ZoomOut size={14} />
            </button>
            <button
              className="ddb-float-zoom"
              onClick={() => zoomTo(1, { duration: 180 })}
              title="Reset zoom to 100%"
            >
              {zoomPct}%
            </button>
            <button onClick={() => zoomIn({ duration: 160 })} title="Zoom in">
              <ZoomIn size={14} />
            </button>
            <span className="ddb-float-sep" />
            <button
              onClick={() => fitView({ padding: 0.16, duration: 260 })}
              title="Fit diagram to screen"
            >
              <Maximize2 size={14} />
            </button>
            <button
              className={showMinimap ? "is-active" : ""}
              onClick={() => setShowMinimap((v) => !v)}
              title="Toggle minimap (useful on large diagrams)"
            >
              <MapIcon size={14} />
            </button>
            <button
              className={presentationMode ? "is-active" : ""}
              onClick={() => setPresentationMode((v) => !v)}
              title="Presentation mode (hide chrome)"
            >
              <Expand size={14} />
            </button>
          </div>

          {canvasTables.length === 0 && !graphLoading && (
            <div className="ddb-empty-canvas">
              <Layers size={34} />
              <h3>Oracle Fusion Cloud Interactive ER Canvas</h3>
              <p>
                Open the <strong>Catalog</strong> tab to add any of the 27,878 Oracle Fusion tables
                & views, or launch a starter diagram below.
              </p>
              <div className="ddb-starter-grid">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    className="ddb-starter-btn"
                    onClick={() => handleSelectPreset(p)}
                  >
                    <span className="ddb-dropdown__pill">{p.pillar}</span>
                    <strong>{p.title}</strong>
                  </button>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="ddb-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.tableName ? (
            <>
              <div className="ddb-context-menu__title">{contextMenu.tableName}</div>
              <button
                onClick={() => {
                  handleInspect(contextMenu.tableName!);
                  setContextMenu(null);
                }}
              >
                Inspect columns & relations
              </button>
              <button
                onClick={() => {
                  handleExpandNeighbors(contextMenu.tableName!);
                  setContextMenu(null);
                }}
              >
                Expand related tables
              </button>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(
                    `SELECT *\nFROM ${contextMenu.tableName}\nFETCH FIRST 100 ROWS ONLY;`
                  );
                  showToast(`Copied SELECT SQL for ${contextMenu.tableName}.`);
                  setContextMenu(null);
                }}
              >
                Copy SELECT SQL
              </button>
              <div className="ddb-dropdown__sep" />
              <button
                className="is-danger"
                onClick={() => {
                  handleRemoveTable(contextMenu.tableName!);
                  setContextMenu(null);
                }}
              >
                Remove from canvas
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  setContextMenu(null);
                  setSidebarOpen(true);
                  setActiveTab("catalog");
                  setTimeout(() => searchInputRef.current?.focus(), 40);
                }}
              >
                + Add Oracle table or view
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  triggerCleanAutoLayout("LR");
                }}
              >
                Auto-layout Left → Right
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  fitView({ padding: 0.16, duration: 250 });
                }}
              >
                Fit diagram to screen
              </button>
              <div className="ddb-dropdown__sep" />
              <button onClick={() => handleDownloadExport("png")}>Export PNG image</button>
              <button onClick={() => handleDownloadExport("svg")}>Export SVG vector</button>
            </>
          )}
        </div>
      )}

      {/* Modals */}
      <PathFinderModal
        open={pathOpen}
        initialFrom={selectedTable || canvasTables[0]}
        onAddTables={handleAddMultiple}
        onClose={() => setPathOpen(false)}
      />
      <ProvenanceModal open={auditOpen} onClose={() => setAuditOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <FusionERWorkspace />
    </ReactFlowProvider>
  );
}
