import React, { useEffect, useState } from "react";
import {
  GitMerge,
  Loader2,
  Plus,
  Route,
  ShieldCheck,
  X,
} from "lucide-react";
import { findJoinPath } from "../api";
import type { PathResponse } from "../types";

interface PathFinderModalProps {
  open: boolean;
  initialFrom?: string;
  onAddTables: (tables: string[]) => void;
  onClose: () => void;
}

export const PathFinderModal: React.FC<PathFinderModalProps> = ({
  open,
  initialFrom,
  onAddTables,
  onClose,
}) => {
  const [from, setFrom] = useState(initialFrom || "AP_INVOICES_ALL");
  const [to, setTo] = useState("HZ_PARTIES");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PathResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialFrom) setFrom(initialFrom);
  }, [initialFrom]);

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await findJoinPath(from, to);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to search path");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title-row">
            <Route size={18} />
            <h3>Find Validated Join Path</h3>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSearch} className="path-form">
          <div className="path-inputs">
            <label>
              From Table
              <input
                value={from}
                onChange={(e) => setFrom(e.target.value.toUpperCase())}
                placeholder="e.g. AP_INVOICES_ALL"
                required
              />
            </label>
            <GitMerge size={18} className="path-arrow" />
            <label>
              To Table
              <input
                value={to}
                onChange={(e) => setTo(e.target.value.toUpperCase())}
                placeholder="e.g. HZ_PARTIES"
                required
              />
            </label>
          </div>
          <button className="btn btn--primary" type="submit" disabled={loading}>
            {loading ? <Loader2 size={14} className="spin" /> : <Route size={14} />}
            Find Shortest Path (up to 3 hops)
          </button>
        </form>

        {error && <div className="sql-warning-item">{error}</div>}

        {result && (
          <div className="path-result">
            {result.found ? (
              <>
                <div className="path-chain">
                  {result.tables.map((t, i) => (
                    <React.Fragment key={t}>
                      <span className="path-node">{t}</span>
                      {i < result.tables.length - 1 && <span className="path-sep">→</span>}
                    </React.Fragment>
                  ))}
                </div>
                <div className="path-edges">
                  {result.edges.map((e) => (
                    <code key={e.id} className="path-edge-cond">
                      {e.joinCondition || `${e.sourceTable} -> ${e.targetTable}`}
                    </code>
                  ))}
                </div>
                <button
                  className="btn btn--primary"
                  style={{ marginTop: 12 }}
                  onClick={() => {
                    onAddTables(result.tables);
                    onClose();
                  }}
                >
                  <Plus size={14} /> Add Path to ER Diagram
                </button>
              </>
            ) : (
              <div className="no-rels-box">
                <strong>No join path found within 3 hops.</strong>
                <p>
                  Try expanding intermediate tables directly or check if PK Links are turned on.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface ProvenanceModalProps {
  open: boolean;
  onClose: () => void;
}

export const ProvenanceModal: React.FC<ProvenanceModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title-row">
            <ShieldCheck size={18} />
            <h3>Metadata Provenance & Licensing</h3>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal__body provenance-body">
          <p>
            Every table, view, column, primary key, and relationship in <strong>FusionER</strong>{" "}
            shows its exact source so you can tell official Oracle documented foreign keys apart
            from same-module primary key matches.
          </p>
          <table className="audit-table">
            <thead>
              <tr>
                <th>Reference Source</th>
                <th>License</th>
                <th>Accuracy & Audit Result</th>
                <th>Usage in FusionER</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>Oracle 26D OEDM Docs</strong>
                  <br />
                  <code>docs.oracle.com/en/cloud/saas/</code>
                </td>
                <td>Oracle Terms of Use</td>
                <td>
                  Official outgoing/incoming FKs, PKs, and View SQL across 23,064+ tables & views.
                </td>
                <td>Primary verified FK & View SQL join source (pre-seeded + on-demand cache).</td>
              </tr>
              <tr>
                <td>
                  <strong>OFRAG metadata.db</strong>
                  <br />
                  <code>krokozyab/ofrag</code>
                </td>
                <td>No OSS license (proprietary binary)</td>
                <td>
                  27,878 objects, 1.15M columns, 40K PKs, 0 foreign keys, ~700MB embeddings.
                </td>
                <td>Binary not reused. Local ETL extracts clean schema catalog to SQLite.</td>
              </tr>
              <tr>
                <td>
                  <strong>OFJDBC</strong>
                  <br />
                  <code>krokozyab/ofjdbc</code>
                </td>
                <td>MIT</td>
                <td>
                  View-join and same-module PK matching rules (<code>INF_</code> / <code>NAM_</code>
                  ) plus 11 HCM secured view hints.
                </td>
                <td>Strict same-module PK matching (toggleable) + HCM secured view hints.</td>
              </tr>
              <tr>
                <td>
                  <strong>Azimutt / drawDB</strong>
                </td>
                <td>MIT / AGPL-3.0</td>
                <td>UI/UX inspiration only.</td>
                <td>Clean-room MIT React + React Flow + Dagre UI. No AGPL code reused.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
