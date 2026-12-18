export interface CatalogStats {
  totalObjects: number;
  totalTables: number;
  totalViews: number;
  totalColumns: number;
  oedmDocumented: number;
  oedmSynced: number;
  totalRelationships: number;
  verifiedFkRelationships?: number;
  pkMatchRelationships?: number;
  exactRelationships: number;
  pillars: Array<{ pillar: string; count: number }>;
}

export interface SearchItem {
  name: string;
  object_type: "T" | "V";
  app_short_name: string;
  pillar: string;
  description: string;
  column_count: number;
  oedm_url: string | null;
  oedm_synced: number;
  rel_count: number;
  matched_column?: string;
  matched_type?: string;
}

export interface ColumnInfo {
  column_name: string;
  data_type: string;
  width: number;
  nullable: boolean;
  ordinal: number;
  is_pk: boolean;
  is_uk: boolean;
  is_fk: boolean;
  description: string;
}

export interface RelationshipInfo {
  id: number;
  sourceTable: string;
  sourceColumns: string[];
  targetTable: string;
  targetColumns: string[];
  relType: "FK" | "BIP_JOIN" | "VIEW_JOIN" | "PK_MATCH" | "VIEW_SOURCE" | "CUSTOM";
  cardinality: string;
  confidence: "EXACT" | "DOCUMENTED";
  sourceRef: string;
  joinCondition: string | null;
}

export interface TableNodeData {
  name: string;
  objectType: "T" | "V";
  appShortName: string;
  pillar: string;
  description: string;
  columnCount: number;
  pkColumns: string[];
  oedmUrl: string | null;
  oedmSynced: number;
  securedView: string | null;
  totalNeighbors: number;
  columns: ColumnInfo[];
}

export interface TableDetailResponse {
  object: {
    table_id: number;
    name: string;
    object_type: "T" | "V";
    app_short_name: string;
    pillar: string;
    description: string;
    status: string;
    column_count: number;
    pk_columns: string[];
    oedm_url: string | null;
    oedm_book: string | null;
    oedm_synced: number;
    view_sql: string | null;
    secured_view: string | null;
  };
  columns: ColumnInfo[];
  relationships: {
    outgoing: RelationshipInfo[];
    incoming: RelationshipInfo[];
  };
}

export interface DiagramGraphResponse {
  nodes: TableNodeData[];
  edges: RelationshipInfo[];
}

export interface SqlJoinStep {
  from: string;
  to: string;
  joinType: "INNER JOIN" | "LEFT OUTER JOIN";
  relType: string;
  condition: string;
}

export interface SqlJoinResponse {
  sql: string;
  warnings: string[];
  edgeCount: number;
  joins: SqlJoinStep[];
  connectedTables: string[];
  disconnectedTables: string[];
  aliases: Record<string, string>;
}

export interface DiagramPreset {
  id: string;
  title: string;
  pillar: string;
  description: string;
  tables: string[];
}

export interface PathResponse {
  found: boolean;
  tables: string[];
  edges: RelationshipInfo[];
}
