# Reference Source Evaluation - Compatibility, Accuracy & Licensing

Before implementing **FusionER**, all six reference repositories and metadata sources were evaluated directly against their upstream GitHub repositories, binary artifacts, and live documentation endpoints.

## Evaluation Matrix

| Source | License | Format / Stack | Accuracy & Coverage Findings | Decision |
|---|---|---|---|---|
| **drawDB** (`drawdb-io/drawdb`) | **AGPL-3.0** (strong network copyleft) | React manual ERD editor | General-purpose manual schema authoring tool; not built for dynamic exploration of 27,000+ table ERP schemas. | **Do not reuse code.** AGPL-3.0 requires disclosing full modified server/UI source under AGPL when hosted over a network. Use MIT-licensed `@xyflow/react` + `@dagrejs/dagre` instead. |
| **Azimutt** (`azimuttapp/azimutt`) | **MIT** | Elm + Elixir | Best-in-class UX model for large real-world databases: incremental canvas building, instant search, follow-relationships expansion, and key/relevant column filtering. | **Reuse UX paradigm only** (incremental exploration, smart column display modes, follow-relations). Reimplemented cleanly in React + TypeScript to avoid Elm/Elixir toolchain bloat. |
| **OFRAG** (`krokozyab/ofrag`) | **No OSS license** (proprietary; `ofmcp` executable uses a machine-bound commercial / 14-day demo `license.json`) | Compiled MCP server + `metadata.db` (DuckDB v1.1.3, 920 MB) | `metadata.db` contains **27,878** Oracle Fusion objects (**21,845 tables** + **6,033 views**), **1,157,777 columns** (types, widths, nullability, descriptions), **40,092 primary key entries** (20,179 tables), and **8,595 modules** - **plus ~700 MB of vector embeddings**. **CRITICAL GAP:** Contains **zero foreign key tables/relationships**. | **Do not redistribute `ofmcp` or `metadata.db`.** Provide a reproducible local ETL script (`scripts/build-metadata.mjs`) that strips embeddings and extracts only relational schema metadata into a fast local SQLite catalog (`data/fusion-meta.sqlite`). |
| **OFJDBC** (`krokozyab/ofjdbc`) | **MIT** | Kotlin JDBC driver (BI Publisher SOAP) | Its bundled `metadatadb/metadata.db` (1 MB) caches only 29,315 table names and 6,684 columns with **0 foreign keys**. `WsdlDatabaseMetaData.kt` queries live `ALL_CONSTRAINTS` (`constraint_type = 'R'`), which requires live Fusion credentials and misses logical relationships not enforced as DB constraints. `SecuredViewMappings.kt` provides 11 useful HCM base-table → secured-view mappings. | **Reuse MIT `SecuredViewMappings` reference** (displayed explicitly as optional HCM Secured View hints, never as foreign keys) and architectural lessons. Do not add JVM/JDBC runtime dependencies. |
| **Oracle Official Documentation** (`docs.oracle.com/en/cloud/saas/`) | **Oracle Terms of Use** (public reference documentation) | Official Oracle Fusion Cloud 26D OEDM HTML "Tables and Views" books across 7 pillars | **Gold-standard authoritative source for validated relationships:** covers **23,108+ documented objects** across Financials (`oedmf`), SCM (`oedsc`), HCM (`oedmh`), Sales/Service (`oedms`), Projects (`oedpp`), Common Features (`oedma`), and Procurement (`oedmp`). Each table page explicitly documents **both outgoing and incoming Foreign Keys**, Primary Keys, and Indexes. Each view page documents the exact **Oracle View SQL Query**. | **Primary validated relationship source.** Index all 7 official OEDM table-of-contents catalogs, pre-seed core cross-pillar relationships, and fetch + cache validated FKs and View SQL live on-demand from `docs.oracle.com` into SQLite whenever any table or view is explored. |

## Strict Zero-Fabrication Policy

1. **Never guess or synthesize foreign keys** from column naming heuristics (e.g., matching `*_ID` names). In Oracle Fusion Cloud, identically named columns frequently belong to unrelated modules or require composite/context-specific joins.
2. **Every rendered edge carries explicit provenance:**
   - `Oracle OEDM FK`: Extracted directly from the official `Foreign Keys` section of `docs.oracle.com/en/cloud/saas/...` and matched deterministically to the referenced table's verified Primary Key column(s) from `FND_PRIMARY_KEYS` / OEDM Primary Key metadata.
   - `Oracle View Lineage`: Extracted directly from the `FROM` / `JOIN` clauses of the official `Query` SQL published on Oracle's OEDM documentation page for that view.
3. **Transparent handling of unresolved/undocumented objects:** If a table has no documented foreign keys in Oracle OEDM or is not published in the public OEDM books (e.g., internal staging/interface tables), the UI clearly states that no validated relationships are documented rather than fabricating links.

## Minimal Open-Source Stack

- **Runtime & Backend:** Node.js (`node:http` + built-in `node:sqlite` with FTS5 full-text search) - **zero** backend framework or native C++ database driver dependencies.
- **Frontend:** React + TypeScript + Vite + `@xyflow/react` (MIT) + `@dagrejs/dagre` (MIT) + `lucide-react` (ISC) + vanilla CSS design tokens.
