# FusionER

Interactive Entity-Relationship (ER) diagram explorer and Oracle SQL join builder for Oracle Fusion Cloud tables and views.

FusionER lets Oracle Fusion developers, BI Publisher report authors, and functional consultants search across **27,878 tables and views** (**1,157,777 columns**), explore primary keys and column comments, visualize relationships on an interactive canvas, and generate clean Oracle SQL queries in both modern ANSI syntax and traditional Oracle `(+)` syntax.

---

## Key Features

- **Full Oracle Fusion Cloud Catalog:** Search 21,845 tables and 6,033 views across Financials, HCM, SCM, Procurement, Projects, Sales & Service, Common Features, and industry modules.
- **Search by Table, View, or Column Name:** Find objects by name, description, module (`AP`, `PO`, `GL`, `FA`, `PER`, `HZ`, `XLA`, `DOO`, `PJF`, etc.), pillar, or by typing a column name (such as `INVOICE_ID` or `PERSON_ID`).
- **Transparent Relationship Layers (No Hidden Guesswork):**
  - **Official Oracle 26D OEDM Foreign Keys (solid lines):** Verified directly from `docs.oracle.com/en/cloud/saas/`. Core hub tables are pre-seeded, and any other documented table or view is fetched and cached automatically in SQLite the first time you inspect it.
  - **Oracle View SQL Joins (dashed teal lines):** Extracted from plain join conditions written by Oracle inside its official view `Query` SQL.
  - **Same-Module & Core Master PK Matches (dashed amber lines, toggleable):** Follows the strict MIT `ofjdbc` matching rules so HCM (`PER_ALL_PEOPLE_F` <-> `PER_PERSONS`, `PER_ALL_ASSIGNMENTS_M` <-> `PER_JOBS_F`) and Subledger Accounting (`XLA_AE_LINES` <-> `XLA_AE_HEADERS` <-> `GL_CODE_COMBINATIONS`) connect cleanly. You can turn this layer on or off anytime with the **PK Links** button.
  - **Manual Custom Joins (dashed green lines):** Drag from any column dot on one card to a column dot on another card (or use **+ Custom Join** in the Relations tab) to link reporting views like `PER_EMPLOYEES_X` or custom joins directly into your diagram and SQL.
- **Interactive ER Canvas:**
  - Drag and rearrange cards freely; lines automatically flip to the closest left or right side.
  - Parallel foreign keys between the same two tables bundle into a single clean line with a count pill (toggleable under **View**).
  - Hover over any column row to see its Oracle data type, key badges (`Primary`, `Unique`, `Not null`, `Foreign Key`), module, and full Oracle comment.
  - Hover over any table or line to dim unrelated objects and animate the connected join path.
- **Oracle SQL Join Builder (in the left `SQL` tab):**
  - Switch between **New ANSI** (`INNER JOIN` / `LEFT OUTER JOIN ... ON`) and **Old Oracle `(+)`** (comma `FROM ... WHERE ... (+)`).
  - Override **INNER** vs **LEFT** per table join.
  - Pick exact columns for the `SELECT` clause with a searchable checkbox list.
  - Optional automatic `TRUNC(SYSDATE) BETWEEN EFFECTIVE_START_DATE AND EFFECTIVE_END_DATE` filter for date-effective `_F` tables (with `(+)` added automatically on outer joins).
- **Join Path Finder:** Find the shortest path (up to 4 hops) between any two tables or views and add the full join chain to the canvas in one click.
- **Exports & Themes:** Export your diagram as a 2x **PNG**, **SVG**, or **Oracle SQL (`.sql`)**, switch between Dark and Light mode, or use **Presentation Mode** for full-screen demos.

---

## How the App Works

FusionER uses a simple, lightweight local architecture with no heavy backend frameworks or external database servers:

1. **Local SQLite Catalog (`data/fusion-meta.sqlite`):**
   A single indexed SQLite database (around 230 MB) holding all 27,878 objects, 1,157,777 columns, primary keys, Oracle 26D documentation URLs, and relationships, powered by SQLite FTS5 full-text search.
2. **Pure Node.js API & Static Server (`server/index.mjs`):**
   Uses Node.js built-in `node:http` and `node:sqlite` (Node 22.5+ / Node 26). Serves search, table details, on-demand Oracle 26D OEDM syncing, shortest-path search, SQL join generation, and the built React frontend from one process.
3. **React + TypeScript Frontend (`src/`):**
   Built with Vite, React, `@xyflow/react`, `@dagrejs/dagre`, `html-to-image`, and `lucide-react`.

For a full source, accuracy, and license review of all reference projects, see [docs/SOURCE_EVALUATION.md](docs/SOURCE_EVALUATION.md).

---

## How to Use the App (Step by Step)

### 1. Start with a Preset or Empty Canvas
- When the app opens, it loads the **Accounts Payable & Suppliers** starter diagram so you can see connected tables right away.
- Open **Presets** in the top menu to switch between 9 ready-made diagrams:
  - Accounts Payable & Suppliers
  - Procure-to-Pay (PO & Receipts)
  - General Ledger & Journals (GL)
  - Receivables & Trading Community (AR/TCA)
  - Core HCM Worker & Assignments (PER/HR)
  - Subledger Accounting & GL (XLA/GL)
  - Fixed Assets (FA)
  - SCM Order Management (DOO)
  - Project Portfolio & Billing (PJF/PJB)
- To start fresh, click **File -> New blank canvas** (or the trash icon in the toolbar).

### 2. Search and Add Tables or Views
- Click the **Catalog** tab in the left sidebar (or press `/` or `Ctrl+K`).
- Type part of a table or view name (for example `FA_DISTRIBUTION` or `PER_ALL_PEOPLE`).
- Switch to **By Column** to find every table containing a specific column (such as `INVOICE_ID` or `ASSET_ID`).
- Narrow results using **All / Tables / Views**, **Pillar**, **Module**, or check **Linked** to show only objects with relationships.
- Click a result or its **+** button to place it on the canvas.

### 3. Expand Related Tables
- Hover over any table card on the canvas to reveal three buttons in its top-right corner:
  - **Pencil:** Opens that table in the left **Tables** tab.
  - **Branch icon:** Fetches verified relationships and adds up to 5 related parent/child tables onto the canvas.
  - **Three dots (`...`):** Show all columns on that card, open the official Oracle 26D documentation page, or remove the card.
- To choose specific neighbors one by one, select a table, open the **Relations** tab on the left, scroll to **Discover Related Tables**, and click **+** next to any table you want.

### 4. Inspect Columns and Descriptions
- **Quick hover:** Move your mouse over any column row on a card to see its data type, key tags, module, and Oracle description.
- **Full list:** Open the table's accordion in the left **Tables** tab. Filter columns, click **...** on any column row to view its comment, or expand **Comment & Docs** to see the table description, Oracle 26D documentation link, HCM secured view hint (when applicable), or View SQL (for views).
- **Card column view:** By default, cards show primary keys and active join columns so wide tables stay compact. Click **+N columns** at the bottom of a card (or the Columns icon in the top toolbar) to view all columns.

### 5. View Relationships or Add Custom Joins
- Hover over any table or line to highlight connected tables and animate the join lines.
- Click any line (or its `1` / `n` / `N FKs` badge) to inspect its column mapping and provenance in the **Relations** tab.
- Click **PK Links** in the toolbar to toggle same-module/core primary key matches on or off.
- **Add a manual Custom Join (for views or custom links):**
  - Hover over a column row on a card, grab its blue dot, and drag it onto a column dot on another table or view card.
  - Or open the **Relations** tab, click **+ Custom Join**, pick both objects and columns, and click **Add Join**.
  - Custom joins appear in dashed green and can be deleted from the **Relations** tab.

### 6. Find How Two Tables Connect (Join Path)
- Click **Join Path** in the toolbar.
- Enter a starting table or view (for example `FA_DISTRIBUTION_HISTORY`) and a target table or view (for example `PER_EMPLOYEES_X`).
- Click **Find Shortest Path** to discover the join chain (up to 4 hops) and click **Add Path to ER Diagram** to place all tables in the path onto the canvas.

### 7. Build and Copy Oracle SQL
- Open the **SQL** tab in the left sidebar (you can drag the sidebar border wider if you want more room).
- Pick **New ANSI** or **Old Oracle `(+)`** syntax.
- Pick **All INNER** or **All LEFT**, and toggle the **SYSDATE** checkbox for `_F` date-effective tables.
- Open the **Joins** sub-tab to switch individual tables between **INNER** and **LEFT**.
- Open the **Fields** sub-tab to search and check the exact columns you want in your `SELECT` list (or click **Keys** / **Reset**).
- Switch back to **SQL Output** and click **Copy Oracle SQL** or **.sql** to download.

### 8. Arrange, Present, and Export
- Drag table cards anywhere on the canvas, or click the **LR** / **TB** layout icons in the toolbar to re-align automatically.
- Use the floating bar in the bottom-right corner to zoom, fit to screen, toggle the **Minimap**, or enter **Presentation Mode** (`Esc` to exit).
- Export the diagram as **PNG**, **SVG**, or **Oracle SQL (.sql)** from the **File** menu or by right-clicking the canvas.

---

## Local Setup

### Prerequisites
- **Node.js 22.5+** (tested on Node.js 26; uses built-in `node:sqlite` with no C++ compilation needed).
- **DuckDB CLI** (needed only once when running `npm run build:meta` to extract metadata from `metadata.db`).

### Step 1: Clone and install dependencies
```bash
git clone https://github.com/pvsairam/FusionER.git
cd FusionER
npm install
```

### Step 2: Prepare the local metadata catalog (`data/fusion-meta.sqlite`)
Because `metadata.db` (920 MB) and the built `data/fusion-meta.sqlite` (230 MB) exceed GitHub's 100 MB file limit, they are excluded from Git and generated locally once:

1. Download the Oracle Fusion metadata DuckDB file into `.cache/ofrag_metadata.db`:
   ```bash
   mkdir -p .cache
   curl -L "https://github.com/krokozyab/ofrag/releases/download/Windows/metadata.db" -o .cache/ofrag_metadata.db
   ```
2. Make sure `duckdb` CLI is installed (on Linux/macOS install via package manager or from `https://github.com/duckdb/duckdb/releases`; on Windows place `duckdb.exe` in `.cache/duckdb/duckdb.exe` or on your `PATH`).
3. Build the compact SQLite catalog, seed official Oracle 26D OEDM relationships, and generate `ofjdbc`-rule PK matches:
   ```bash
   npm run build:meta
   npm run seed:oedm
   npm run build:pk
   ```

### Step 3: Build and run
```bash
npm run build
npm run server
```
Open `http://127.0.0.1:3001` in your browser.

For frontend development with hot reload, run `npm run server` in one terminal and `npm run dev` in another (`http://localhost:5173`).

---

## Deployment Guide

FusionER runs as a single Node.js process that serves both the API (`/api/*`) and the compiled static UI (`dist/`).

### Option A: Linux VPS / Cloud VM (Ubuntu, EC2, OCI Compute, DigitalOcean)
1. Install Node.js 22+ and DuckDB CLI on the server.
2. Clone the repository and build the metadata database and frontend:
   ```bash
   git clone https://github.com/pvsairam/FusionER.git
   cd FusionER
   npm install
   mkdir -p .cache
   curl -L "https://github.com/krokozyab/ofrag/releases/download/Windows/metadata.db" -o .cache/ofrag_metadata.db
   npm run build:meta
   npm run seed:oedm
   npm run build:pk
   rm -rf .cache   # frees ~1 GB once data/fusion-meta.sqlite is built
   npm run build
   ```
3. Start the server (optionally set `PORT` and `HOST`, or put Nginx/Caddy in front for HTTPS):
   ```bash
   PORT=3001 node server/index.mjs
   ```
   To keep it running across reboots, run it under `systemd` or `pm2`:
   ```bash
   pm2 start server/index.mjs --name fusion-er
   pm2 save
   ```
4. Note: Because live on-demand Oracle 26D OEDM syncing writes newly fetched relationships into `data/fusion-meta.sqlite`, make sure the `data/` directory is writable and persisted on disk.

### Option B: Docker / Container Platforms (Railway, Render, Fly.io, OCI Container Instances)
1. Mount a persistent volume at `/app/data` (at least 500 MB free) containing your pre-built `fusion-meta.sqlite` (or generate it during image build / startup).
2. Example `Dockerfile`:
   ```dockerfile
   FROM node:22-slim
   WORKDIR /app
   COPY package*.json ./
   RUN npm ci
   COPY . .
   RUN npm run build
   ENV PORT=3001
   EXPOSE 3001
   CMD ["node", "server/index.mjs"]
   ```
3. In `server/index.mjs`, bind to `0.0.0.0` by setting `HOST=0.0.0.0` in your container environment so external traffic reaches the container port.

---

## Credits & Licensing

This project builds on open standards, public documentation, and open-source libraries. Full license audit details are in [docs/SOURCE_EVALUATION.md](docs/SOURCE_EVALUATION.md).

- **Oracle Corporation (`docs.oracle.com/en/cloud/saas/`):** Official Oracle Fusion Cloud 26D Tables and Views (OEDM) documentation is the primary authoritative source for foreign keys, view SQL queries, and documentation links.
- **Sergey Rudenko / OFJDBC (`github.com/krokozyab/ofjdbc`, MIT License):** Credit for the Oracle Fusion relationship discovery methodology (`INF_` view-derived join rules, `NAM_` same-module primary key rules, polymorphic `XLA_AE_LINES` exceptions) and the HCM `SecuredViewMappings` reference list.
- **Sergey Rudenko / OFRAG (`github.com/krokozyab/ofrag`):** Reference metadata database format (`metadata.db`) used locally by the user via our ETL script. The proprietary `ofmcp` binary and `metadata.db` file are not redistributed in this repository.
- **Azimutt (`github.com/azimuttapp/azimutt`, MIT License):** Inspiration for large-schema ER exploration workflows (search-first discovery, keys-first compact cards, incremental relation expansion).
- **drawDB (`github.com/drawdb-io/drawdb`, AGPL-3.0):** UI/UX layout inspiration only (two-tier menubar/toolbar, left tabbed accordion sidebar, cardinality circles, field hover popovers). FusionER is a clean-room MIT implementation; no code from drawDB was copied or reused.
- **Open-Source Libraries:**
  - [React](https://react.dev/) & [Vite](https://vite.dev/) (MIT)
  - [React Flow (`@xyflow/react`)](https://reactflow.dev/) (MIT)
  - [Dagre (`@dagrejs/dagre`)](https://github.com/dagrejs/dagre) (MIT)
  - [html-to-image](https://github.com/bubkoo/html-to-image) (MIT)
  - [Lucide Icons](https://lucide.dev/) (ISC)
  - [DuckDB](https://duckdb.org/) (MIT, used locally for one-time ETL extraction)

FusionER source code in this repository is licensed under the [MIT License](LICENSE).
