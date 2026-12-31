# 📘 SK8Lytz App Master Reference

This is the Canonical Source of Truth. This document must be consulted before making architectural assumptions or database modifications.

---

## 📖 0. Official Nomenclature Dictionary

### Canonical Nomenclature Dictionary
| UI Tab Label (Found) | Tab Content DOM ID | Canonical Name (Mandated) | Associated JS Modules |
| --- | --- | --- | --- |
| 📊 STOCKPILEZ | `stockpilez-tab` | **STOCKPILEZ** | `inventory-module.js`, `bom-module.js` |
| 🏭 MAKERZ | `makerz-tab` | **MAKERZ** | `production-module.js`, `barcodz-module.js` |
| 📦 FULFILLZ | `fulfillz-tab` | **FULFILLZ** | `packerz-module.js`, `print-module.js`, `labelz-module.js` |
| 🛒 REVENUEZ | `revenuez-tab` | **REVENUEZ** | `sales-module.js`, `ceo-module.js` |
| 👥 SOCIALZ | `socialz-tab` | **SOCIALZ** | `socialz-module.js` |
| ⚡ NEXUZ | `nexuz-tab` | **NEXUZ** | `system-tools-module.js`, `task-engine.js` |

> **Corrected 2026-07-17:** the previous "DOM ID (Legacy)" values in this table
> (`invhub-tab`, `prodhub-tab`, `fulfillzhub-tab`, `salezhub-tab`, `socialzhub-tab`,
> `synchub-tab`) did not exist anywhere in the codebase — verified via exhaustive
> repo-wide grep. Corrected to the real live tab-content ids above. See
> [docs/plans/feat-nomenclature-registry-1.md](../docs/plans/feat-nomenclature-registry-1.md) §0.1.
>
> Pane-level (L2), function-level (L3), and delegator-token legacy aliases, plus the
> rename-forbidden and dynamic-id-allowlist rules, are maintained in the
> machine-authoritative [tools/nomenclature-registry.json](nomenclature-registry.json)
> and its generated human-readable view,
> [docs/nomenclature_dictionary.md](../docs/nomenclature_dictionary.md). This table
> intentionally stays scoped to the 6 top-level hub tabs only — do not hand-restate
> pane/function/token aliases here (ADR decision D1).

### Architectural Hierarchy Blueprint (IMMUTABLE)
> **CRITICAL DIRECTIVE:** The following Mermaid topology is the mathematically isolated, canonical map of the entire Neogleamz ecosystem. EVERY SINGLE actionable modal, toggle, or UI flow must be explicitly mapped here. If you are tasked with creating, moving, or deleting a UI element, you MUST update this dictionary.

```mermaid
graph LR
    classDef sharedSop fill:#3b82f6,color:#fff,stroke:#2563eb;
    classDef sharedArchive fill:#f97316,color:#fff,stroke:#ea580c;
    classDef sharedPaper fill:#a855f7,color:#fff,stroke:#9333ea;
    classDef sharedPrint fill:#10b981,color:#fff,stroke:#059669;
    classDef sharedEstimator fill:#eab308,color:#000,stroke:#ca8a04;

    subgraph Global [Global Header Triggers]
        TipzModal[TIPZ Modal<br>Btn: 💡 TIPZ]
        TaskzModal[TASKZ Modal<br>Btn: 🎯 TASKZ] -.-> TaskzBoardActions[Kanban & Task Actions<br>Btns: Create, Archive, Status...]
        LiveSyncStatus[Live Sync Status Label<br>DOM: liveSyncStatus<br>Non-interactive: Live / reconnecting / offline / error / loadError]
    end
    
    subgraph H1 [STOCKPILEZ HUB Architecture]
        Stockpilez[STOCKPILEZ Hub<br>DOM: stockpilez-tab] -.-> SP_Inventory[STOCKZ Pane<br>DOM: paneInventory]
        Stockpilez -.-> SP_Pipeline[DATAZ Pane<br>DOM: panePipeline]
        Stockpilez -.-> SP_Simple[EDITZ Pane<br>DOM: paneSimple]
        
        SP_Inventory --> SnapshotManagerModal[Snapshot Manager Modal<br>Btn: 🗂️ SNAPSHOTS]
        SP_Inventory --> InventoryAuditConsoleModal[Inventory Audit & Planning Console Modal<br>Btn: 📦 CYCLE COUNTS]
        SP_Inventory --> VelocityzModal[Map Unknown SKU Modal<br>Btn: ⏳ VELOCITYZ]
        SP_Inventory --> GlobalLeadModal[Global Lead Editor Modal<br>Btn: ✏️ EDIT GLOBAL LEAD]
        SP_Inventory --> LowStockzReport[Low Stockz Report Trigger<br>Btn: 📉 LOW STOCKZ REPORT]
        SP_Inventory --> ResetStockLevels[Reset Stock Levels Trigger<br>Btn: ⚠️ RESET STOCK LEVELS]
        
        SP_Simple --> EditzAutoFill[Auto-Fill Ledger Action<br>Btn: Auto-Fill Ledger]
        SP_Simple --> EditzBulkModal[EDITZ BULK STAGING Modal<br>Btn: Bulk Edit]
        SP_Simple --> EditzAddRow[Add Manual Row Action<br>Btn: + Add Row]
    end
    
    subgraph H2 [MAKERZ HUB Architecture]
        Makerz[MAKERZ Hub<br>DOM: makerz-tab] -.-> MK_Builder[RECIPEZ Pane<br>DOM: paneProdBuilder]
        Makerz -.-> MK_Control[BATCHEZ Pane<br>DOM: paneProdControl]
        Makerz -.-> MK_Print[LAYERZ Pane<br>DOM: paneProdPrint]
        
        MK_Builder --> RecipeModal[Recipe Action Modal<br>DOM: recipeActionModal<br>Btn: + CREATE]
        MK_Builder --> RecipeDeleteBtn["Delete Recipe<br>Btn: Delete Recipe (opens Recipe Action Modal in delete mode)"]
        RecipeDeleteBtn --> RecipeDeleteConfirm["Confirm delete<br>Btn: Delete (recipeModalConfirmBtn) / Cancel<br>Refused if the recipe has sales history: message shown, modal stays open"]
        MK_Builder --> RecipeManagerModal[RECIPE MANAGER STAGING Modal<br>Btn: 🛠️ MANAGER]
        MK_Builder --> BulkAddModal[Bulk Add Modal<br>Btn: BULK ADD]
        MK_Builder --> RecipeAddPart[Add BOM Part Action<br>Btn: Add Part]
        MK_Builder --> RecipeSearchFilter[Live Recipe Search Filter<br>Input: 🔍 Search recipes...]
        MK_Builder --> RecipeFixPredictions[Apply All Suggestions Action<br>Btn: FIX ALL PREDICTIONS]
        MK_Builder --> RecipeCommitFixes[Commit Manager Fixes Action<br>Btn: COMMIT FIXES]
        
        MK_Control --> NewWOModal[Start Production Batch Modal<br>Btn: + CreateBatch]
        MK_Control --> MultiBatchModal[🌍 SHARED: Batch Estimator Modal<br>Btn: + BatchOrder]
        MK_Control --> SOPMasterModal_Prod[🌍 SHARED: SOP Editor Modal<br>Btn: BATCHEZ SOP EDITOR]
        MK_Control --> DraftScrapModal[Draft Scrap Modal<br>Btn: Update Scrap Tally]
        MK_Control --> ArchiveExplorerModal_Bat[🌍 SHARED: Archive Explorer Modal<br>Btn: 🗄️ Archives]
        MK_Control --> BatchezPrintSOP[🌍 SHARED: Print SOP Modal<br>Btn: 🖨️ Print SOP]
        MK_Control --> BatchezPickList[Pick List Print Configuration<br>Btn: 🖨️ Print List]
        MK_Control --> BatchezSOPEditorModal[🌍 SHARED: SOP Editor Modal<br>Btn: 🔒 EDIT]
        MK_Control --> BatchezDeleteWO[Delete Work Order Action<br>Btn: DELETE]
        MK_Control --> BatchezStatusActions[Workflow Status Advance Actions<br>Btns: Queued, Picking, Production, Finalize]
        MK_Control --> BatchezSaveInline[Save SOP Changes Action<br>Btn: Save Changes to Cloud]
        MK_Control --> BatchezStageItem[Stage Batch Item Action<br>Btn: + Add]
        MK_Control --> BatchezValidateCreate[Validate & Create WO Action<br>Btn: Verify Inventory & Create]
        MK_Control --> BatchezGenProjection[Generate Projection Action<br>Btn: Generate Master Projection]
        MK_Control --> BatchezPrintReport[Print Batch Report Action<br>Btn: Print Report]
        MK_Control --> BatchezSaveBlueprint[Save Master SOP Action<br>Btn: SAVE MASTER BLUEPRINT]
        MK_Control --> BatchezClearArchive[Delete All Archives Action<br>Btn: Clear Archive]
        
        MK_Print --> ManualPrintModal[Manual Print Modal<br>Btn: + PRINTBATCH]
        MK_Print --> MultiBatchModal_3d[🌍 SHARED: Batch Estimator Modal<br>Btn: + BatchOrder]
        MK_Print --> SOPMasterModal_Print[🌍 SHARED: SOP Editor Modal<br>Btn: LAYERZ SOP EDITOR]
        MK_Print --> ArchiveExplorerModal_Lay[🌍 SHARED: Archive Explorer Modal<br>Btn: 🗄️ Archives]
        MK_Print --> LayerzSOPEditorModal[🌍 SHARED: SOP Editor Modal<br>Btn: 🔒 EDIT]
        MK_Print --> LayerzPrintSOPModal[🌍 SHARED: Print SOP Modal<br>Btn: 🖨️ PRINT]
        MK_Print --> LayerzDeletePrint[Delete Print Job Action<br>Btn: DELETE]
        MK_Print --> LayerzStatusActions[Workflow Status Advance Actions<br>Btns: Queued, Printing, Cleaned, Finalize]
        MK_Print --> LayerzRecordYield[Record Run Yield Action<br>Btn: Record Yield & Stop Timer]
        MK_Print --> LayerzFinalizePrint[Submit Finalize Print Action<br>Btn: Complete & Log]
    end
    
    subgraph H3 [FULFILLZ HUB Architecture]
        Fulfillz[FULFILLZ Hub<br>DOM: fulfillz-tab] -.-> FZ_Packerz[PACKERZ Pane<br>DOM: paneFulfillzPackerz]
        Fulfillz -.-> FZ_Barcodz[BARCODZ Pane<br>DOM: paneFulfillzBarcodz]
        Fulfillz -.-> FZ_Labelz[LABELZ Pane<br>DOM: paneFulfillzLabelz]
        
        FZ_Packerz --> SOPMasterModal_Pack[🌍 SHARED: SOP Editor Modal<br>Btn: PACKERZ SOP EDITOR]
        FZ_Packerz --> PackerzArchiveModal[🌍 SHARED: Archive Explorer Modal<br>Btn: 🗄️ Archives]
        FZ_Packerz --> PackerzPrintSOP[🌍 SHARED: Print SOP Modal<br>Btn: Print SOP]
        FZ_Packerz --> PackerzEditSOP[🌍 SHARED: SOP Editor Modal<br>Btn: EDIT]
        FZ_Packerz --> PackerzSignoffQA[Signoff QA Action<br>Btn: COMPLETE QA CHECKS]
        FZ_Packerz --> PackerzViewPDF[View PDF Media Action<br>Btn: 📄 View PDF]
        BatchezSOPEditorModal --> SopMediaLibBtn[SOP Editor Toolbar Library Button<br>Btn: 📎 Library<br>token: click_openSOPMediaLibrary]
        LayerzSOPEditorModal --> SopMediaLibBtn
        SOPMasterModal_Pack --> SopMediaLibBtn
        PackerzEditSOP --> SopMediaLibBtn
        SopMediaLibBtn --> SopMediaPickerModal[🌍 SHARED: SOP Media Library Modal<br>DOM: sopMediaPickerModal<br>Btns: NEW FOLDER, UPLOAD, Close (red)]
        FZ_Packerz --> PackerzPlayVideo[Play Video Media Action<br>Btn: 🎥 Play Video]
        
        FZ_Barcodz --> PaperSettingsModal_Bar[🌍 SHARED: Paper Profile Modal<br>Btn: ⚙️ PAPER SETTINGS]
        FZ_Barcodz --> PrintBatchModal_Bar[🌍 SHARED: Execute Batch Print<br>Btn: 🖨️ PRINT BATCH]
        
        FZ_Labelz --> CreateLabelModal[Create Label Modal<br>Btn: + NEW LABEL]
        FZ_Labelz --> PaperSettingsModal_Lab[🌍 SHARED: Paper Profile Modal<br>Btn: ⚙️ PAPER SETTINGS]
        FZ_Labelz --> PrintBatchModal_Lab[🌍 SHARED: Execute Batch Print<br>Btn: 🖨️ PRINT BATCH]
        FZ_Labelz --> LabelDesignerToolbar[Designer Canvas Actions<br>Btns: Text, Image, Shape, Undo, Save...]
    end
    
    subgraph H4 [REVENUEZ HUB Architecture]
        Revenuez[REVENUEZ Hub<br>DOM: revenuez-tab] -.-> RV_Bridge[ORDERZ Pane<br>DOM: paneSalezBridge]
        Revenuez -.-> RV_Analyticz[STATZ Pane<br>DOM: paneSalezAnalyticz]
        Revenuez -.-> RV_Commandz[SIMULATORZ Pane<br>DOM: paneSalezCommandz]
        
        RV_Bridge -->|"Btn: ACTUAL NET"| ProfitForensiczModal
        RV_Bridge --> MathSimulatorModal[Sandbox Math Simulator Modal<br>Btn: SANDBOX NET]
        RV_Analyticz --> ProfitForensiczModal[PROFIT FORENSICZ Modal<br>DOM: profitForensiczModal<br>Trigger: STATZ hub KPI rows + STATZ pane KPI cards + ORDERZ ACTUAL NET button]
        Revenuez --> ProfitForensiczModal
        RV_Analyticz --> StatzCompactWalk["Profit Bridge card + monthly chart (STATZ pane)<br>DOM: statzCompactWalk, trendsChart, trendsChartTitle<br>Rows: 8 buttons class pf-cwrow (click_openProfitForensicz, data-pf-focus)<br>Month bar click opens the dialog on that month"]
        StatzCompactWalk --> ProfitForensiczModal
        ProfitForensiczModal --> PF_OrderXray[ORDER X-RAY Drawer<br>Trigger: Order Ledger row]
        PF_OrderXray --> PF_LabelCost["Label cost entry (ORDER X-RAY section)<br>DOM: pfLabelAmount, pfLabelSaveBtn, pfLabelNoneBtn<br>Btns: Save label cost, No label was needed<br>Writes sales_ledger.actual_shipping_cost + postage_source (manual / not_required)"]
        PF_OrderXray --> PF_FeeBadges["Fee and refunded-tax basis badges (ORDER X-RAY lines)<br>Values: Actual, Channel report, Estimated, Exact<br>Read-only labels from engineParts.feeBasis / taxRefundBasis"]
        ProfitForensiczModal --> PF_ExportCsv["Export CSV Action<br>Btn: Export CSV (rendered since 2026-12-23; PF_EXPORT_ENABLED = true)"]
        ProfitForensiczModal --> PF_PrintPnl["Print P&L Action<br>Btn: Print P&L"]
        ProfitForensiczModal --> PF_SearchFilters["Search filters help<br>DOM: pfSearch + Search filters cheat sheet (details)"]
        ProfitForensiczModal --> PF_CustomRange["Custom date range panel<br>DOM: pfRangeFrom, pfRangeTo, pfRangeApplyBtn<br>Btn: Apply range"]
        ProfitForensiczModal --> PF_ComparePeriods["COMPARE PERIODS panel<br>DOM: pfComparePanel, pfCompareOpenBtn, pfCompareCloseBtn<br>Btns: Compare periods (opens and closes), Previous period, Same period last year, Close<br>Compares this period with the previous period or the same period last year (search, flags and group kept, only the dates move); reads the in-memory journal; no database write<br>States: Loading, Error, Empty, Unavailable notice, Success"]
        ProfitForensiczModal --> PF_SavedViews["SAVED VIEWS panel<br>DOM: pfViewsPanel, pfViewsOpenBtn, pfViewsCloseBtn, pfViewName, pfViewSaveBtn, pfViewsList (Apply and Delete per view)<br>Btns: Saved views (opens and closes), Save view, Apply, Delete, Close<br>Remembers the date range, search, flag, sort, group-by and lens under a name; stored only in this browser (sk8lytz_forensicz_views_v1); a drill-in row is not saved; applied only by Apply, never on open; no database write<br>States: Error, Empty, Success (Loading does not apply: the browser read is instant)"]
        ProfitForensiczModal --> PF_Pivot["GROUP BY pivot panel<br>DOM: pfTplPivotRow<br>Btns: group-by choices and row drill-in<br>State group label for orders without a stored state: Unknown"]
        PF_Pivot --> PF_TaxByState["TAX BY STATE panel<br>DOM: pfTaxPanel, pfTaxOpenBtn, pfTaxCloseBtn<br>Btns: Tax by state (opens and closes), Close, Try again (shared Retry)<br>Reads the stored ship-to state (sales_orders.ship_state) through a state-only read; no database write<br>States: Loading, Error, Empty, Success"]
        PF_OrderXray --> MathSimulatorModal
        Revenuez -.-> HubLabelNote["STATZ hub passive line LABEL COSTS<br>DOM: statStatzLabelRow / statStatzLabelNote<br>Read-only: newest order with a label cost + shipped orders since without one"]
        
        RV_Commandz --> CeoAddModal[CEO Terminal Modal<br>Btn: +PRODUCT ANALYSIS]
        RV_Commandz --> LtvModal[Cohort Intelligence Modal<br>Btn: LTV]
    end
    
    subgraph H5 [SOCIALZ HUB Architecture]
        Socialz[SOCIALZ Hub<br>DOM: socialz-tab] -.-> SZ_Roster[ROSTER Pane<br>DOM: paneSocialzRoster]
        
        SZ_Roster --> SkaterModal[Profile Information Modal<br>Btn: Open Skater]
        SZ_Roster --> AnalyticsDashboardModal[Analytics Dashboard Modal<br>Btn: 📊 Analytics]
        SZ_Roster --> RosterImport[Import Roster Action<br>Btn: Import]
        SZ_Roster --> RosterExport[Export Roster Action<br>Btn: Export]
        SZ_Roster --> RosterMigrateAvatars[Migrate Avatars Action<br>Btn: Migrate Avatars]
        SZ_Roster --> RosterAddSkater[Add Skater Action<br>Btn: Add Skater]
        SZ_Roster --> RosterViewToggles[View Toggles<br>Btns: Grid, Row, Sort...]
    end
    
    subgraph H6 [NEXUZ HUB Architecture]
        Nexuz[NEXUZ Hub<br>DOM: nexuz-tab] -.-> NX_Importz[IMPORTZ Pane<br>DOM: paneNexlImportz]
        Nexuz -.-> NX_Salez[SALEZ Pane<br>DOM: paneNexlSalez]
        Nexuz -.-> NX_Brainz[BRAINZ Pane<br>DOM: paneNexlBrainz]
        
        NX_Importz --> ParserConfigModal[Parser Config Modal<br>Btn: ⚙️ PARSER CONFIG]
        NX_Importz --> ParcelConfigModal[Parcel Config Modal<br>Btn: ⚙️ PARCEL CONFIG]
        NX_Importz --> ImportzOrder[Import Superbuy Orders<br>Btn: IMPORT ORDERs]
        NX_Importz --> ImportzOrderTest[Ingest Test Sandbox<br>Btn: INGEST TEST FILE]
        NX_Importz --> ImportzParcel[Import Superbuy Parcels<br>Btn: IMPORT PARCELs]
        NX_Importz --> ImportzParcelTest[Ingest Test Sandbox<br>Btn: INGEST TEST FILE]
        
        NX_Salez --> AliasModal[Alias Modal<br>Btn: + ADD NEW]
        NX_Salez --> SalezImportSales[Import Sales CSV<br>Btn: IMPORT SALEZ CSV]
        NX_Salez --> SalezImportSalesTest[Ingest Test Sandbox<br>Btn: INGEST TEST FILE]
        NX_Salez --> SalezBackfillSales[Backfill Sales Financials<br>Btn: BACKFILL]
        NX_Salez --> SalezGuide[Show Guide Alert<br>Btn: GUIDE]
        NX_Salez --> SalezImportBilling[Import Billing CSV<br>Btn: IMPORT BILLING CSV]
        NX_Salez --> SalezImportBillingTest[Ingest Test Sandbox<br>Btn: INGEST TEST FILE]
        NX_Salez --> SalezBackfillBilling[Backfill Billing Financials<br>Btn: BACKFILL]
        NX_Salez --> SalezChannelFees["CHANNEL FEES card<br>DOM: chFeeCard<br>Reads channel_fee_rates (admin only)<br>States: Loading, Error with Retry, Empty, Success"]
        SalezChannelFees --> SalezAddRate["Add rate<br>Btn: SAVE RATE (chFeeAddRateBtn)<br>Inserts one channel_fee_rates row (append-only)"]
        SalezChannelFees --> SalezRetryRates["Retry loading rates<br>Btn: RETRY (chFeeRetryBtn)"]
        
        NX_Brainz --> ScraperFoundryModal[Scraper Foundry Modal<br>Btn: 🚀 LAUNCH SCRAPER]
        NX_Brainz --> BrainzExport[Export DB Vault Backup<br>Btn: EXPORT BACKUP]
        BrainzExport --> BrainzExportMsg[Export reason line<br>DOM: exportBackupMsg]
        NX_Brainz --> BrainzImport[Import DB Vault Backup<br>Btn: IMPORT BACKUP FILE]
        NX_Brainz --> BrainzInspectTest[Inspect Test Backup<br>Btn: INSPECT TEST FILE]
        NX_Brainz --> BrainzRestore[Execute Live Restore<br>Btn: LIVE RESTORE]
        NX_Brainz --> BrainzExactCalc[Force DB Recalculation<br>Btn: EXACT CALC]
        NX_Brainz --> BrainzGuide[Show Guide Alert<br>Btn: READ GUIDE]
    end

    class SOPMasterModal_Prod,SOPMasterModal_Print,SOPMasterModal_Pack,BatchezSOPEditorModal,LayerzSOPEditorModal,PackerzEditSOP sharedSop;
    class ArchiveExplorerModal_Bat,ArchiveExplorerModal_Lay,PackerzArchiveModal sharedArchive;
    class PaperSettingsModal_Bar,PaperSettingsModal_Lab sharedPaper;
    class PrintBatchModal_Bar,PrintBatchModal_Lab,BatchezPrintSOP,LayerzPrintSOPModal,PackerzPrintSOP sharedPrint;
    class MultiBatchModal,MultiBatchModal_3d sharedEstimator;
```

---

## 🏛️ 1. Project Architecture (Vanilla JS)
* **Zero-Build Stack:** This application is entirely built on Vanilla HTML, CSS, and JS. There is NO Node.js build step, NO Webpack, and NO TypeScript.
* **Component Location:** There is no `src/` directory. All core JavaScript modules live directly in the Root Directory.
  * e.g., `inventory-module.js`, `ceo-module.js`, `production-module.js`, `sales-module.js`, etc.

### ESLint & Global Namespace Boundary
* **No-Undef Rule:** Because we use a `<script>` tag-based architecture, any functions or variables declared in the global scope of a `.js` file become implicitly available on the `window` object.
* **The Registration Mandate:** To maintain a strict boundary and prevent `no-undef` warnings, **ANY new cross-file global function or variable created must be manually registered in `eslint.config.mjs` under the `languageOptions.globals` object.** ESLint parses each file independently, so it requires this explicit dictionary to understand our architecture.
* **Inline Global Blocks:** For files that import or rely heavily on global functions but don't want to pollute `eslint.config.mjs`, you MUST declare a `/* global ... */` block at the absolute top of the specific `.js` file.
* **Zero-Warning Protocol:** ESLint warnings (unlike errors) DO NOT trigger a non-zero exit code during `npm test` or `/ship-it`. Therefore, you are strictly mandated to maintain a 0-warning output across the entire codebase to guarantee pristine CI/CD outputs.

### Dynamic Event Delegation
* **Global Interaction Controller**: Rather than inline DOM handlers (`onclick="..."`) scattered throughout the HTML, the application utilizes a centralized, native `system-event-delegator.js`.
* **Action Tokens**: All interactive elements MUST be tagged with native data attributes like `data-click`, `data-change`, or `data-input` containing specific string tokens (e.g., `data-click="closeModal"`).
* **Enter-key tokens (since 2026-12-24)**: `data-keydown` is handled by a `keydown` listener that ignores every key except Enter (and ignores IME composition) before logging. First token: `keydown_enter_triggerForceSync` on `#forceSyncInput` (NEXUZ → SALEZ → Webhooks Manager → ⚡ FORCE SYNC). The naming scanner knows the `keydown` event type. Second token: `keydown_enter_saveAliasBarcode` on the Alias Manager barcode box (NEXUZ → SALEZ → 🔗 SKU Alias Manager; passes the row's SAVE button so the same lock applies). Blur/focus tokens `blur_saveTipzInline` and `focus_tipzEditorHighlight` (with `data-id`) save a TIPZ tip on click-away and show its focus outline (`fix/hub-bug-fixes` Batch 1, 2026-12-25). DOMPurify keeps `data-*` attributes by default, so no allowlist change was needed.
* **The Intercept**: The delegator bounds to `document.body` and natively catches all bubbled interactions. It maps the `data-*` tokens directly to legacy functions within standard `switch()` matrices, providing maximum DOM performance and mitigating memory leaks.

### Sitewide Real-Time Synchronization (Zero-Cache Protocol)
* **Global Websocket Channel**: `system-realtime-sync.js` initializes a global Supabase Realtime channel (`neogleamz-global-sync`) listening to all exposed PostgreSQL tables for `INSERT`, `UPDATE`, and `DELETE` payloads.
* **Active Focus Guard (bounded)**: To prevent the UI from aggressively re-rendering while the user is actively typing, `queueRender()` defers renders while an `INPUT`/`TEXTAREA`/`SELECT` inside `.table-wrap, .task-list, .executive-pane, .te-flyout, .te-task-rows-wrapper, .task-item-content` has focus. Deferred renders flush on that element's `blur` (one `{ once: true }` listener on the focused element itself; re-armed if focus moves to another guarded field), on the next unfocused `queueRender()`, or after a **10 s hard cap** (`FOCUS_GUARD_CAP_MS`, owner decision). Full reloads (`loadData`) are exempt from the cap and wait until the user leaves the field. A forced flush re-renders the table and drops focus from the field.
* **In-Memory Caches**: Rather than triggering massive `fetch()` sweeps, real-time broadcasts inject or modify the targeted object directly inside the global state arrays (e.g., `taskEngineDB`, `productionDB`) before calling the contextual `render()` function. The table handler is the named function `handleChange(payload)`; the sales repaint list is the shared constant `SALES_REPAINT_FNS` (used by both the handler and the catch-up).
* **Live updates echo your own saves (2026-12-26 lesson)**: a row this session writes comes back through the channel too. Never repoint a selected object (for example `currentWO`) at the incoming copy without telling an own-save echo from another session's change: work-order step saves write the whole `wip_state` from `currentWO`, so swapping in the echo drops any step clicked between the save and its echo. Since `fix/hub-followups` batch 1 (2026-12-26) the selected order is refreshed by a **merge**, not a swap: `NeoRealtimeSync.reconcileSelected` (pure core in `system-realtime-sync.js`) starts from the incoming row, keeps any step key or order field with a pending local save (`window.neoWoTrack` / `window.neoWoPending`) until its own echo arrives (notes expire 15 s after settling or 60 s unsettled), and updates `currentWO` in place so it stays the same object as its list entry; the full list reload does the same. The four quick saves (step checkbox, check all in group, pause/resume, scrap draft) go through `window.neoWoSaveKeys`: one queue per work order, read the latest `wip_state`, change only their own keys, write, merge back. `advanceWO` only registers pending notes. **Print jobs use the same merge** since `fix/hub-followups-2` (2026-12-26): `NeoRealtimeSync.reconcileSelectedJob` (the same core keyed by `id`) with its own store `window.neoPrintPending` / `window.neoPrintTrack`; the print-queue UPDATE branch of `handleChange` merges into `currentPrintJob` in place, `refreshPrintQueue` merges the same way, and the five print writers (timer pause, start run, run pause, submit run, status advance) capture the job at click time and register pending notes before their first await. `reconcilePrintSelection()` (print-module.js, called before each queued print render) moves a selection that another session deleted or archived to the first active job, or hides the panel when none is left.
* **Channel lifecycle (fix/orderz-missing-latest-orders)**: `connect()` awaits `supabaseClient.auth.getSession()`, pushes the session token with `supabaseClient.realtime.setAuth(token)` **before** joining, logs only the token role (`[Realtime Sync] join token role: authenticated|anon|unknown`, never the token), then builds a NEW channel. `CHANNEL_ERROR` / `TIMED_OUT` / unexpected `CLOSED` schedule one reconnect timer with exponential backoff + equal jitter (1 s base, x2, 30 s cap, unlimited attempts; none while `navigator.onLine === false`). A reconnect is always `removeChannel` + new channel (never a second `.subscribe()`); stale callbacks from removed channels are ignored by a generation counter. All connect/teardown steps run through one serialized promise chain.
* **Auth listener (registered once)**: `onAuthStateChange` (deferred with `setTimeout(0)`): `SIGNED_IN` / `INITIAL_SESSION` / `TOKEN_REFRESHED` force a token push + resubscribe **only when the access token differs** from the one the channel joined with (auth-js re-emits `SIGNED_IN` with the same token on every tab refocus); `SIGNED_OUT` tears the channel down and hides the status label.
* **Catch-up (Realtime never replays missed events)**: one debounced scheduler (1.5 s trailing debounce, 10 s minimum gap, 30 s when the only reason is `orderz-open`, in-flight coalescing) is triggered by every `SUBSCRIBED`, `visibilitychange` to visible / `pageshow` (persisted), `online`, login, token refresh and opening ORDERZ (`showSalezPane('bridge')` calls `window.NeoRealtimeSync.requestCatchUp('orderz-open')`). Tier 1 (always): `window.refreshSalesLedger()` (sales-only); on change the `SALES_REPAINT_FNS` repaint through `queueRender` (PACKERZ `fetchUnfulfilledOrders` only when its queue is on screen). Tier 2 (only after the tab was hidden / offline / disconnected for 120 s or more, owner decision): `queueRender('loadData')` reloads everything else. A failed tier 1 keeps the stale rows on screen, turns the label red and retries with the same backoff. No periodic timer.
* **`window.refreshSalesLedger({ reason })`** (`neogleamz-engine.js`): requires `window.neoLedgerLoadedAt` (stamped by `loadData` together with `window.neoLedgerFingerprint`), reuses `window.fetchAllSalesLedgerRows`, re-hydrates `internal_recipe_name` from `window.uuidToNameMap`, and replaces `salesDB` **in place** only when `window.planLedgerReplace()` reports a change. It refuses an empty fetch while the cache is not empty (an anon / expired token makes RLS return zero rows with no error), resolves `{ ok:false }` on error without touching `salesDB`, and re-applies realtime events recorded in `window.neoLedgerRefresh.touched` during the fetch. It never repaints.
* **`window.NeoRealtimeSync`**: pure helpers `statusToAction`, `nextBackoffMs`, `createCatchUpScheduler`, `decodeJwtRole`, constants `INDICATOR_STATES` / `SALES_REPAINT_FNS`, plus `requestCatchUp(reason)` and `_debug()` (generation, lastStatus, attempt, indicator; no secrets). Tests: `tests/realtime-sync.test.js`, `tests/orderz-ledger-visibility.test.js`.
* **Window events (sales)**: `renderSalesTable()` dispatches `neogleamz:processed-sales` (detail: `{ rowCount, orderCount }` numbers only) right after it publishes `window.salesEngineTotals` / `window.processedSalesDB`; listeners must not retain row references because the array is sorted in place afterwards. `neogleamz-engine.js` repaints the STATZ/ORDERZ hub cards on it and `profit-forensicz-module.js` rebuilds its memoized journal and re-renders an open dialog. `closeMathSimulator()` dispatches `neogleamz:sandbox-closed` (no detail); PROFIT FORENSICZ uses it as a one-shot resume signal after "Open in Sandbox".
* **Live-sync hardening (2026-12-23, `fix/orderz-live-sync-followups`)**: `loadData()` returns `{ ok }` and dispatches `neogleamz:ledger-loaded` on success or `neogleamz:ledger-load-failed` (detail `{ reason: 'load-data' }`) on failure; the realtime module listens once and shows the fixed-text `loadError` state on `#liveSyncStatus` ("Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again.") until the next good load (precedence: error, then loadError, then Live). A failed `renderSalesTable()` keeps the last good table and prepends one fixed-text `div.empty-state[data-render-error="orderz"][role="status"]` notice in `#salesTableWrap` (cleared by the next good render; sort listeners are only replaced on success). Realtime task events map table names to cache keys via `TASK_CACHE_KEYS` (`task_comments`→`comments`, `task_activity`→`activity`; INSERT prepends; an id-less local activity row is adopted instead of duplicated). DELETE-miss refetches: task tables → `teFetchAllData`, `work_orders` → `loadData`. On SIGNED_OUT, `discardQueuedRenders()` clears queued renders, debounce timers, the focus watchdog and blur listener, resets catch-up/retry state and bumps `authEpoch`; `queueRender` and the error indicator are no-ops while signed out, and an in-flight catch-up that finishes after sign-out (or a re-login) is ignored. The debounced render path has the same try/catch as `runQueuedRender`.

### DOM Security & Injection (safeHTML)
* **The safeHTML Protocol**: All dynamically generated HTML strings injected via `.innerHTML`, `.insertAdjacentHTML()`, or iframe/window `document.write()` containing dynamic variables MUST be wrapped in `window.safeHTML(string)`. This relies on DOMPurify to strip away XSS vectors.
* **Inline Handlers Scrubbed**: `DOMPurify` will violently scrub all inline JavaScript execution attributes (`onclick`, `onchange`, `ondragstart`, etc.) from HTML strings.
* **The Solution**: When generating complex dynamic DOM elements (like lists or SOP groups), you MUST assign explicit CSS classes or `data-*` attributes within the template string. Immediately following the dynamic element injection, you MUST natively attach event handlers via `querySelectorAll` and `addEventListener()`. Relying on inline string execution will result in dead UI components.
* **safeHTML does not escape**: DOMPurify sanitizes markup but does not HTML-escape text, so database strings rendered as text must use `textContent` (or `<template>` clones), never string interpolation into `safeHTML`.
* **Stored rich text → `window.safeStoredHTML` first** (`neogleamz-engine.js`, since `fix/hub-followups` batch 1, 2026-12-26): rich text read from the database (TIPZ suggestions, SOP step text, QA / checklist lines, SOP archive rows) goes through `window.safeStoredHTML(html)` **before** it is embedded in a template; the whole template then goes through `window.safeHTML` as usual. It is an explicit allow-list (formatting, lists, colours, https links) that removes every delegator action token, inline handler, `contenteditable`, `tabindex`, `id`/`class`, frames, media and forms; it keeps https images (the zoom pair `data-click="click_openImage"` + equal `data-url` only) and pasted raster pictures (`data:image/png|jpeg|gif|webp;base64`, no token). Without DOMPurify it returns escaped text. `window.safeHTML` itself is unchanged (app templates need their tokens). The checklist line parsers (`parseProductionTelemetryLine`, PACKERZ `parseInlineMedia`) sanitize the raw line first, then quote-escape every marker value (`sopMarkerAttr` / `packerzMarkerAttr`) before it enters an attribute; media markers accept only addresses without quotes, spaces or angle brackets. Any kept attribute whose value contains `[` is dropped, so marker text can never be expanded from inside an attribute.
* **HTTPS-only URL Guard** (`neogleamz-engine.js`, after `safeHTML`): every user- or DB-supplied link opened or embedded goes through `window.parseSafeMediaUrl(raw)` (https only, host required, no embedded credentials; returns the normalized `URL.href` or `null`). Use `window.openSafeUrl(raw)` for new tabs (no feature string, pop-up-blocked toast on `null`, then `opener = null`) and `window.openSafeMedia(raw, renderType)` for the media viewer (`img`/`vid`/`iframe` whitelist). Refusals show "Blocked: link is not a secure (https) URL." Callers fail closed when the helpers are missing. Applied to `click_openPdf`/`openVideo`/`openImage`, PACKERZ `openMediaContext`/`openWindowBlank`, remote-capture `imageUrl`, and the `saveMasterSOP` pre-save check (`findUnsafeSOPAttachmentInput`). Rich-text image inserts are DOM-built, not `execCommand('insertHTML')`. Covered by `tests/url-scheme-guard.test.js`.

### Local State Caching Matrix
* **Synchronous Speed Priority**: `localStorage` is used exclusively for global toggles, persistent states, and zero-latency configs.
* **Storage Keys**:
  * `neogleamz_default_lead_time`: Sets the global fallback ROP lead time (in days) if a raw good does not have a unique one set.
  * `sk8lytz_forensicz_v1`: PROFIT FORENSICZ preferences `{ "v": 1, "lens": "gross|net|roc|unit|cogs", "sort": { "key": <ledger column>, "dir": "asc|desc" } }` (lens and sort only). Allowlist-validated on read inside try/catch; date range, search text, flags and the open X-Ray are never stored here; group-by, custom dates and the drill are also never stored here (a saved view keeps its own copy under the key below). Applying a saved view never writes this key.
  * `sk8lytz_forensicz_views_v1`: PROFIT FORENSICZ saved views `{ "v": 1, "views": [ { "name", "range", "from", "to", "q", "flag", "focus", "group", "lens", "sort": { "key", "dir" } } ] }`, at most 20, name at most 40 characters, same name (any capitals) replaces. Allowlist-validated on read inside try/catch (a damaged blob reads as empty and never touches the preference key); the drill (`gsel`) and panel open states are never stored; applied only by **Apply**, never on open; this browser only.
---

## 🎨 2. UI & Front-End Architecture Standards
The CSS system is hardcoded into the massive `index.html` style block using native CSS Variables.

### A. The Z-Index Authority Hierarchy
* **0-1**: Base DOM Elements
* **10**: Drag Resizers (`.h-resizer`, `.v-resizer`)
* **20**: Sticky Table Headers (`<th>`)
* **50**: Custom `.pane-header-bar`
* **500**: Custom Dropdown Panels (Multi-Select wrappers)
* **10000+**: `.modal-overlay` wrappers (Ensures Modals ALWAYS win over dropsdowns)
* **Top layer**: native `<dialog>.showModal()` elements (currently only `profitForensiczModal`) ignore `z-index` and render above every `.modal-overlay`, including the Sandbox (10010) and toasts (2000). Feedback inside such a dialog goes in an in-dialog `role="status"` region, never `showToast`.

### B. Global Action Button Matrix
Buttons follow a 3-intensity system (Muted, Standard/Ghost, Neon). Use the following semantic colors and intensity suffixes to maintain UI coherence:

**Color Semantics:**
* **🟢 Green**: Positive commits, saves, submits, creations.
* **🔴 Red**: Destructive actions, resets, closes, deletes.
* **🟠 Orange / Brand**: Inline properties, editing modes, and configuration tools.
* **🔵 Blue / Slate**: Neutral tools, nav, safe auxiliary tasks.

**The 3-Intensity Bordered System:**
* **Neon (`.btn-[color]-neon`)**: Highest priority. Solid vibrant background. Use for primary call-to-actions (e.g. `btn-green-neon` for "Save Profile").
* **Standard Ghost (`.btn-[color]`)**: Neutral priority. Translucent background with a corresponding solid outline border (e.g. `.btn-red` for "Delete"). NOTE: `.btn-ghost-[color]` classes (e.g. `.btn-ghost-red`) strictly govern color schemes but omit border mapping. To render properly, they MUST be paired with `.btn-ghost-base` in the HTML class array to draw the physical boundary box.
* **Muted Ghost (`.btn-[color]-muted`)**: Lowest priority. Translucent background with a lighter translucent outline border. Perfect for secondary cancel flows (e.g. `.btn-red-muted` for "Cancel").

* **Special Rules:** All async Database/API buttons MUST inject tactile loading via the global wrapper `executeWithButtonAction('btnId', 'SYNCING...', '✅ SAVED!', async () => { ... })`. Silent payloads are strictly forbidden.

### C. Executive Panes & Layout Geometry
* **Split-Panes:** All split interfaces MUST use `<div class="bom-layout">` separated by an `.h-resizer` that carries a `data-mousedown` delegator token (for example `data-mousedown="mousedown_initNeoSidebarResizer_event"`) with a matching `case` in `system-event-delegator.js`. Never an inline `onmousedown`: the CSP blocks inline handlers since 2026-12-24.
* **⚠️ Inline Resize Listener Pattern (Memory Safety):** When resize logic is injected via dynamic `<script>` blocks (e.g. inside `renderActivePrintJob`, `renderWOList`), `document.addEventListener('mousemove'/'mouseup')` MUST use **named function declarations**, never anonymous arrow functions. Anonymous functions cannot be passed to `removeEventListener`, causing compounding listener accumulation on every re-render. Canonical pattern:
  ```js
  function doXyzResize(e) { /* resize logic */ }
  function stopXyzResize() {
      isDragging = false;
      document.removeEventListener('mousemove', doXyzResize);
      document.removeEventListener('mouseup', stopXyzResize);
  }
  document.addEventListener('mousemove', doXyzResize);
  document.addEventListener('mouseup', stopXyzResize);
  ```
* **Pure Flex Fluid Headers:** Executive headers (`.pane-header-bar`) must be structured organically utilizing pure Flexbox. Titles (`.pane-header-title`) and action blocks (`.top-controls`) must naturally flow as standard flex items and are strictly forbidden from utilizing `position: absolute` or translation hacks. To mathematically prevent UI overlapping during horizontal squeeze, rigid containers containing buttons or text must enforce `min-width: max-content` boundries, forcing the flexible center wrappers to assume 100% of the flex-shrink burden cleanly. The header must expand vertically (`height: auto`) and wrap when content collides, ensuring perfect scaling dynamically at any view width.
* **No Spacers:** Do NOT use empty HTML `<div>` elements as visual spacers or layout controls. Unused blocks must be explicitly set to `display: none;`.

### J. Dynamic HTML Events (no inline handlers)
* **No `onclick=` exemption:** inline event handlers are forbidden everywhere, including dynamically injected HTML. Use `data-click` / `data-change` / `data-input` tokens with a matching `case` in `system-event-delegator.js` (CLAUDE.md DOM security rules; corrected per owner decision Q-N).
* **Dynamic content:** build rows with `<template>` clones, `createElement` and `textContent`; tokens must be static strings and attributes may only carry integer indices or allowlisted enum keys, never database text (see `profitForensiczModal` for the reference implementation).

### K. Modal Table Sorting & Data Matrix Standards
* **Data Matrix Layout:** For data-dense modals (e.g., `ltv-metrics-modal`), rely on `display: grid` with `grid-template-columns` utilizing `fr` units (e.g., `repeat(4, 1fr)`) to render KPI summary blocks efficiently across the top horizontal axis without relying on heavy flex constraints. Modal containers must expand horizontally via `max-width: 1000px; max-height: 90vh` to properly accommodate dense analytical tables.
* **Modal Sort Flags:** Unlike main Executive Panes that rely on global persistent configurations, Modal table headers MUST use locally isolated custom state sort flags (e.g., `window._ltvSortKey`, `window._ltvSortAsc`) triggered strictly by dedicated native data tokens (e.g., `data-ltvsort`). Overloading existing Pane tokens (like `data-ceosort`) risks cross-contaminating view states between the background and the overlay.
* **Cohort Intelligence Ledger:** The LTV Metrics Modal acts as a granular, order-level transaction ledger. It MUST NOT sum pseudo-returns, zero-intent orders (Warranty, Gifts, ignored rows) or purely physical exchanges (Exchange Replacements) into a customer's repeat trajectory. Additionally, the decrypted short PII hash reference (e.g., `[a3c9b1f]`) MUST be explicitly rendered and bound to bidirectional sorting logic (`data-ltvsort="pii"`) so operators can linearly align distinct purchases originating from the same anonymous client.

### D. Master Emojis & Item Archetypes
Consistently map these tokens globally across dropdowns, tables, and Hub cards:
* 📦 Retail Products
* ⚙️ Sub-Assemblies
* 🖨️ 3D Prints
* 🏷️ Custom Labelz
* 🔩 Raw Materials

### E. SOP Editor Standardization (Batchez, Layerz, Packerz)
* **Button Anchoring:** All command buttons ("SAVE", "EDIT", "PRINT") must anchor exclusively to the **top-right** of the header `.pane-header-actions`. Left-side is reserved strictly for breadcrumbs.
* **Unified Telemetry Parsing:** ALL checklist previews MUST utilize `parseProductionTelemetryLine` logic to process `# Headers`, `> Subtext`, `[INPUT]`, `[SCAN]`, `[IMG]`, `[BARCODE]`, and `[QR]`.
* **Multi-Select Panels:** Never use raw `<select multiple>`. Use absolute-positioned custom `.ms-panel` wrappers with checkboxes to maintain aesthetic continuity.
* **Direct File Uploads:** All file attachments natively route through `triggerSopDirectUpload()`. Files are safely uploaded to the Supabase `sop-media` bucket utilizing dynamic context paths (`sops/{sop_type}/{product_id}/{timestamp}_{filename}`) and their resulting public URLs are injected back into the checklist natively via `[IMG:url]` or `[MEDIA:url]` tokens.

### F. Explorer Memory & Immutability
* **Source-Aware Accounting:** Financial webhook data (Shopify, Parcels) is fundamentally Read-Only. Users cannot manually "type over" original ingested strings. Corrections must be derived algorithmically via engine transaction tags.
* **Mathematical Idempotency (Hub Cards):** All metrics requiring aggregate mathematical summation across the entire application (e.g., Total Orderz, Total Goods Cost) MUST execute a strict JavaScript `Set()` based deduplication pre-flight gate. Iterating raw arrays containing multi-item orders will trigger geometric inflation of cost values if physical Order IDs are not successfully isolated prior to calculation.
* **Archive Explorer:** All archived/deleted records must use the `.archive-card` expandable accordion. Hard-delete UI nodes must utilize `stopPropagation()` to shield them from misclicks.
* **Data Table Memory:** Header sorting events must explicitly hook into isolated, pane-specific configuration objects (e.g., `currentDatazSort` vs `currentEditzSort`) rather than shared global ones, preventing layout bleeding. They must hook into `window.saveSort('keyName', obj)` and initialize with `window.getSavedSort('keyName')` to persist unique, decoupled grid layouts horizontally across caching refreshes.
* **Version Bumping:** `system-version.js` (and the `?v=` cache-busters in `index.html`) are bumped automatically by `.githooks/pre-commit` step 3, but only when a browser-served path is staged (`index.html`, `qa-dashboard.html`, `assets/**`, top-level `tools/*.html`; logic in `scripts/precommit-version-scope.js`). Docs/ledger/tests-only commits skip the bump. Never bypass the hook with `--no-verify`.

### G. Modal Close Button Standard
* **Label:** the explicit word **Close** (a drawer or sub-panel may say `Close X-Ray`-style explicit text). NEVER "X", "✕" or "&times;". (Corrected per owner decision Q-N: CLAUDE.md wins over the previous `✕ CLOSE` rule.)
* **Style:** red and bordered, `class="btn-red"` (§2B: Red = destructive/close), with a minimum 48px tap zone (`min-height: 48px`).
* **Positioning:** header laid out with ordinary Flexbox (title and actions as flex items). No `position: absolute` or transform hacks for the close button.
* **Legacy:** older modals that still use `.modal-close-btn` (fixed `height: 32px`, uppercase) are migrated to the standard above when next edited.

### H. The Sandbox Preview Enforcer (`customCommitFn`)
* **The Rule:** Any CSV or JSON file uploaded that fundamentally modifies the core Ledgers (Salez, Orders, Parcels) MUST natively route through `openSandboxModal()`. 
* **The Architecture:** Raw data must *not* be de-duplicated or wiped by the parsing function beforehand. Let the Sandbox grid physically render all rows visually to the user.
* **The Commit Hook:** Execution logic and data deduplication must only occur inside the `customCommitFn` callback when the user clicks 'Upload & Sync'. This enforces explicit user consent before data hits the Supabase instance, preventing runaway blind overwrites.

### I. Scraper Foundry (Visual Extraction Engine)
* **Row Integrity Architecture:** The Scraper Foundry leverages a strict Two-Step Parent-Child bounding algorithm. 
* **Execution Constraint:** Global string queries (`document.querySelectorAll`) are forbidden for child fields to prevent cross-row layout corruption. The engine MUST identify the Parent Row wrapper first, count the rows, and then map all child elements *relative* to the specific instance of the outer wrapper. Missing DOM elements in anomalous rows will safely degrade to `""` rather than misaligning the underlying matrix array.

### I. WebRTC Scanner Layouts & iOS Compatibility
* **Dual-Card Architecture:** When building inline hardware camera scanners (like the Cycle Count engine), you must NEVER use abrasive full-screen blackout modals. You must deploy a responsive `flex-wrap` layout (`align-items: stretch`) where the Primary Form and the Scanner Card lock into a rigid side-by-side array natively.
* **Aspect Ratio Hardware Constraint (CRITICAL):** The actual live video feed (`#stockzAuditLocalReader`) MUST be structurally restrained using `aspect-ratio: 1/1; width: 100%` within the DOM Card. Even more importantly, the instantiation script `Html5Qrcode.start()` MUST explicitly declare the configuration `{ aspectRatio: 1.0 }`. Failure to pass this specific flag into the runtime engine will result in catastrophic, un-fixable extreme zooming defects on iOS Safari devices.
* **Mobile Viewport Optimization Guidelines (Fit to Screen):** To prevent vertical scrolling on tall mobile screens with active browser toolbars, the scanner frame container should be limited to `220px` square, `qrbox` to `180px`, input/button heights to `44px`, and layout gaps to `10px` or less.
* **iOS Viewport Auto-Zoom Prevention (CRITICAL):** To prevent standard iOS Safari from automatically zooming into the page on element focus, dropdowns (`<select>`) and numeric inputs (`<input>`) MUST enforce a `font-size` of exactly `16px` or larger.

### L. Hardened Layout Patterns (Zero-Trust)
* **The Stacking Pattern**: To eliminate `position: absolute` for layered UI (badges, overlays, buttons), use the project-standard `.grid-stack` architecture:
  ```css
  .grid-stack { display: grid; }
### Dynamic Event Delegation
* **Global Interaction Controller**: Rather than inline DOM handlers (`onclick="..."`) scattered throughout the HTML, the application utilizes a centralized, native `system-event-delegator.js`.
* **Action Tokens**: All interactive elements MUST be tagged with native data attributes like `data-click`, `data-change`, or `data-input` containing specific string tokens (e.g., `data-click="closeModal"`).
* **The Intercept**: The delegator bounds to `document.body` and natively catches all bubbled interactions. It maps the `data-*` tokens directly to legacy functions within standard `switch()` matrices, providing maximum DOM performance and mitigating memory leaks.

### Sitewide Real-Time Synchronization (Zero-Cache Protocol)
* **Global Websocket Channel**: `system-realtime-sync.js` initializes a global Supabase Realtime channel (`neogleamz-global-sync`) listening to all exposed PostgreSQL tables for `INSERT`, `UPDATE`, and `DELETE` payloads.
* **Active Focus Guard (bounded)**: To prevent the UI from aggressively re-rendering while the user is actively typing, `queueRender()` defers renders while an `INPUT`/`TEXTAREA`/`SELECT` inside `.table-wrap, .task-list, .executive-pane, .te-flyout, .te-task-rows-wrapper, .task-item-content` has focus. Deferred renders flush on that element's `blur` (one `{ once: true }` listener on the focused element itself; re-armed if focus moves to another guarded field), on the next unfocused `queueRender()`, or after a **10 s hard cap** (`FOCUS_GUARD_CAP_MS`, owner decision). Full reloads (`loadData`) are exempt from the cap and wait until the user leaves the field. A forced flush re-renders the table and drops focus from the field.
* **In-Memory Caches**: Rather than triggering massive `fetch()` sweeps, real-time broadcasts inject or modify the targeted object directly inside the global state arrays (e.g., `taskEngineDB`, `productionDB`) before calling the contextual `render()` function. The table handler is the named function `handleChange(payload)`; the sales repaint list is the shared constant `SALES_REPAINT_FNS` (used by both the handler and the catch-up).
* **Channel lifecycle (fix/orderz-missing-latest-orders)**: `connect()` awaits `supabaseClient.auth.getSession()`, pushes the session token with `supabaseClient.realtime.setAuth(token)` **before** joining, logs only the token role (`[Realtime Sync] join token role: authenticated|anon|unknown`, never the token), then builds a NEW channel. `CHANNEL_ERROR` / `TIMED_OUT` / unexpected `CLOSED` schedule one reconnect timer with exponential backoff + equal jitter (1 s base, x2, 30 s cap, unlimited attempts; none while `navigator.onLine === false`). A reconnect is always `removeChannel` + new channel (never a second `.subscribe()`); stale callbacks from removed channels are ignored by a generation counter. All connect/teardown steps run through one serialized promise chain.
* **Auth listener (registered once)**: `onAuthStateChange` (deferred with `setTimeout(0)`): `SIGNED_IN` / `INITIAL_SESSION` / `TOKEN_REFRESHED` force a token push + resubscribe **only when the access token differs** from the one the channel joined with (auth-js re-emits `SIGNED_IN` with the same token on every tab refocus); `SIGNED_OUT` tears the channel down and hides the status label.
* **Catch-up (Realtime never replays missed events)**: one debounced scheduler (1.5 s trailing debounce, 10 s minimum gap, 30 s when the only reason is `orderz-open`, in-flight coalescing) is triggered by every `SUBSCRIBED`, `visibilitychange` to visible / `pageshow` (persisted), `online`, login, token refresh and opening ORDERZ (`showSalezPane('bridge')` calls `window.NeoRealtimeSync.requestCatchUp('orderz-open')`). Tier 1 (always): `window.refreshSalesLedger()` (sales-only); on change the `SALES_REPAINT_FNS` repaint through `queueRender` (PACKERZ `fetchUnfulfilledOrders` only when its queue is on screen). Tier 2 (only after the tab was hidden / offline / disconnected for 120 s or more, owner decision): `queueRender('loadData')` reloads everything else. A failed tier 1 keeps the stale rows on screen, turns the label red and retries with the same backoff. No periodic timer.
* **`window.refreshSalesLedger({ reason })`** (`neogleamz-engine.js`): requires `window.neoLedgerLoadedAt` (stamped by `loadData` together with `window.neoLedgerFingerprint`), reuses `window.fetchAllSalesLedgerRows`, re-hydrates `internal_recipe_name` from `window.uuidToNameMap`, and replaces `salesDB` **in place** only when `window.planLedgerReplace()` reports a change. It refuses an empty fetch while the cache is not empty (an anon / expired token makes RLS return zero rows with no error), resolves `{ ok:false }` on error without touching `salesDB`, and re-applies realtime events recorded in `window.neoLedgerRefresh.touched` during the fetch. It never repaints.
* **`window.NeoRealtimeSync`**: pure helpers `statusToAction`, `nextBackoffMs`, `createCatchUpScheduler`, `decodeJwtRole`, constants `INDICATOR_STATES` / `SALES_REPAINT_FNS`, plus `requestCatchUp(reason)` and `_debug()` (generation, lastStatus, attempt, indicator; no secrets). Tests: `tests/realtime-sync.test.js`, `tests/orderz-ledger-visibility.test.js`.
* **Window events (sales)**: `renderSalesTable()` dispatches `neogleamz:processed-sales` (detail: `{ rowCount, orderCount }` numbers only) right after it publishes `window.salesEngineTotals` / `window.processedSalesDB`; listeners must not retain row references because the array is sorted in place afterwards. `neogleamz-engine.js` repaints the STATZ/ORDERZ hub cards on it and `profit-forensicz-module.js` rebuilds its memoized journal and re-renders an open dialog. `closeMathSimulator()` dispatches `neogleamz:sandbox-closed` (no detail); PROFIT FORENSICZ uses it as a one-shot resume signal after "Open in Sandbox".
* **Live-sync hardening (2026-12-23, `fix/orderz-live-sync-followups`)**: `loadData()` returns `{ ok }` and dispatches `neogleamz:ledger-loaded` on success or `neogleamz:ledger-load-failed` (detail `{ reason: 'load-data' }`) on failure; the realtime module listens once and shows the fixed-text `loadError` state on `#liveSyncStatus` ("Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again.") until the next good load (precedence: error, then loadError, then Live). A failed `renderSalesTable()` keeps the last good table and prepends one fixed-text `div.empty-state[data-render-error="orderz"][role="status"]` notice in `#salesTableWrap` (cleared by the next good render; sort listeners are only replaced on success). Realtime task events map table names to cache keys via `TASK_CACHE_KEYS` (`task_comments`→`comments`, `task_activity`→`activity`; INSERT prepends; an id-less local activity row is adopted instead of duplicated). DELETE-miss refetches: task tables → `teFetchAllData`, `work_orders` → `loadData`. On SIGNED_OUT, `discardQueuedRenders()` clears queued renders, debounce timers, the focus watchdog and blur listener, resets catch-up/retry state and bumps `authEpoch`; `queueRender` and the error indicator are no-ops while signed out, and an in-flight catch-up that finishes after sign-out (or a re-login) is ignored. The debounced render path has the same try/catch as `runQueuedRender`.

### DOM Security & Injection (safeHTML)
* **The safeHTML Protocol**: All dynamically generated HTML strings MUST be injected using `window.safeHTML(string)`. This relies on DOMPurify to strip away XSS vectors.
* **Inline Handlers Scrubbed**: `DOMPurify` will violently scrub all inline JavaScript execution attributes (`onclick`, `onchange`, `ondragstart`, etc.) from HTML strings.
* **The Solution**: When generating complex dynamic DOM elements (like lists or SOP groups), you MUST assign explicit CSS classes or `data-*` attributes within the template string. Immediately following the `innerHTML = window.safeHTML(html)` assignment, you MUST natively attach event handlers via `querySelectorAll` and `addEventListener()`. Relying on inline string execution will result in dead UI components.
* **safeHTML does not escape**: DOMPurify sanitizes markup but does not HTML-escape text, so database strings rendered as text must use `textContent` (or `<template>` clones), never string interpolation into `safeHTML`.
* **Stored rich text → `window.safeStoredHTML` first** (`neogleamz-engine.js`, since `fix/hub-followups` batch 1, 2026-12-26): rich text read from the database (TIPZ suggestions, SOP step text, QA / checklist lines, SOP archive rows) goes through `window.safeStoredHTML(html)` **before** it is embedded in a template; the whole template then goes through `window.safeHTML` as usual. It is an explicit allow-list (formatting, lists, colours, https links) that removes every delegator action token, inline handler, `contenteditable`, `tabindex`, `id`/`class`, frames, media and forms; it keeps https images (the zoom pair `data-click="click_openImage"` + equal `data-url` only) and pasted raster pictures (`data:image/png|jpeg|gif|webp;base64`, no token). Without DOMPurify it returns escaped text. `window.safeHTML` itself is unchanged (app templates need their tokens). The checklist line parsers (`parseProductionTelemetryLine`, PACKERZ `parseInlineMedia`) sanitize the raw line first, then quote-escape every marker value (`sopMarkerAttr` / `packerzMarkerAttr`) before it enters an attribute; media markers accept only addresses without quotes, spaces or angle brackets. Any kept attribute whose value contains `[` is dropped, so marker text can never be expanded from inside an attribute.
* **HTTPS-only URL Guard** (`neogleamz-engine.js`, after `safeHTML`): every user- or DB-supplied link opened or embedded goes through `window.parseSafeMediaUrl(raw)` (https only, host required, no embedded credentials; returns the normalized `URL.href` or `null`). Use `window.openSafeUrl(raw)` for new tabs (no feature string, pop-up-blocked toast on `null`, then `opener = null`) and `window.openSafeMedia(raw, renderType)` for the media viewer (`img`/`vid`/`iframe` whitelist). Refusals show "Blocked: link is not a secure (https) URL." Callers fail closed when the helpers are missing. Applied to `click_openPdf`/`openVideo`/`openImage`, PACKERZ `openMediaContext`/`openWindowBlank`, remote-capture `imageUrl`, and the `saveMasterSOP` pre-save check (`findUnsafeSOPAttachmentInput`). Rich-text image inserts are DOM-built, not `execCommand('insertHTML')`. Covered by `tests/url-scheme-guard.test.js`.

### Global State & Await Race Condition Safeties (Zero-Trust Syncing)
* **The Threat**: Supabase Real-Time Sync listeners and fast operator spam-clicking will dynamically mutate or nullify global trackers (like `currentPrintJob` or `currentWO`) while an asynchronous function is asleep waiting for an `await` yield. This causes fatal null pointer exceptions when the function resumes.
* **The Fix**: You **MUST** cache the global object into a strict local variable (e.g., `let localJob = currentPrintJob;`) **BEFORE** yielding execution. Only perform state mutations or `id` lookups against the cached `localJob`. Upon function resumption, ONLY update the global tracker if the user hasn't actively navigated away (`if (currentPrintJob && currentPrintJob.id === localJob.id)`).

### Local State Caching Matrix
* **Synchronous Speed Priority**: `localStorage` is used exclusively for global toggles, persistent states, and zero-latency configs.
* **Storage Keys**:
  * `neogleamz_default_lead_time`: Sets the global fallback ROP lead time (in days) if a raw good does not have a unique one set.
  * `sk8lytz_forensicz_v1`: PROFIT FORENSICZ preferences `{ "v": 1, "lens": "gross|net|roc|unit|cogs", "sort": { "key": <ledger column>, "dir": "asc|desc" } }` (lens and sort only). Allowlist-validated on read inside try/catch; date range, search text, flags and the open X-Ray are never stored here; group-by, custom dates and the drill are also never stored here (a saved view keeps its own copy under the key below). Applying a saved view never writes this key.
  * `sk8lytz_forensicz_views_v1`: PROFIT FORENSICZ saved views `{ "v": 1, "views": [ { "name", "range", "from", "to", "q", "flag", "focus", "group", "lens", "sort": { "key", "dir" } } ] }`, at most 20, name at most 40 characters, same name (any capitals) replaces. Allowlist-validated on read inside try/catch (a damaged blob reads as empty and never touches the preference key); the drill (`gsel`) and panel open states are never stored; applied only by **Apply**, never on open; this browser only.

### Internal Developer Tooling (QA Dashboard)
* **Responsive Flex Diagnostics:** The root directory contains `qa-dashboard.html`, a standalone diagnostic tool used by AI/Developers to mathematically test Flexbox geometry.
* **The AI Scanner:** It loads `index.html` via `iframe`, cycles through standard viewport breakpoints (1440p to Mobile), and uses `getBoundingClientRect()` to detect horizontal overflows and boundary collisions without relying on visual screenshots.

---

## 🎨 2. UI & Front-End Architecture Standards
The CSS system is hardcoded into the massive `index.html` style block using native CSS Variables.

### A. The Z-Index Authority Hierarchy
* **0-1**: Base DOM Elements
* **10**: Drag Resizers (`.h-resizer`, `.v-resizer`)
* **20**: Sticky Table Headers (`<th>`)
* **50**: Custom `.pane-header-bar`
* **500**: Custom Dropdown Panels (Multi-Select wrappers)
* **10000+**: `.modal-overlay` wrappers (Ensures Modals ALWAYS win over dropsdowns)
* **Top layer**: native `<dialog>.showModal()` elements (currently only `profitForensiczModal`) ignore `z-index` and render above every `.modal-overlay`, including the Sandbox (10010) and toasts (2000). Feedback inside such a dialog goes in an in-dialog `role="status"` region, never `showToast`.

### B. Global Action Button Matrix
Buttons follow a 3-intensity system (Muted, Standard/Ghost, Neon). Use the following semantic colors and intensity suffixes to maintain UI coherence:

**Color Semantics:**
* **🟢 Green**: Positive commits, saves, submits, creations.
* **🔴 Red**: Destructive actions, resets, closes, deletes.
* **🟠 Orange / Brand**: Inline properties, editing modes, and configuration tools.
* **🔵 Blue / Slate**: Neutral tools, nav, safe auxiliary tasks.

**The 3-Intensity Bordered System:**
* **Neon (`.btn-[color]-neon`)**: Highest priority. Solid vibrant background. Use for primary call-to-actions (e.g. `btn-green-neon` for "Save Profile").
* **Standard Ghost (`.btn-[color]`)**: Neutral priority. Translucent background with a corresponding solid outline border (e.g. `.btn-red` for "Delete"). NOTE: `.btn-ghost-[color]` classes (e.g. `.btn-ghost-red`) strictly govern color schemes but omit border mapping. To render properly, they MUST be paired with `.btn-ghost-base` in the HTML class array to draw the physical boundary box.
* **Muted Ghost (`.btn-[color]-muted`)**: Lowest priority. Translucent background with a lighter translucent outline border. Perfect for secondary cancel flows (e.g. `.btn-red-muted` for "Cancel").

* **Special Rules:** All async Database/API buttons MUST inject tactile loading via the global wrapper `executeWithButtonAction('btnId', 'SYNCING...', '✅ SAVED!', async () => { ... })`. Silent payloads are strictly forbidden.

### C. Executive Panes & Layout Geometry
* **Split-Panes:** All split interfaces MUST use `<div class="bom-layout">` separated by an `.h-resizer` that carries a `data-mousedown` delegator token (for example `data-mousedown="mousedown_initNeoSidebarResizer_event"`) with a matching `case` in `system-event-delegator.js`. Never an inline `onmousedown`: the CSP blocks inline handlers since 2026-12-24.
* **⚠️ Inline Resize Listener Pattern (Memory Safety):** When resize logic is injected via dynamic `<script>` blocks (e.g. inside `renderActivePrintJob`, `renderWOList`), `document.addEventListener('mousemove'/'mouseup')` MUST use **named function declarations**, never anonymous arrow functions. Anonymous functions cannot be passed to `removeEventListener`, causing compounding listener accumulation on every re-render. Canonical pattern:
  ```js
  function doXyzResize(e) { /* resize logic */ }
  function stopXyzResize() {
      isDragging = false;
      document.removeEventListener('mousemove', doXyzResize);
      document.removeEventListener('mouseup', stopXyzResize);
  }
  document.addEventListener('mousemove', doXyzResize);
  document.addEventListener('mouseup', stopXyzResize);
  ```
* **Pure Flex Fluid Headers:** Executive headers (`.pane-header-bar`) must be structured organically utilizing pure Flexbox. Titles (`.pane-header-title`) and action blocks (`.top-controls`) must naturally flow as standard flex items and are strictly forbidden from utilizing `position: absolute` or translation hacks. To mathematically prevent UI overlapping during horizontal squeeze, rigid containers containing buttons or text must enforce `min-width: max-content` boundries, forcing the flexible center wrappers to assume 100% of the flex-shrink burden cleanly. The header must expand vertically (`height: auto`) and wrap when content collides, ensuring perfect scaling dynamically at any view width.
* **No Spacers:** Do NOT use empty HTML `<div>` elements as visual spacers or layout controls. Unused blocks must be explicitly set to `display: none;`.

### J. Dynamic HTML Events (no inline handlers)
* **No `onclick=` exemption:** inline event handlers are forbidden everywhere, including dynamically injected HTML. Use `data-click` / `data-change` / `data-input` tokens with a matching `case` in `system-event-delegator.js` (CLAUDE.md DOM security rules; corrected per owner decision Q-N).
* **Dynamic content:** build rows with `<template>` clones, `createElement` and `textContent`; tokens must be static strings and attributes may only carry integer indices or allowlisted enum keys, never database text (see `profitForensiczModal` for the reference implementation).

### K. Modal Table Sorting & Data Matrix Standards
* **Data Matrix Layout:** For data-dense modals (e.g., `ltv-metrics-modal`), rely on `display: grid` with `grid-template-columns` utilizing `fr` units (e.g., `repeat(4, 1fr)`) to render KPI summary blocks efficiently across the top horizontal axis without relying on heavy flex constraints. Modal containers must expand horizontally via `max-width: 1000px; max-height: 90vh` to properly accommodate dense analytical tables.
* **Modal Sort Flags:** Unlike main Executive Panes that rely on global persistent configurations, Modal table headers MUST use locally isolated custom state sort flags (e.g., `window._ltvSortKey`, `window._ltvSortAsc`) triggered strictly by dedicated native data tokens (e.g., `data-ltvsort`). Overloading existing Pane tokens (like `data-ceosort`) risks cross-contaminating view states between the background and the overlay.
* **Cohort Intelligence Ledger:** The LTV Metrics Modal acts as a granular, order-level transaction ledger. It MUST NOT sum pseudo-returns, zero-intent orders (Warranty, Gifts, ignored rows) or purely physical exchanges (Exchange Replacements) into a customer's repeat trajectory. Additionally, the decrypted short PII hash reference (e.g., `[a3c9b1f]`) MUST be explicitly rendered and bound to bidirectional sorting logic (`data-ltvsort="pii"`) so operators can linearly align distinct purchases originating from the same anonymous client.

### D. Master Emojis & Item Archetypes
Consistently map these tokens globally across dropdowns, tables, and Hub cards:
* 📦 Retail Products
* ⚙️ Sub-Assemblies
* 🖨️ 3D Prints
* 🏷️ Custom Labelz
* 🔩 Raw Materials

### E. SOP Editor Standardization (Batchez, Layerz, Packerz)
* **Button Anchoring:** All command buttons ("SAVE", "EDIT", "PRINT") must anchor exclusively to the **top-right** of the header `.pane-header-actions`. Left-side is reserved strictly for breadcrumbs.
* **Unified Telemetry Parsing:** ALL checklist previews MUST utilize `parseProductionTelemetryLine` logic to process `# Headers`, `> Subtext`, `[INPUT]`, `[SCAN]`, `[IMG]`, `[BARCODE]`, and `[QR]`.
* **Multi-Select Panels:** Never use raw `<select multiple>`. Use absolute-positioned custom `.ms-panel` wrappers with checkboxes to maintain aesthetic continuity.
* **Direct File Uploads:** All file attachments natively route through `triggerSopDirectUpload()`. Files are safely uploaded to the Supabase `sop-media` bucket utilizing dynamic context paths (`sops/{sop_type}/{product_id}/{timestamp}_{filename}`) and their resulting public URLs are injected back into the checklist natively via `[IMG:url]` or `[MEDIA:url]` tokens.

### F. Explorer Memory & Immutability
* **Source-Aware Accounting:** Financial webhook data (Shopify, Parcels) is fundamentally Read-Only. Users cannot manually "type over" original ingested strings. Corrections must be derived algorithmically via engine transaction tags.
* **Mathematical Idempotency (Hub Cards):** All metrics requiring aggregate mathematical summation across the entire application (e.g., Total Orderz, Total Goods Cost) MUST execute a strict JavaScript `Set()` based deduplication pre-flight gate. Iterating raw arrays containing multi-item orders will trigger geometric inflation of cost values if physical Order IDs are not successfully isolated prior to calculation.
* **Archive Explorer:** All archived/deleted records must use the `.archive-card` expandable accordion. Hard-delete UI nodes must utilize `stopPropagation()` to shield them from misclicks.
* **Data Table Memory:** Header sorting events must explicitly hook into isolated, pane-specific configuration objects (e.g., `currentDatazSort` vs `currentEditzSort`) rather than shared global ones, preventing layout bleeding. They must hook into `window.saveSort('keyName', obj)` and initialize with `window.getSavedSort('keyName')` to persist unique, decoupled grid layouts horizontally across caching refreshes.
* **Version Bumping:** `system-version.js` (and the `?v=` cache-busters in `index.html`) are bumped automatically by `.githooks/pre-commit` step 3, but only when a browser-served path is staged (`index.html`, `qa-dashboard.html`, `assets/**`, top-level `tools/*.html`; logic in `scripts/precommit-version-scope.js`). Docs/ledger/tests-only commits skip the bump. Never bypass the hook with `--no-verify`.

### G. Modal Close Button Standard
* **Label:** the explicit word **Close** (a drawer or sub-panel may say `Close X-Ray`-style explicit text). NEVER "X", "✕" or "&times;". (Corrected per owner decision Q-N: CLAUDE.md wins over the previous `✕ CLOSE` rule.)
* **Style:** red and bordered, `class="btn-red"` (§2B: Red = destructive/close), with a minimum 48px tap zone (`min-height: 48px`).
* **Positioning:** header laid out with ordinary Flexbox (title and actions as flex items). No `position: absolute` or transform hacks for the close button.
* **Legacy:** older modals that still use `.modal-close-btn` (fixed `height: 32px`, uppercase) are migrated to the standard above when next edited.

### H. The Sandbox Preview Enforcer (`customCommitFn`)
* **The Rule:** Any CSV or JSON file uploaded that fundamentally modifies the core Ledgers (Salez, Orders, Parcels) MUST natively route through `openSandboxModal()`. 
* **The Architecture:** Raw data must *not* be de-duplicated or wiped by the parsing function beforehand. Let the Sandbox grid physically render all rows visually to the user.
* **The Commit Hook:** Execution logic and data deduplication must only occur inside the `customCommitFn` callback when the user clicks 'Upload & Sync'. This enforces explicit user consent before data hits the Supabase instance, preventing runaway blind overwrites.

### I. Scraper Foundry (Visual Extraction Engine)
* **Row Integrity Architecture:** The Scraper Foundry leverages a strict Two-Step Parent-Child bounding algorithm. 
* **Execution Constraint:** Global string queries (`document.querySelectorAll`) are forbidden for child fields to prevent cross-row layout corruption. The engine MUST identify the Parent Row wrapper first, count the rows, and then map all child elements *relative* to the specific instance of the outer wrapper. Missing DOM elements in anomalous rows will safely degrade to `""` rather than misaligning the underlying matrix array.

### I. WebRTC Scanner Layouts & iOS Compatibility
* **Dual-Card Architecture:** When building inline hardware camera scanners (like the Cycle Count engine), you must NEVER use abrasive full-screen blackout modals. You must deploy a responsive `flex-wrap` layout (`align-items: stretch`) where the Primary Form and the Scanner Card lock into a rigid side-by-side array natively.
* **Aspect Ratio Hardware Constraint (CRITICAL):** The actual live video feed (`#stockzAuditLocalReader`) MUST be structurally restrained using `aspect-ratio: 1/1; width: 100%` within the DOM Card. Even more importantly, the instantiation script `Html5Qrcode.start()` MUST explicitly declare the configuration `{ aspectRatio: 1.0 }`. Failure to pass this specific flag into the runtime engine will result in catastrophic, un-fixable extreme zooming defects on iOS Safari devices.
* **Mobile Viewport Optimization Guidelines (Fit to Screen):** To prevent vertical scrolling on tall mobile screens with active browser toolbars, the scanner frame container should be limited to `220px` square, `qrbox` to `180px`, input/button heights to `44px`, and layout gaps to `10px` or less.
* **iOS Viewport Auto-Zoom Prevention (CRITICAL):** To prevent standard iOS Safari from automatically zooming into the page on element focus, dropdowns (`<select>`) and numeric inputs (`<input>`) MUST enforce a `font-size` of exactly `16px` or larger.

### L. Hardened Layout Patterns (Zero-Trust)
* **The Stacking Pattern**: To eliminate `position: absolute` for layered UI (badges, overlays, buttons), use the project-standard `.grid-stack` architecture:
  ```css
  .grid-stack { display: grid; }
  .grid-stack > * { grid-area: 1 / 1; }
  ```
* **Utility Overlays**:
  - `.top-right-action-flex`: Absolute centering for top-right corner actions.
  - `.top-left-action-flex`: Absolute centering for top-left corner actions (badges).
  - `.overlay-center-flex`: Full centering overlay for media play buttons or status icons.
* **Dropdown Anchoring**: Utility classes like `.task-dropdown-menu` are used to standardize absolute coordinate anchoring for menus while keeping logic clean of inline `style` tags.

### M. Global Column Truncation Standard
* **Fluid Grid Constraints**: To prevent data-heavy columns (like Storefront SKU, Recipe Name, Source, Location) from blowing out the bounds of Flexbox or CSS Grid layouts, you MUST wrap their native `<td>` or container elements with the `.trunc-col` class.
* **Class Definition**: The `.trunc-col` class natively enforces `white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: clamp(100px, 15vw, 250px); cursor: pointer;`. 
* **Interaction**: Hovering or clicking (focus) natively overrides the constraint to `max-width: none !important; position: relative; z-index: 100;` displaying the full string in an elevated pop-out.
* **Extreme Auto-Fit Density Trap (`width: 0px`)**: If a table demands extreme column shrink-wrapping (e.g. matching column width exactly to the header text), `table-layout: fixed` MUST be paired with an inline `width: 0px !important;` injected directly into the `<table>` element. Native browser engines silently abort the fixed-layout algorithm if a table is `width: max-content` or `width: auto`, destroying column boundaries. Forcing `0px` physical bounds mathematically traps the browser, making it absolutely respect the `<th>` widths while elegant ellipsis truncation manages the overflowing data inside.
---

### N. Universal Category Header Standardization
* **The Template:** All collapsible category or accordion headers across all modules (Inventory, Recipez, Task Engine) MUST use the `.neo-category-row` class.
* **Layout Requirements:** The chevron toggle MUST be positioned on the far left. The title (with emoji) is centered alongside it inside a Flex group. Any counts or badges MUST be positioned on the far right.
* **Mandatory DOM Structure:**
  ```html
  <div class="neo-category-row" data-app-click="toggleAction" data-cat="cat-id">
      <span style="font-weight:900; color:var(--text-heading); font-size:12px; text-transform:uppercase; letter-spacing:1px; display:flex; align-items:center; gap:8px;">
          <span class="cat-arrow" style="color:var(--text-muted); width:20px; text-align:center;">▶</span> 
          <span>📦 CATEGORY NAME</span>
      </span>
      <span style="color:var(--text-muted); font-size:12px; font-weight:bold;">(Count)</span>
  </div>
  ```

### O. Fabric.js Canvas Paint Architecture
When changing the size or orientation of a `<canvas>` element via CSS properties or `setDimensions`, the browser's physical rendering engine wipes the actual byte-buffer of the canvas. You MUST explicitly fire a `fCanvas.renderAll()` command immediately after resizing the DOM boundaries (e.g. `zoomLabelzCanvas`), otherwise the canvas visually drops to full transparency until a user interacts with it and triggers an auto-paint.

### P. Fluid Responsive CSS Grid & Flex Sizing Standard
To prevent fluid cards (such as skater profile cards or team roster cards) inside a CSS Grid from expanding beyond column bounds and causing horizontal overflow or clipping, the grid container and its children MUST adhere to these standard layout constraints:
1. **Grid Column Sizing**: Grid column templates must always use `minmax(0, 1fr)` rather than raw fraction units (e.g., `grid-template-columns: repeat(auto-fill, minmax(0, 1fr))`). This signals to the browser that columns are permitted to compress below their default content-sizing threshold.
2. **Card Grid Children**: Every direct grid child container (e.g., `.socialz-influencer-card`) MUST explicitly enforce `min-width: 0; width: 100%;`. Because browser-native grid and flex cell calculations default to minimum content size (`min-width: auto`), setting `min-width: 0` is mathematically required to unlock fluid shrink behavior.
3. **Nested Flex Layouts**: Any inner flex sub-containers (e.g., social links row, button bars) within cards MUST also enforce `min-width: 0; width: 100%;` and utilize `flex-wrap: wrap` or overflow truncation (`.trunc-col`) to guarantee graceful content reflow without expanding the parent card boundaries.

### Q. Login Theme Synchronization & Boot Progress
To guarantee a mathematically unified, zero-glitch visual experience across active and unauthenticated states:
1. **Dynamic Theme Inheritance**: The AUTHORITY ACCESS login screen dynamically inherits the saved operator theme from `localStorage` (`neogleamz_theme`). The `.login-container` background and `.login-card` consume standard CSS variables (`var(--bg-body)`, `var(--bg-glass)`, `var(--glass-border)`, and `var(--text-main)`) rather than hardcoded slate colors.
2. **Dynamic Logo Asset Toggling**: The `.login-logo` asset MUST automatically swap using the CSS `content` property: serving the official orange Neogleamz logo (`neo_logo_orange.png`) in light mode and swapping to the white logo (`neo_logo_white.png`) inside dark theme states (`[data-theme="dark"]`).
3. **Monospaced Boot Progress Area**: The `#bootProgressArea` structures (specifically `#bootStatusText`, monospaced substatus logs, and progress tracks) utilize transparent variables (`var(--bg-glass)`) and system text colors to ensure perfect, fluid readability across both dark and light modes.
4. **Header Centering & Truncation Bypass Standard**: When using visually scaled logos via dynamic transforms (`transform: scale(1.35)` with `transform-origin: center center`) inside flex column containers, the logo's layout dimensions default to its unscaled box. To align their visual centers horizontally, they must be nested in a centered flex column (`align-items: center; justify-content: center;`) with explicit letter-tracking offsets (`margin-right: -[spacing]px`). To guarantee that high-tracking subtitles never clip on custom displays, aggressive text-overflow rules in the global stylesheet must be dynamically bypassed using explicit overrides (`overflow: visible !important; text-overflow: clip !important; max-width: none !important;`).
5. **Reactive Green/Red Boot Signaling**: The system initialization progress tracks and headers default to glowing emerald green (`#10b981`) to visually confirm healthy boot operations. If a database sync fail or authentication error occurs, `setBootProgress()` dynamically converts the track bar, title status, and logs to warning red (`#ef4444`) and updates the title to `SYSTEM BOOT FAIL`. Catch handlers must introduce an asynchronous `2000ms` visual delay to ensure operators can read the red telemetry before form fields are restored.



## 🗄️ 3. Database Schemas (Supabase)

Known verified tables currently in active use across the JavaScript modules:

### Core Ledgers
- `sales_ledger`: Tracks order hashes, COGS, and sales mapping.
  - `actual_shipping_cost` (numeric, default 0): label postage. Writers (five): webhook tag path on insert and update (order-level precedence, see §7 Shopify Tag Parsing Logic), webhook ghost-row cancel (0 only for a tag or zero cost), Shopify Billing CSV importer (NEXUZ → SALEZ → 💳 SHOPIFY BILLING CSV), and the NEXUZ Brainz full backup restore (passenger column).
  - `postage_source` (text, nullable, no default; added 2026-12-23 by `20261224010000_add_sales_ledger_postage_source.sql`, applied via `supabase db query --linked`): basis of `actual_shipping_cost`. CHECK `sales_ledger_postage_source_check` allows NULL or one of `label_tag` (Shopify order tag, replaceable by a newer tag), `billing_csv` (protected), `manual` (protected), `etsy_statement` (protected), `not_required` (owner confirmed no label; cost 0). NULL = unknown/legacy (all 93 rows at apply time; a NULL source with cost > 0 is **legacy-protected** from a tag and is never stamped by an agreeing tag, owner Q-B2-4). **Writers (label-cost Batch B4b, plan `docs/plans/feat-label-cost-source-2.md`):** the webhook writes only `'label_tag'` (adopted tag on the first active row) or an explicit NULL (a stale tag row cleared, or a tag/zero-cost ghost row); the Billing CSV importer (the only client writer) writes `'billing_csv'` on every row that receives a cost > 0, NULL on a zeroed sibling whose old source was `label_tag`/`billing_csv`, otherwise echoes the old value; the full backup restore writes it as a passenger column (whole-database, authoritative; accepted, owner Q-B2-8; a NULL exported by SheetJS `json_to_sheet` is an omitted cell, so the restore never sends `''`). `manual` and `not_required` are written only by the PROFIT FORENSICZ ORDER X-RAY **Label cost** box (B4e, 2026-12-23: "Save label cost" / "No label was needed"; per-row compare-and-set, refuses to replace `billing_csv`/`etsy_statement`, confirms before replacing tag/manual/legacy values, writes cost + source only and leaves stored `net_profit` to the next webhook update or BACKFILL). Since `chore/label-cost-review-followups` (2026-12-23): the box refuses the WHOLE order if any row's source is `billing_csv`, `etsy_statement` or unrecognised, at any cost including $0/NULL; a "set" save also clears zero-cost `not_required`/`label_tag` sibling markers to 0/NULL ("No label was needed" clears zero-cost `label_tag` siblings); saves that write rows log a session-only `label cost before-values` System Log line (row ids, old cents, source keys, written / NOT written, max 50 rows; failures log `error code <code>`, never error text); the stale/partial messages say "were refreshed" only when `refreshSalesLedger` returned `ok: true`, otherwise they tell the user to close the panel and reopen the order. `etsy_statement` has no writer yet (B4d). The engine reads it into `engineParts.postageSource` and PROFIT FORENSICZ shows it through a fixed label table ("Source not recorded" for NULL). RLS: admin accounts only (`sales_ledger_admin_all`, see Business Table Access below).
  - Money and identity columns (documented 2026-12-26): `id` uuid PK; `order_id` text NOT NULL; `line_item_id` varchar (unique with `order_id` when not empty); `transaction_type` text; `Source` text (web, shopify_draft_order, ebay, ebay-us, etsy, tiktok, and one legacy row with the value `3890849` that the fee engine treats as web; unknown values count as web for fees); `linked_order_id` text (the numeric Shopify order id, written by the webhook; the Batch 4 backfill uses it to resolve each order); `currency` varchar (all rows USD); `sale_date` date; `qty_sold`, `actual_sale_price`, `total`, `subtotal`, `shipping`, `taxes`, `"Outstanding Balance"` numeric; `discount_amount` double; `refunded_amount` numeric default 0; `transaction_fees` numeric(10,2) default 0.00 (stored fee; an estimate unless `fee_source` is real); `actual_payout` numeric default 0 (an old webhook estimate, ignored by the engine); `net_profit` numeric(10,2) (last writer's value, compared with the engine by the PROFIT FORENSICZ drift flag); `cogs_at_sale` numeric (frozen at sale); `actual_shipping_cost` numeric default 0.
  - `fee_source` (text, nullable, no default; added 2026-12-26 by `20261226100000_real_fees_and_refunded_tax.sql`, applied via `supabase db query --linked`): where `transaction_fees` came from. CHECK `sales_ledger_fee_source_check`: NULL or `estimated`, `shopify_order_tx`, `shopify_balance_tx`, `channel_report`. The last three are real sources: the engine trusts them (after its sanity checks) and the client writer lock (`window.feePersistFields`) never replaces them with an estimate. NULL = estimated (every row before Batch 4 of `feat/profit-numbers-fix`). Writers: the webhook writes the literal `estimated` on insert and on an update of an order with no real source (since the Batch 3 webhook, deployed at its `/ship-it`); Batch 4's approved backfill writes the real values. No client file writes this key. **Backfill (2026-12-27):** `scripts/backfill-shopify-operational-data.js` writes `shopify_order_tx` (41 rows, one per order: 39 web, 2 draft) on website Shopify orders whose real fee is readable; see § 7 D.
  - `refunded_tax` (numeric(10,2), nullable, no default; same migration): exact sales tax refunded on the order. NULL = unknown (the engine keeps its pro-rata estimate); 0 = captured, no tax refunded. The engine caps it at the refund concession and the order tax. Writer: the webhook (Batch 3), only on rows carrying `refunded_amount`: line-item `total_tax` plus shipping-refund `tax_amount`, absolute value, in cents; NULL when there is no refund with an attributed part or any needed value is unreadable; a NULL never blanks a stored value. Also written by the Batch 4 backfill script (2026-12-27) by the same rule, on 6 rows carrying a refund ($16.18 total).
  - `refunded_amount` (numeric, default 0) writer rule (2026-12-27): the webhook stores the order's refunded total (`order.total_refunded`, or when that is empty the sum of successful refund transactions) on each fully returned row and on the first active row, other rows 0; the engine takes the largest value across rows. The rule lives in the tested sentinel block `REFUNDED AMOUNT DECISION` (`tests/webhook-refunded-amount.test.js`). History: before v54 (2026-12-23) it was stored only on fully returned rows, so a shipping-only refund stayed 0; the one affected row (#1063) was repaired by `20261227120000_repair_refunded_amount_one_row.sql`. The CSV import also writes it on new rows.
  - `transaction_fees` / `actual_payout` writers (2026-12-27): the webhook never replaces `transaction_fees` on an order where any row holds a real `fee_source` (and then charges the stored real fee once, on the first active row, in stored `net_profit`); new webhook rows get `actual_payout` 0 and updates and ghost cancels never write it. Older non-zero `actual_payout` values are legacy estimates the engine ignores. The Batch 4 backfill script writes the real payout (captured amount minus the real fee) on the one fee row of each backfilled order (41 rows, 2026-12-27).
- `channel_fee_rates` (website table; added 2026-12-26 by `20261226100000_real_fees_and_refunded_tax.sql`): dated processing-fee rate per channel, `fee = amount × pct_rate + flat_fee`; the latest row dated on or before the sale wins. Columns: `id` uuid PK, `channel` text (CHECK web, ebay, etsy, tiktok, manual), `pct_rate` numeric(7,5) (0..1), `flat_fee` numeric(10,2) (≥ 0), `effective_from` date, `note` text, `created_at` timestamptz, `created_by` uuid default `auth.uid()`; UNIQUE (channel, effective_from). Seeded with five rows dated 2000-01-01 equal to the engine constants (web/etsy/tiktok 0.029 + $0.30, ebay 0.2388, manual 0). Row security on; one rule `channel_fee_rates_admin_all` (ALL, `authenticated`, `(SELECT is_admin())`); the logged-out role has no rights. Append-only by convention (owner answer 2026-12-26). Loaded soft-fail by `loadData` into `window.channelFeeRatesDB` / `window.channelFeeRatesStatus` (`loading`, `ok`, `empty`, `error`); without it the engine uses its built-in constants. Included in the XLSX backup (sheet `Channel_Fee_Rates`).
- `sales_orders` (website table; added 2026-12-28 by `20261228150000_create_sales_orders.sql`, filled by `20261228150100_backfill_sales_orders.sql`; PROFIT FORENSICZ Phase 3 Batch 1, plan `docs/plans/feat-profit-forensicz-phase-3-pass1.md`): one header row per order holding the order-level money that `sales_ledger` repeats on every line. Columns: `id` uuid PK, `order_id` text UNIQUE (1-64 chars, same value as `sales_ledger.order_id`, "#1234" form), `sale_date` date, `source` text, `shipping_collected`, `tax_collected`, `order_total`, `outstanding_balance`, `refunded_amount` numeric(12,2) NOT NULL default 0 (0 to 10,000,000), `refunded_tax` numeric(12,2) nullable (NULL = unknown), `ship_province` / `ship_country` text (at most 64 chars; trimmed raw text: province holds full US state names such as "Ohio", country mostly "United States"; 9 orders have neither), `written_by` text CHECK (backfill, webhook, csv_import), `created_at`, `updated_at` timestamptz. No foreign key. Row security on; one rule `sales_orders_admin_all` (ALL, `authenticated`, `(SELECT is_admin())`); no rights for the logged-out role or PUBLIC; the webhook writes with the service role. **Header rule (backfill, engine helper `window.deriveOrderHeaderFromRows` and webhook block `ORDER HEADER DECISION` agree):** each money value is the largest across the order's lines, at least 0, rounded to cents; refunded tax is the largest value of at least 0, else NULL; text is the first non-empty value in line order, trimmed and cut to 64. Writers: the backfill (refreshes only its own rows; uses the line-maximum rule above), the `shopify-webhook` (writes Shopify's own order-level values, which agree with the line maxima today) (one non-fatal upsert per order after the ledger writes; on failure it logs a reference code, removes that order's header so the lines are used, and still answers 200; live after the Phase 3 Batch 1 `/ship-it` deploy), and the CSV import (insert-if-absent via `window.commitSalesOrderHeaders`, never overwrites). **Read by the profit engine since Phase 3 Batch 2 (2026-12-28), live ORDERZ pass only:** `renderSalesTable` passes `runForensicAccounting(rows, { header })` from `window.getUsableSalesOrderHeader(orderId)`; shipping, tax, refund and refunded tax come from the header when it is present, usable, not stale and the order has a carrier line (all-IGNORE orders stay at 0); otherwise the lines are used. Headers load with the ledger in `loadData` and `refreshSalesLedger` (paged, soft-fail: `window.salesOrderHeadersStatus` unloaded / ok / empty / error, `window.salesOrderHeadersDB` map); realtime `sales_ledger` events mark the order's header stale (the table is not in the realtime publication); `window.getSalesOrderHeaderDrift()` compares headers with the line maxima and `sales-module.js` logs one count line ("Order header check: …"). A money-cell edit (shipping, taxes, Outstanding Balance, order_id) or a CSV import into an order that already has a header removes that order's header row (`window.invalidateSalesOrderHeaders`); the Batch 1 backfill file rebuilds missing rows. 84 rows at creation (all `backfill`, 0 mismatches against the lines). Included in the XLSX backup (sheet `Sales_Orders`). No `v_profit_journal` view (owner decision 2026-12-28, DR-6: revisit at about 5,000 orders or a second consumer). **Stored ship-to state (Phase 3 Batch 3, 2026-12-28, `20261228180000_sales_orders_ship_state.sql`):** `ship_state` text, GENERATED ALWAYS AS (`public.us_state_code(ship_province, ship_country)`) STORED, CHECK NULL or `^[A-Z]{2}$` (`sales_orders_ship_state_check`); never written by any program (the XLSX restore drops it through `generatedColumns` on the backup entry). `public.us_state_code(text, text)` (website routine): SQL, IMMUTABLE, PARALLEL SAFE, not security definer, empty search path; turns the raw province and country into a 2-letter code (56 codes, full names and 3 aliases, same rules as the browser's old lookup) or NULL when not a US state or not recorded; EXECUTE for `authenticated` and `service_role` only. At apply time 75 orders coded (23 codes), 9 NULL ("Unknown").
  - **Applying DDL:** the Supabase MCP in this workspace is read-only. Apply owner-approved SQL with `npx supabase db query --linked -f <file>` (Management API, same effect as the SQL Editor). Never `supabase db push`: remote migration history is empty, so it would try to replay `00000000000000_schema.sql`.
- `inventory_consumption`: Tracks recipe components and stock levels. Fields: `item_uuid` (PK, UUID), `consumed_qty`, `produced_qty`, `sold_qty`, `scrap_qty`, `manual_adjustment`, `assembly_consumed_qty`, `production_consumed_qty`, `prototype_consumed_qty`, `prototype_produced_qty`, `rop_lead_time_days`, `min_stock`.
- `inventory_adjustments_log`: Forensic audit transaction ledger. Fields: `id` (PK, UUID), `item_uuid` (UUID, nullable), `operator_id` (UUID), `operator_email` (TEXT), `previous_stock` (NUMERIC), `counted_stock` (NUMERIC), `delta` (NUMERIC), `avg_unit_cost` (NUMERIC), `valuation_impact` (NUMERIC), `reason_code` (TEXT), `notes` (TEXT), `created_at` (TIMESTAMP).
- `shopify_webhook_logs`: Forensic audit trail and replay cache for incoming Shopify/Etsy API webhooks. Fields: `id` (PK, UUID), `shopify_event_id` (UNIQUE TEXT), `topic` (TEXT), `payload` (JSONB), `status` (TEXT), `created_at` (TIMESTAMP WITH TIME ZONE). Read rule since 2026-12-24 (Batch 3): `shopify_webhook_logs_admin_select`, SELECT `TO authenticated USING ((SELECT public.is_admin()))` (admin accounts only); written only by the service role (the two edge functions). See Read Access below.

### Products & Costs
- `full_landed_costs`: Calculates absolute profitability (`parcel_no`, `di_item_id`, `neogleamz_product`, `quantity`, `lot_multiplier`). `item_uuid` (uuid, NOT NULL, UNIQUE, default `gen_random_uuid()`) is the key other tables link to; recipe masters use `parcel_no` 'RECIPE_AUTO'.
  - Recipe delete rules (2026-12-27, `20261227130000_sales_link_refuse_recipe_delete.sql`): `sales_ledger.recipe_item_uuid` → `item_uuid` is `fk_sl_recipe` ON DELETE RESTRICT (a recipe with sales history cannot be deleted; code 23503, shown in MAKERZ → RECIPEZ as "This recipe has sales history and can't be deleted."). The other links delete with the recipe (ON DELETE CASCADE): `fk_sa_recipe` (storefront_aliases), `fk_pack_sop_recipe` (pack_ship_sops), `fk_recipes_product` and `fk_recipes_filament` (product_recipes), `fk_wo_product` (work_orders), `fk_label_product` (label_designs), `fk_prod_sop_product` (production_sops), `fk_pq_part` (print_queue), `fk_inv_consumption_item` (inventory_consumption), `fk_inv_adj_item` (inventory_adjustments_log). Rollback: `docs/plans/chore-pending-db-item_ROLLBACK.sql`.
- `storefront_aliases`: Maps external platform SKUs to internal recipe names.

### Manufacturing (Cofoundry)
- `work_orders`: Production tracking. Fields: `wo_id` (PK, TEXT), `product_item_uuid` (UUID), `label`, `qty`, `status`, `created_at`, `started_at`, `completed_at`, `wip_state` (JSONB), `routing` (JSONB). **Standard**: Always store native JSON objects; never stringify. `materials_pulled` state is stored within `wip_state`. The Batchez/Layerz QA sign-off is stored as `wip_state.qa_cleared_at` and `wip_state.qa_user` (merged into the fresh `wip_state`, never replacing it; `fix/hub-bug-fixes` Batch 1, 2026-12-25). NEXUZ → BRAINZ → EXPORT BACKUP (XLSX) splits text cells longer than 32,000 characters across `<col>__part2…` columns and the restore joins them back.
- `production_sops`: Step-by-step instructions (`product_item_uuid` (PK, UUID), `steps` (JSONB), `created_at`).
- `print_queue`: Tracking active label prints for Work Orders. Includes `wip_state` JSONB field for autonomous tracking of post-processing Stage 3 timers and yield states without clashing with Stage 2 physical hardware Bed Run Manager counts. Columns: `id` uuid PK (`gen_random_uuid()`), `qty` numeric NOT NULL default 1, `status` text NOT NULL default `'Queued'`, `wo_id` text, `created_at` timestamptz default `now()`, `started_at` timestamptz, `completed_at` timestamptz, `label` text, `wip_state` jsonb default `'{}'`, `part_item_uuid` uuid (FK `fk_pq_part` → `full_landed_costs(item_uuid)` ON DELETE CASCADE). There is no `part_name` column: the page derives it from `uuidToNameMap`.

### Utilities & Backups
- `inventory_snapshots`: Point-in-time recovery points. Fields: `id` (PK), `name`, `snapshot_data` (JSONB - full consumption array), `created_at`, `created_by`.
- `app_settings`: Global configurations (keys `paper_profiles`, `ui_prefs`, `ui_prefs_v2`; one shared row per key). Rule since 2026-12-24 (Batch 3): `app_settings_admin_all`, ALL `TO authenticated` with `USING` and `WITH CHECK` `(SELECT public.is_admin())` (admin accounts only).
- `label_templates`: Tracks saved visual label designer templates. Fields: `id` (PK), `name`, `widthIn`, `heightIn`, `elements` (JSONB), `paper_profile` (TEXT), `created_at`.
- `raw_orders`, `raw_parcel_summary`, `raw_parcel_items`: Webhook inbound raw data caches.
- `socialz_audience`: Outreach CRM for skaters (`name`, `is_favorite`, `avatar_url`).

### Telemetry & Logging (written by the SK8Lytz mobile app and the daemon, not by this repo)
Hardened 2026-12-24 by migration `20261224120000_harden_remaining_anon_policies.sql` (`chore/backend-security-hardening` Batch 1; rollback `docs/plans/chore-backend-security-hardening_ROLLBACK.sql`). No code in this repository reads or writes these tables; logged-out app/daemon inserts stay allowed by design, bounded by size limits.
- `telemetry_errors`, `remote_debug_logs`, `discovered_devices_telemetry`: one INSERT policy each, `<table>_insert_clients` (`TO anon, authenticated`). Reads: `telemetry_errors` admin ALL; `discovered_devices_telemetry` admin/moderator SELECT; `remote_debug_logs` has no read policy (service role only).
- `crash_telemetry` (live-only table, no CREATE in the migrations folder): anon INSERT only with `user_id IS NULL`; authenticated INSERT own id or NULL; admin ALL. Also carries value-list checks on `severity` (FATAL/ERROR/WARN/INFO) and `status` (OPEN/INVESTIGATING/RESOLVED/IGNORED).
- `telemetry_snapshots`: one INSERT policy, `Enable insert for authenticated users and anon` (`TO anon, authenticated`); no read policy. Actively written by the SK8Lytz phone app (a separate project; this website must not change its objects, see CLAUDE.md § Scope). From 2026-12-24 (Batch 3) until its removal on 2026-12-25 (migration `20261225150000_remove_telemetry_account_trigger.sql`, owner's choice) the `BEFORE INSERT` trigger `telemetry_snapshots_set_user` (helper `set_telemetry_snapshot_user()`: caller rights, `search_path = ''`, execute closed to every role but the owner) stores the real signed-in account (`auth.uid()`, or none when logged out) in `user_id` for rows written by the logged-out and logged-in roles; the trigger itself never rejects a row, and server-side writers keep the value they set.
- Size limits (CHECK constraints, validated): `ck_telemetry_errors_size` (message ≤ 8,000 chars, stack trace ≤ 32,000, session ≤ 200, event type ≤ 100, raw context ≤ 64 KB); `ck_remote_debug_logs_size` (message ≤ 8,000, session ≤ 200, event type ≤ 100, data ≤ 64 KB, device info ≤ 16 KB); `ck_discovered_devices_telemetry_size` (MAC ≤ 64, product type ≤ 100, manufacturer data ≤ 1,024, rssi −128..127); `ck_crash_telemetry_size` (signature ≤ 1,000, stack trace ≤ 32,000, app version ≤ 64, severity ≤ 32, breadcrumbs ≤ 128 KB, environment ≤ 64 KB); `ck_telemetry_snapshots_size` (session ≤ 200, device ≤ 200, event type ≤ 100, metadata ≤ 64 KB). JSON sizes are `octet_length(col::text)`.
- Views `view_crash_aggregates`, `view_telemetry_errors_aggregates`: `security_invoker = true` (the underlying admin-only row rules apply to the caller: admins see aggregates, everyone else nothing); no anon privileges; authenticated SELECT only.
- `daemon_status` (single fixed-id row): anon INSERT/UPDATE limited to id `00000000-0000-0000-0000-000000000000`, public SELECT; unchanged, by design.
- `feature_flags`: public SELECT (unchanged, owner default 2026-12-24); admin manage policy `feature_flags_admin_manage` (ALL, `TO authenticated`, admin role check).
- `admin_audit_logs`: written by the `shopify-webhook` replay branch (`action = 'webhook_replay'`, `admin_id = target_user_id = <admin id>`, `reason = <shopify_event_id>`); see §7.E.

**Ownership note (2026-12-25):** the tables in this Telemetry & Logging section, and the device, preset, session, crew, scene and push-token tables, belong to the SK8Lytz phone app. They are documented here because they share this Supabase project, but this website never changes them (CLAUDE.md § Scope).

### Database Functions: Execute Rights (migration `20261224180000_harden_definer_function_access.sql`, 2026-12-24)
`chore/backend-security-hardening` Batch 2; rollback `docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql`.
- The owner-rights (SECURITY DEFINER) functions rewritten in that migration have a fixed `search_path = ''` with schema-qualified names, and only the logged-out-callable ones below stay executable by everyone, on purpose. Older owner-rights functions keep their earlier settings; their review is tracked in the ledger. (Corrected 2026-12-24: this line used to say "every" and "none".)
- Logged-out callable by design: `increment_scene_download` / `increment_scene_upvote` (public scenes only) and `flush_telemetry` (logged-out payloads up to 16 KB; the logged-in branch updates the caller's own stats). One further function is unchanged for now (tracked in the ledger). Three PostGIS built-ins are vendor-owned.
- Logged-in only: `delete_account()` (self only), `is_admin()` (used by authenticated-only policies), `resolve_crash_signature` / `resolve_telemetry_error` (admin check; the resolver is always the caller), `get_nearby_push_tokens` (crew session leader only, at most 200 rows), `get_active_schema_tables()` (admin only; Hub backup export), `upsert_group_with_devices` (login plus group-owner check).
- Trigger helpers `handle_new_user`, `handle_auto_promotion` and the event-trigger helper `rls_auto_enable`: executable by `service_role` only; triggers fire regardless of execute rights.
- Rule for new functions in `public`: state execute rights explicitly (`REVOKE EXECUTE ... FROM PUBLIC, anon` unless logged-out access is intended). The platform default is left as it is (decided 2026-12-24, `chore/backend-security-followups` Batch 2), so the revoke belongs in the same migration that creates the function. Check with `scripts/db-rights-audit.sql` (section 4 lists every function open to everyone or to logged-out callers; compare it with this section).

### Table Rights & Defaults (migration `20261224230000_tighten_default_rights.sql`, 2026-12-24)
`chore/backend-security-followups` Batch 2; plan `docs/plans/chore-backend-security-followups-pass2.md`; rollback: Batch 2 section of `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (owner only).
- **Never-used rights removed:** the logged-out (`anon`) and logged-in (`authenticated`) roles hold no `TRUNCATE`, `REFERENCES`, `TRIGGER` or `MAINTAIN` on any app table owned by the migration role.
- **Logged-out writes follow the rules:** `anon` keeps `INSERT`/`UPDATE`/`DELETE` on a table only where a row-security rule for that command names `anon` or `public` (or covers all commands). Wherever `anon` keeps `INSERT`, it also keeps `UPDATE`, because an insert-or-update (upsert) request needs the update right even when no row conflicts.
- **Defaults for new tables** the migration role creates in `public`: `anon` read only; `authenticated` read, insert, update, delete; `service_role` and the owner keep every right. A new table that logged-out callers must write therefore needs an explicit `GRANT INSERT [, UPDATE] ... TO anon` next to its policy in the same migration (otherwise the write fails with a permission error).
- **Unchanged:** `SELECT` for both roles, the service and owner roles, every policy, every row-security flag, views, sequences and functions. Logged-in write rights are unchanged (their review is tracked in the ledger).
- **Platform-owned relations** (owned by a platform role, not ours) cannot be changed by the migration role; this is recorded as an accepted limit.
- **Extensions:** two platform extensions are registered in `public` and cannot be relocated in place; decision: leave them where they are (accepted advisor note).
- **Check:** `npx supabase db query --linked -f scripts/db-rights-audit.sql` (read-only). Section 1 (rule-backed rights missing) must be `0`; sections 2 (never-used rights held) and 3 (logged-out write right without a rule) must be empty; section 0 prints the policy count and fingerprint.

### Read Access (migration `20261225010000_review_read_access.sql`, 2026-12-24)
`chore/backend-security-followups` Batch 3; plan `docs/plans/chore-backend-security-followups-pass3.md`; rollback: Batch 3 section of `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (owner only).
- **Admin-only tables:** `shopify_webhook_logs` (read), `tipz` and `app_settings` (all actions) are visible and writable only to accounts whose profile role is `admin` (`is_admin()`). The service role (edge functions) is unaffected. Every Hub login is an admin account (owner confirmed 2026-12-24); a non-admin login sees these screens empty, and its writes are refused.
- **Telemetry account:** the Batch 3 trigger was removed on 2026-12-25 (SK8Lytz phone-app table; owner's choice).
- **Intended-public register** (owner confirmed 2026-12-24; readable without a login by design): the spot directory (`skate_spots`, one public read rule) and its session times (`spot_sessions`), curated picks (`sk8lytz_picks`), the active product catalog (`product_catalog`, active rows only), user-shared content marked public (`shared_scenes`, public rows only), the daemon's single status row (`daemon_status`) and feature switches (`feature_flags`). Any other table that becomes readable without a login must be added here in the same task; `scripts/db-rights-audit.sql` section 11 lists them.
- **Check:** audit section 10 lists every remaining blanket rule (any account, condition `true`); section 11 lists every rule readable without a login. Compare both with this section; the other entries are tracked in the ledger.

### Business Table Access (migration `20261225160000_restrict_business_tables_to_admin.sql`, 2026-12-24)
`fix/security-must-fix` Batch 1; plan `docs/plans/fix-security-must-fix-pass1.md`; rollback `docs/plans/fix-security-must-fix_ROLLBACK.sql` (owner only). Applied with `npx supabase db query --linked -f` after a rolled-back rehearsal.
- **Admin-only Hub business tables (24):** `cyclez`, `full_landed_costs`, `inventory_adjustments_log`, `inventory_consumption`, `inventory_snapshots`, `label_designs`, `label_templates`, `pack_ship_sops`, `print_queue`, `product_recipes`, `production_sops`, `projectz`, `raw_orders`, `raw_parcel_items`, `raw_parcel_summary`, `sales_ledger`, `sop_archives`, `storefront_aliases`, `tagz`, `task_activity`, `task_comments`, `taskz`, `teams`, `work_orders`. Only accounts whose profile role is `admin` (`(SELECT public.is_admin())`) pass; logged-out callers have no rule; the service role (edge functions) ignores row rules and is unaffected.
- **Rule shapes (same commands as before, only the condition changed):** 21 tables carry one `<table>_admin_all` rule (`FOR ALL`, admin check in both the row condition and the write check). `inventory_snapshots` has `_admin_select`, `_admin_insert`, `_admin_delete` (no change rule); `label_templates` has `_admin_select`, `_admin_insert`, `_admin_update`, `_admin_delete`; `sop_archives` has `_admin_select`, `_admin_insert`. All `PERMISSIVE`, `TO authenticated`.
- **Behaviour for a non-admin login:** reads return empty lists (not errors), writes are refused, and live updates for these tables stop arriving. Every Hub login is an admin account (owner confirmed again 2026-12-24). Non-admin accounts, including any account created through SK8Lytz phone-app sign-up, cannot read these tables.
- **Tests:** `tests/business-tables-admin-migration.test.js` (source-reading, rule mirror, rollback round trip).

### SOP Media Bucket Access (migration `20261225170000_restrict_sop_media_to_admin.sql`, 2026-12-25)
`fix/security-must-fix` Batch 3; plan `docs/plans/fix-security-must-fix-pass3.md`; rollback `docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql` (owner only). Applied with `npx supabase db query --linked -f` after a rolled-back rehearsal.
- **Bucket `sop-media` (public read):** picture, PDF and video links stay readable by anyone with the link (bucket `public = true`, unchanged). Listing, adding, changing (move, replace) and removing files on `storage.objects` are admin-only through four rules, all `PERMISSIVE TO authenticated` with `(bucket_id = 'sop-media') AND (SELECT public.is_admin())`: `sop_media_admin_select` (USING), `sop_media_admin_insert` (WITH CHECK), `sop_media_admin_update` (USING and WITH CHECK, so a file cannot be moved out of the bucket by this rule) and `sop_media_admin_delete` (USING). Non-admin and logged-out callers get nothing.
- **Callers:** Hub SOP media picker and direct SOP uploads (`packerz-module.js`, `production-module.js`, admin session). The phone capture page (`tools/remote-capture.html`) uploads with a one-file `createSignedUploadUrl` token issued by the admin Hub, so it needs no rule of its own.
- **Tests:** `tests/sop-media-admin-migration.test.js` (source-reading, rule mirror, rollback round trip).

### Task Engine (ERP Command Center)
- `projectz`: Top-level Asana-style hierarchical container for tracking initiatives. Fields: `title`, `color_hex`, `visibility`, `health_status`, `is_archived`.
- `teams`, `team_members`: Identity architecture grouping users for assignments. (`is_archived` flags soft-deleted states).
- `cyclez` (Sections): Repurposed as Asana-style "Sections" to vertically group tasks within a project or list. (`assigned_to_id`, `start_date`, `end_date`, `assigned_team_id`, `project_id`, `metadata`, `is_archived`). **Constraint:** partial unique index `idx_cyclez_system_sections` on `lower(title)` WHERE `lower(title) IN ('packerz','batchez','layerz')` AND `assigned_to_id IS NULL` AND `assigned_team_id IS NULL` AND `project_id IS NULL` AND `is_archived IS NOT TRUE` — enforces at most one active system-managed section per title (Packerz/Batchez/Layerz), closing a check-then-act duplicate-row race in `window.teGetOrCreateSectionId` (fix/cyclez-packerz-section-duplication-race, 2026-07-24). Arbitrary user/project/personal sections (which always have at least one owner column set) are unaffected.
- `taskz`: Core dependency matrix linking tasks to physical modules (`project_id`, `cycle_id`, `personal_cycle_id`, `linked_module`, `estimated_minutes`, `is_archived`). **Constraint:** partial unique index `idx_taskz_packerz_linked_order_id` on `(metadata->>'linked_order_id')` WHERE `metadata->>'type' = 'packerz'` AND `is_archived IS NOT TRUE` — enforces at most one active Packerz fulfillment task per linked order, closing a check-then-act duplicate-row race in `window.teEnsureFulfillmentTasks` (fix/taskz-packerz-duplication-race, 2026-07-24).
- `task_dependencies`, `task_comments`, `task_activity`: Relational hooks for blocking, rich text threading, and immutable state-change audits.
- `task_templates`, `template_subtasks`: Process Street scaffolding for generating dynamic SOPs.

### Hub Phone-Link Access (migration `20261226213735_hub_link_authorization.sql`, 2026-12-26)
`fix/hub-followups` Batch 2; plan `docs/plans/fix-hub-followups-pass2.md`; rollback `docs/plans/fix-hub-followups_ROLLBACK.sql` (owner only). Applied with `npx supabase db query --linked -f` after a rolled-back dry run; website objects only (the SK8Lytz phone app uses neither link type, owner confirmed 2026-12-26).
- **`public.phone_links`** (website): `topic` text primary key (CHECK `^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$`), `created_by` uuid (default `auth.uid()`), `created_at` timestamptz (default `now()`), `expires_at` timestamptz (default `now() + 4 hours 10 minutes`, CHECK at most 5 hours after creation). Row rules on; one rule `phone_links_admin_all` (`FOR ALL TO authenticated`, `(SELECT public.is_admin())` in both checks). Rights: logged-out none; logged-in `SELECT`, `DELETE` and `INSERT (topic)` only (no update; owner and expiry are set by the server). Skipped by the XLSX backup (`IGNORED_TABLES`): its rows are temporary and never worth restoring.
- **`public.phone_link_is_live()`** (website): no argument, `STABLE SECURITY DEFINER SET search_path = ''`; true only when the current realtime join topic (`realtime.topic()`) has an unexpired `phone_links` row. `EXECUTE` for `anon` and `authenticated` only (revoked from `PUBLIC`).
- **`realtime.messages` rules** (shared platform table): `phone_link_receive` (`FOR SELECT`) and `phone_link_send` (`FOR INSERT`), `TO anon, authenticated`, condition `extension = 'broadcast'` AND the topic matches the link shape AND `(SELECT public.phone_link_is_live())`.
- **Tests:** `tests/phone-link-migration.test.js` (source-reading, self-check pins, rollback round trip), `tests/pairing-link-authorization.test.js` (every link channel opens with checked access).

---

## 🛡️ 4. Supabase Disaster Recovery & Backups
* **Native Client-Side Backups & Sandbox Restoration:** The NEXUZ `Brainz` panel houses a dedicated `Backup & Restore` UI. It allows generating `.xlsx` snapshot exports of all critical ledgers. Furthermore, it enforces a strict 3-stage restoration protocol:
  1. **Sandbox Staging (` importBackupFileTest `):** Backups must first be uploaded via the Test File input to render in the UI, allowing operators to visually inspect the payload data on screen without writing to the live DB.
  2. **Table Targeting:** The operator manually selects exactly which tables (e.g. `sales_ledger`, `inventory_consumption`) should be overwritten from the snapshot checkboxes.
  3. **Live Restore Execution (` click_executeRestore `):** The authoritative execution gate. Warning: This is an unrecoverable overwrite of the live Supabase tables based on the selected `.xlsx` sheets. For `sales_ledger` this restores `actual_shipping_cost` and `postage_source` together as they were at backup time (a fifth, owner-initiated writer of both; accepted as authoritative, owner Q-B2-8, no guard). A NULL source is an omitted cell in the export and is simply absent on re-import (`sheet_to_json` has no `defval`), so the upsert never sends `''` (which the CHECK would reject loudly).
* **Automated Point-in-Time Recovery (PITR):** Supabase inherently takes daily physical database backups. A full catastrophic state can be restored via the Supabase Hub.
* **Backup prerequisites (2026-12-26 lesson):** NEXUZ → BRAINZ **💾 FULL SQL BACKUP** is a database dump run by the local engine (`START_NEO_ENGINE.bat` → `node tools/local-engine.js`, port 4000; click **CONNECT ENGINE** first). The engine calls `supabase db dump`, which needs **Docker Desktop running** ("Engine running"); without it the dump fails and writes empty files. A good backup is two files in `supabase/dumps/` (schema about 0.5 MB, data about 15 MB) and the data file starts with `SET session_replication_role = 'replica'` (the restore hardening for the circular foreign key on `taskz`). **⬇️ EXPORT BACKUP (XLSX)** is separate: it reads every `APP_TABLES` table in the browser; it stops if the database has a table the client does not list, and (since `feat/profit-numbers-fix` batch 2) skips, with a note, a listed table that does not exist yet. A batch that adds a table therefore takes its backup first and ships soon after the migration, because the old live client refuses the XLSX export until the new list ships. **Every new table must go on `APP_TABLES` (backed up) or `IGNORED_TABLES` (skipped) in the same batch** (2026-12-28 lesson: `phone_links` shipped on neither list on 2026-12-26 and the XLSX export stopped for two days until `d09b98d` put it on the skip list; `tests/backup-schema.test.js` pins both entries).
* **Hard Data Exports (Monthly CSV):** Core master ledgers (`sales_ledger`, `inventory_consumption`, `product_recipes`) should be exported manually to CSV once a month and stored in `OneDrive - Neogleamz`. This acts as an un-locked local safety net away from enterprise SAAS constraints.
* **CLI Migration History (do NOT `db push`):** The remote migration history does not match the local `supabase/migrations/` folder (most DDL was applied via the Dashboard or `db query --linked`). `npx supabase db push` is therefore **forbidden**: it would try to replay migrations such as `00000000000000_schema.sql`. Apply approved DDL only with `npx supabase db query --linked -f <file>` (see the Applying DDL bullet above and CLAUDE.md § Database changes & deploys). Repairing the history (`npx supabase migration repair --status applied <ids>`) is tracked as the ledger task `chore/migration-history-repair` and runs only on the owner's explicit yes.

---

## 🏗️ 5. Module & Hub Architecture Reference
For a complete, canonical page-by-page and element-by-element breakdown of the A.I. Hub (NEXUZ, STOCKPILEZ, MAKERZ, FULFILLZ, REVENUEZ, SOCIALZ) and their underlying algorithms, please consult the dedicated architecture documentation at: docs/master_reference.md.

---

## 🏗️ 6. Comprehensive UI DOM Binding Dictionary (Element Authority)
To strictly enforce standard Vanilla JS interaction mapping within `index.html`, this directory outlines the precise intent of every functional DOM Pane, Modal Overlay, and Action button currently active. DO NOT duplicate these elements.

### A. Global Modals (Overlays) & Logic Matrix
*All modal overlays must use `class="modal-overlay"`, strict `z-index` layering, and absolute/fixed centering to ensure responsive execution.*
- **Exception, native `<dialog>`:** `profitForensiczModal` (PROFIT FORENSICZ, opened from the STATZ hub KPI rows and STATZ pane KPI cards via `openKPIReport` -> `window.openProfitForensicz`) is a native `<dialog>` opened with `showModal()` (owner decision Q-M). It lives in the top layer (ignores `z-index`), gets native focus trapping and an inert background, and sits above the Sandbox, so its "Open in Sandbox" button closes the dialog first and resumes on `neogleamz:sandbox-closed`. Header actions: `Export CSV` (green, `executeWithButtonAction` Exporting... → Exported!), `Print P&L`, `Close` (red). Export CSV is rendered since 2026-12-23 (production sign-ups and anonymous sign-ins confirmed disabled; flip `PF_EXPORT_ENABLED` back to `false` if either is ever re-enabled). The Order Ledger row opens the `ORDER X-RAY` drawer (`Close X-Ray`, `Prev`, `Next`, `Open in Sandbox`, `Copy summary`). The drawer's **Label cost** section (B4e, plan `docs/plans/feat-label-cost-source-3.md`; `data-pf-ref="xr-label-wrap"`, input `#pfLabelAmount`, buttons `#pfLabelSaveBtn` "Save label cost" (`click_pfSaveLabelCost`) and `#pfLabelNoneBtn` "No label was needed" (`click_pfMarkNoLabel`), in-drawer `role="status"` message `xr-label-msg`, Enter in the box presses Save) writes only `sales_ledger.actual_shipping_cost` + `postage_source` (`manual` for a typed cost, `not_required` for no label, NULL only on cleared sibling rows): strict cents via `parseBillingAmountCents` (> $0, max $500.00), validated before the `executeWithButtonAction` mutex (Saving... → Saved!); target row = the non-voided, non-donor `isFirstRow` row, else the first such row by (`line_item_id`, `id`); every other costed row is cleared first and the target written last; an order holding a `billing_csv` / `etsy_statement` / unrecognised cost is refused ("locked here"); replacing a legacy-NULL / `label_tag` / `manual` cost asks a `window.confirm` "Replace it?" question; a fresh read inside the mutex must match the pre-check fingerprint, and every row update is a compare-and-set (`eq id` + old cost + old source, `.select('id')`; 0 rows = conflict, stop, refresh, tell the user). Engine helpers (`neogleamz-engine.js`, `ORDER POSTAGE ENTRY` sentinel block): `parseLabelCostInput`, `buildOrderPostagePlan`, `getCachedOrderPostageRows`, `fetchOrderPostageRows`, `commitOrderPostagePlan`. After a save: in-memory `salesDB` rows patched, then `renderSalesTable()` (new `processedSalesDB`, journal rebuild), `updateHubStats`, and the section re-renders; the success text states the previous total ("Before: $X") and one `sysLog` line records old/new totals. Stored `net_profit` is not rewritten (owner Q-B3-7). **Phase 2 (plan `docs/plans/feat-profit-forensicz-phase-2-1.md`, client-side only):** date presets `All time`, `YTD`, `90 days`, `30 days`, `This quarter`, `Last quarter` (calendar quarters, local time) and `Custom` (toggles `#pfRangePanel`: `#pfRangeFrom` / `#pfRangeTo` date inputs, `#pfRangeApplyBtn` "Apply range" (`click_pfRangeApply`), in-panel `role="status"` message; a blank, impossible, out-of-range (2000-2100) or reversed date changes nothing and shows a fixed message; Enter in a date box presses Apply). Search filters in `#pfSearch` (cheat sheet: `<details>` "Search filters"; warning line `#pfQueryHint`): `name:value` pieces ANDed with plain words, max 8: money `net` `gross` `charges` `residual` (signed) and `fees` `postage` `cogs` `refunds` `tax` (positive amounts), each `=`/`<`/`<=`/`>`/`>=` or `a..b`; `units`; `type` (allowlisted slug or slug word, `other`; matches any line type); `ch`/`channel` (`shopify` = `web`); `state` (US 2-letter code or hyphenated name; `unknown`, with `other` kept as an alias; matches the stored ship-to state and is set aside with a hint while the states are not loaded); `flag`; `month` (`YYYY-MM` or a range); `quarter`/`q` (`2026q2`); `date` (`YYYY-MM-DD`, comparator or range); `sku` / `recipe` / `order` (1-40 characters, substring). A misspelled filter (1-12 letters before the colon) or a bad value is NOT applied, a fixed-text line explains why, and Export CSV and Print P&L pause ("Fix or remove the highlighted search filter first.") until it is fixed (the hint says Copy summary still works); a pending 150 ms search is applied before Export, Print and Open in Sandbox. **GROUP BY** panel (`click_pfGroup`: No grouping / Month / Product / Channel / Type / State; template `#pfTplPivotRow`, row button `click_pfGroupRow` carrying only an integer `data-pf-gidx`): Month newest first (Undated last), Product = each order's lead line (largest revenue, then COGS), Type = the main (carrier) line, State = US state or "Other / unknown" (country must be United States / US / USA; NULL or any other country is Other); rows gross high to low, more than 200 groups fold into a non-clickable "All other (n groups)" row; the footer total (`data-pf-ref="pivot-foot-label"`) sums every group and equals the Penny Bridge; while a group is drilled the footer reads "All groups (before drill-in)" on screen and in Print P&L, because the bridge then shows only the drilled group. Clicking a group row drills the whole dialog into it (removable `Group:` chip, click again to clear; a drill that disappears after a refresh is dropped with an info message, and a drilled group that falls into "All other" after a refresh is cleared with its own message); the group-by choice is a view mode kept by Clear all. Escape steps back one level per press: X-Ray, Custom panel, COMPARE PERIODS, SAVED VIEWS, TAX BY STATE, drill, search text, then closes. Export CSV exports exactly the current scope (same 19 columns) and names the file `profit-forensicz-YYYY-MM-DD-filtered.csv` whenever a range, search, flag or drill is active. Print P&L adds the drill to the scope line and the group table when a grouping is chosen. Markup, scoped CSS and four `<template>`s sit between the `PF:BEGIN` / `PF:END` comments in `index.html`; all dynamic content uses `textContent`.
- `sandboxDataModal`: The primary safety gate for IMPORTZ. Must execute `customCommitFn` instead of blindly overwriting databases to guarantee explicit user staging.
- `stockzAuditModal`: The WebBluetooth/WebRTC scanner UI for STOCKZ (Inventory Audit & Supply Chain Planning Console). Requires physical `#stockzAuditLocalReader` strictly typed with `{aspectRatio: 1.0}` to prevent iOS zoom malfunctions. (Legacy alias: `window.openCycleCountManager()`/`window.closeCycleCountManager()` in `assets/js/inventory-module.js:2148-2154` forward to `window.openStockzAuditModal('', 'audit')`/`window.closeStockzAuditModal()` for backward-compatible call sites — no `cycleCountManagerModal` DOM element exists.)
- `archiveExplorerModal`: Handles Soft-Delete recovery via nested `.archive-card` elements. Uses `.btn-red-muted` to prevent accidental hard wipes.
- `sopMasterModal`: The core editor for standard operating procedures (MAKERZ). Controls structural `#sopRowsContainer`.
- `velocityzModal`: The financial forecast UI embedded within STOCKZ grids.
- `aliasModal`: The data dictionary mapping modal translating 3rd-party Shopify SKUs to native internal representations.
- **A.I. CFO Simulation Modals**: `ceoAddModal`, `ceoBundleModal`, `ceoCustomModal`. Used exclusively inside REVENUEZ to append temporary theoretical nodes to the `true-profit-waterfall` canvas.
- **Print & Label Modals**: `manualPrintModal`, `finalizePrintModal`, `labelzDesignerModal`, `paperProfileModal`. Bridges the browser strictly to the external PrintNode API ecosystem.
- **Workflow & Fulfill Modals**: `newWOModal` (instantiates batches), `finalizeWoModal` (commits physical inventory deductions), `multiBatchOrderModal`, `batchOrderReportModal`.
- **CRM Modals**: `skater-modal` (Socialz CRM card), `ltv-metrics-modal` (lifetime value visualizer).
- **Documentation & Helper Modals**: `tipzModal`, `packerzArchiveModal`, `packerzSopViewerModal`, `sopCameraModal`, `sopTokenGuideModal`, `sopMediaPickerModal`, `sopAuditLogModal`, `globalRegexPlaygroundModalContainer`.

### A2. Global Header Status Elements
- **`#liveSyncStatus`** (Live Sync Status Label): non-interactive `<span class="status-bar ..." role="status" aria-live="polite">`, first child of `.top-controls`, before `#btnUnmappedSkuAlert`. Owner: `assets/js/system-realtime-sync.js` (`setIndicator`). Hidden on the login screen and after sign-out. Fixed texts only, written via `textContent`; state via `className` + `data-state`; `title` = "Last synced hh:mm:ss". No button, no `data-click` token, no DB values. States: `initial` "Live updates: connecting..." (`status-idle`); `connected` "Live" (`mod-success`); `reconnecting` "Live updates paused, reconnecting..." (`mod-working`); `refreshing` "Refreshing orders..." (`mod-working`, during a catch-up after a 2+ minute gap); `error` "Live updates offline, still retrying. Orders may be out of date." (`mod-error`, third failed attempt or a failed catch-up); `offline` "Offline. Will reconnect when the network returns." (`mod-error`). Visibility is toggled with the `hidden` property plus inline `display`, because the `mod-*` classes set `display:block`.

### B. Hub-by-Hub Structural Pane Directory
*The foundational Executive Panes `id="pane..."` that control visibility routing within the main workspace.*

#### 1. NEXUZ (The Command Center)
> Pane ids corrected 2026-07-17 — see tools/nomenclature-registry.json for the full
> legacy-alias record (these ids carry the legacy "Nexl" term by design; see D2).
> The NEXUZ tab button's token is `click_switchTab_nexl` and its landing id is `nexlHubLanding`, so console and diagnostics lines say "nexl" for NEXUZ.
- **`paneNexlBrainz` (on-screen header and landing card: BRAINZ, "System Operations: Vault backups and force calc."; formerly described here as "A.I. Terminal")**:
  - Houses the `#agentTerminal` text UI (`.btn-green` `EXECUTE`).
  - **☁️ Backup & Restore card**: **⬇️ EXPORT BACKUP (XLSX)** (`btnExportBackup`, `click_executeExport`) first calls `get_active_schema_tables()`, which is **admin-only** since 2026-12-24 (a non-admin gets the existing "Export Error" path); **FULL SQL BACKUP** (`btnSqlBackup`) uses the local engine.
- **`paneNexlImportz` (Data Sync)**:
  - Contains distinct `.import-card` blocks. Forces uploaded payload data strings sequentially into the `sandboxDataModal` for deduplication.
- **`paneNexlSalez` (Ledger)**:
  - Strictly Read-Only interface. Renders inbound logic via collapsible classes: `.salez-record` (Standard), `.replacement-row` (Warranty), and `.refund-row` (Ghost Revenue).
  - **🪝 Webhooks Manager card** (`index.html` ~3051-3060): **⚡ FORCE SYNC** opens `force-sync-modal` ("⚡ FORCE SYNC ORDER": `forceSyncInput` + `btnForceSyncSubmit` "🚀 SYNC NOW" → `shopify-force-sync`); **OPEN MANAGER** opens the "🪝 Webhook Events Log" (`#webhooksModal`, `btnManuallyRunWebhook` "Manually Run Selected" = admin replay through `shopify-webhook`). These live here, not in REVENUEZ → ORDERZ (location documented 2026-12-24).
  - **🔗 SKU Alias Manager card**: **🔄 SYNC CATALOG** (`btnTriggerShopifyCatalogSync`) calls `shopify-force-sync` with `{ sync_catalog: true }`. 
  - **CHANNEL FEES card** (`#chFeeCard`, after 💳 SHOPIFY BILLING CSV; added 2026-12-27, `feat/profit-numbers-fix` Batch 3; code in the `CHANNEL FEES PANEL` section of `system-tools-module.js`): lists `channel_fee_rates` (channel · percent · flat · effective date · note; the latest row dated on or before today per channel is marked **Current**) and adds rates through a form (Channel, Percent fee (%), Flat fee ($ per order), Effective from (2000-01-01 up to 366 days ahead), Note ≤ 120 chars) with **SAVE RATE** (`chFeeAddRateBtn`, `click_chFeeAddRate`, SAVE RATE → SAVING... → ✅ SAVED via `executeWithButtonAction`). Percent is typed as a percent and stored as a fraction. Append-only: no edit or delete control. States: Loading ("Loading rates..."), Error (banner "Rate table unavailable" / "Using built-in defaults" + **RETRY** `chFeeRetryBtn`, `click_chFeeRetry`), Empty ("No custom rates, built-in defaults apply"), Success. Save errors show fixed messages chosen by error code (duplicate channel + date, admin only, generic). After a save it reloads the rates, then repaints the card, `renderSalesTable()` and `renderAnalyticsDashboard()`; it also repaints on every `neogleamz:processed-sales` event without rebuilding the form.

#### 2. STOCKPILEZ (Inventory Logistics)
- **`panePipeline` (DATAZ)**:
  - The Raw Goods system of truth database. Uses `.btn-blue` forms to declare native SKU limits (`ROP`).
- **`paneSimple` (EDITZ)**:
  - Value adjuster matrix utilizing inline `.btn-orange` logic.
- **`paneInventory` (STOCKZ)**:
  - The real-time interactive lifecycle module. Integrates explicit `velocityzModal` charting and hosts the high-fidelity `stockzAuditModal` (Inventory Audit & Supply Chain Planning Console) — the live WebBluetooth/WebRTC scanner UI for STOCKZ (accessible via the compatibility aliases `window.openCycleCountManager()`/`window.closeCycleCountManager()`) — which secures calculated adjustments with physical-count-driven math, sliders for ROP, and WebRTC real-time phone scans.

#### 3. MAKERZ (Production Ecosystem)
- **`paneProdBuilder` (RECIPEZ)**:
  - Contains `recipeActionModal` triggers to actively map Raw Goods arrays against Final SKUs, and to create and delete recipes (delete is refused for a recipe with sales history; failures show a fixed message and keep the modal open).
  - Integrates the `Recipe Integrity Manager` (`recipeManagerModal`) which utilizes an intelligent "Fix All" bulk-predictions loop (`window.applyAllRecipeSuggestions`) to iteratively fuzzy-match and auto-repair orphaned Component Keys dynamically before committing changes back to the Supabase layer.
  - `#recipeSearchInput` / `#recipeSearchEmptyState`: client-side live filter (`window.filterRecipeList`) over recipe names, case-insensitive substring match, applied simultaneously across all 4 recipe categories (RETAIL, SUB-ASSEMBLIES, 3D PRINTS, CUSTOM LABELZ). No DB write; restores prior category collapse/expand state on clear; shows `#recipeSearchEmptyState` when zero matches.
- **`paneProdControl` (BATCHEZ)**:
  - Controls work order states (Pending, Core Processing).
- **`paneProdPrint` (LAYERZ)**:
  - Top-tier logical progression managing SOP executions (`sopMasterModal`).

#### 4. FULFILLZ (Logistics Assembly)
- **`paneFulfillzPackerz` (PACKERZ)**:
  - Renders Read-Only arrays of `[IMG]` and `[BARCODE]` tokens driven by `#sopRowsContainer`.
- **`paneFulfillzBarcodz` (BARCODZ)**:
  - Centralizes native layout for QR and Code128 generation logic.
- **`paneFulfillzLabelz` (LABELZ)**:
  - Form routes the `labelzDesignerModal` visualizer.

#### 5. REVENUEZ (Financial Ops)
- **`paneSalezBridge` (ORDERZ)**:
  - Header **ACTUAL NET** button (`click_openProfitForensicz`, `data-pf-lens="net"`, since 2026-12-28) opens PROFIT FORENSICZ on Net Profit, All time; the old Actual Net popup and its list code were retired. **SANDBOX NET** opens the Sandbox (unchanged).
  - High-level synchronization bridge mapping sales to physical tasks.
  - Ledger table column 18 is **Fee basis** (`data-sortcol="fbasis"`, since 2026-12-27; it replaced the never-filled "Actual Payout" column): a `.fee-basis-badge` (`data-fee-basis` actual / report / estimated; text Actual / Report / Estimated) on each order's carrier row from the engine's `engineParts.feeBasis`, blank on other rows. The Stripe/eBay fee cell tooltip is fixed text per basis. Database text in the rows and in the unmapped-SKU "Map SKU" buttons is HTML-escaped before the single `safeHTML` assignment.
- **`paneSalezAnalyticz` (STATZ)**:
  - Chart cards (`.chart-container`, inline-styled; no CSS rule) are repainted through `destroyChartOn`, which destroys the tracked Chart.js instance and any `Chart.getChart` leftover before every new chart, to prevent ghosting. The chart row (`.analytics-charts`) shows the monthly chart, the Profit Bridge card and the Expense Distribution doughnut side by side on wide screens, with the chart box height capped (`.statz-chart-box`, clamp 240-440 px) so the row follows the bridge; below 1280 px the chart spans the row above the other two, and below 700 px everything stacks. Grid children reset `min-width` so a chart can shrink back after a resize.
  - STATZ hub card rows (ids `statStatz*`) read `window.salesEngineTotals`: **Gross Revenue (ex-tax)** (`grossExTax` = engine captured − (tax collected − tax refunded), `data-kpi-id="statRevenuezGross"`), **Net Profit** (`statRevenuezNet`), **Return on COGS** (net ÷ COGS, `statRevenuezROI`), **Net per Unit Sold** (net ÷ `unitsKept` = Standard + Exchange Replacement + Refund units, `statRevenuezYield`), **COGS (Frozen at Sale)** (`statRevenuezCogs`). Values stay `--` until the engine has run, and repaint on `neogleamz:processed-sales` (dispatched by `renderSalesTable()`). ORDERZ Unit Vol Deployed / Warranty Burden keep the legacy `totals.units`.
  - Pane KPI cards: **Gross Revenue (ex-tax)** (`#kpiTotalRev`, same number as the hub row), **Net Profit** (`#kpiTotalProfit`; was "Estimated Profit (Net)" until 2026-12-28), **Raw Parts On Hand** (`#kpiRawInv`, `statRevenuezRaw` on-hand report), Built Product Assets.
  - **LABEL COSTS hub line** (`#statStatzLabelRow` row / `#statStatzLabelNote` value, after the COGS row): a **passive** `.kpi-row` (no `data-click`, no `role`, no `tabindex`; shown/hidden with `style.display` because `.kpi-row` sets `display:flex`). Painted by `paintLabelCostAging` in `profit-forensicz-module.js` after every idle journal build (so it repaints on `neogleamz:processed-sales`, zero-refresh). States: hidden while loading and while nothing has lapsed (`clear`/`gaps`); `N missing since YYYY-MM-DD` (`lapsed`) or `None on file` (`never`) with the full sentence in the `title`; `Check unavailable` (tooltip "The label-cost check could not run. Open PROFIT FORENSICZ for details.") when the build fails. Derived by `ProfitForensicz.labelCostAging(journal)` over all orders (ignores dialog filters): the date is the **order date** of the newest order whose postage is Recorded, not the day the cost was entered (no column stores that; B4h); "since" counts `nolabel` orders dated strictly after it. The same aging sentence is appended to the PROFIT FORENSICZ Red Flagz "Shipped with no label cost" subtext. Text via `textContent` from fixed templates only.
  - **PROFIT FORENSICZ**: the five hub rows (`statRevenuezGross/Net/ROI/Yield/Cogs`, keyboard-operable `role="button"`) and the Gross/Net pane cards open `profitForensiczModal` through `openKPIReport` (always All time, no filters; if the module or native `<dialog>` is missing, the KPI report window shows a plain "unavailable" message instead (since 2026-12-28; the legacy Gross/Net generators were retired)). `statRevenuezRaw` keeps the on-hand parts report. The pane **Profit Bridge** card (`#statzCompactWalk`, since 2026-12-28; it replaced the Profit Waterfall chart) is built by `ProfitForensicz.renderCompactWalk`: the dialog's eight Penny Bridge rows as `button.pf-cwrow` (`data-click="click_openProfitForensicz"`, `data-pf-lens="net"`, `data-pf-focus=<row key>`, 48 px) with the same text as the dialog at All time, plus the residual line; a row click opens the dialog on that focus. The trends card (`#trendsChartTitle` "Monthly Gross Revenue vs. Net Profit") plots clustered monthly bars from `ProfitForensicz.monthlySeries` (an Undated bar only when non-zero, so the months sum to the bridge); a month bar click opens the dialog with `month:YYYY-MM` in the search box (regex-checked). Pane states: Loading ("Waiting for the sales ledger..." with `--` rows), Empty ("No orders yet"), Error (text line plus engine Gross ex-tax, COGS and Net; the trends card falls back to the daily "Revenue vs. Profit Trends" line), Success. The pane repaints on `neogleamz:processed-sales` only while visible (50 ms debounce). The expense doughnut reads the same journal. `openProfitForensicz` accepts validated `focus` (focus keys), `range` (range keys except custom) and a `month:YYYY-MM` `query`; `click_openProfitForensicz` passes a `data-pf-focus` only when it is a valid key. Inside the dialog every number (walk, tiles, headline, ledger, totals row, CSV, print) comes from one resolver, `ProfitForensicz.resolveScope` (range + search filters, then Red Flag, then group drill); the ledger totals row always equals the Penny Bridge to the cent. **Red Flagz (8, in chip order):** `lost` (critical, engine net below $0), `noreconcile` (critical, journal residual not $0), `unknowntype` (critical, a line's `transaction_type` is non-blank and outside the engine allowlist), `nolabel` (warning, shipped revenue order with no label cost), `drift` (warning, every row has a numeric stored `net_profit` and their sum differs from the engine net by more than 5 cents; expected on older orders and on any order whose label cost was typed in the X-Ray Label cost box, because that box leaves stored `net_profit` alone; CEO and SIMULATORZ read the stored value), `taxcostonly` (warning, the carrier line is a cost-only type such as Gift or Warranty and sales tax was collected), `cogsfallback` (info, COGS basis is Live fallback or Mixed: costed at today's recipe price), `feesest` (info, fees are rate-card estimates). Info flags never block the "No data problems" line. Red Flagz counts follow the range, filters and drill but ignore the selected flag. The ship-to state comes from the stored `sales_orders.ship_state` code (Phase 3 Batch 3, 2026-12-28; read by `window.refreshSalesOrderShipStates` into a state-only store, `window.getSalesOrderShipState`, status `window.salesOrderShipStateStatus`), checked against the module's own state list; anything else is "Unknown". The browser no longer guesses a state from `shipping_province` / `shipping_country`; its lookup is kept only to parse typed `state:` text. The raw province is never displayed, stored on the journal or exported. TAX BY STATE (button in the GROUP BY header, panel under GROUP BY) lists tax charged, refunded and net per state for the current scope; its footer net equals the Sales tax (pass-through) figure to the cent. COMPARE PERIODS (Phase 3 Batch 4, 2026-12-30; **Compare periods** button in the Scope row, panel under the Scope row, red **Close**, Escape closes it after the Custom range panel and before TAX BY STATE) compares the current scope with **Previous period** (30/90 days and Custom: the equal-length window just before; YTD: last year to date; This quarter: the quarter before, same elapsed days, capped at its end; Last quarter: the quarter before it) or **Same period last year** (same calendar dates one year back, Feb 29 becomes Feb 28). Search words, Red Flag and group drill carry over; All time, typed `month:`/`date:`/`quarter:` filters and a Month drill show a fixed message instead (no date range to move). This period equals `view.sums`; the compared column runs `resolveScope` (custom window) plus `summarizeOrders`, and both read the five headline measures from the shared `kpiValues` helper. Not saved between openings; not in Print P&L or Copy summary. **SAVED VIEWS** (Phase 3 Batch 5; **Saved views** button in the Scope row beside **Compare periods**, panel under COMPARE PERIODS, red **Close**, Escape closes it after COMPARE PERIODS and before TAX BY STATE) saves the current date range (a custom window by its two dates; presets such as 30 days stay relative to the day the view is applied), search text, Red Flag, sort, group-by and lens under a name: name box (max 40 characters, Enter also saves), **Save view** (Saving... then Saved!), and a list with **Apply** and **Delete** per view (Deleting... then Deleted!). Up to 20 views; the same name in any capitals replaces that view; a search with a misspelled filter is saved as typed. Stored only in this browser under `sk8lytz_forensicz_views_v1`; the drill row is not saved. **Apply** sets the controls exactly as clicking them would, closes the panel and does not change the saved lens/sort preference; nothing is applied automatically on open. States: Error (storage blocked), Empty ("No saved views yet."), Success. Not in Print P&L or Copy summary.
- **`paneSalezCommandz` (SIMULATORZ / A.I. CFO)**:
  - Global metric testbed utilizing independent calculation hooks (`ceoAddModal`) to simulate P&L without touching core localstorage or database values. Namespace enforced via `<canvas id="chart_cfo_waterfall">`.

#### 6. SOCIALZ (Outreach CRM)
- **`paneSocialzRoster` (ROSTER)**:
  - The unified client grid rendering individual `.skater-card` components. Integrates specific event delegations for `#skater-modal`.

---

## 🌐 7. Edge Functions & Webhooks

### A. Active Shopify Webhook Infrastructure (`shopify-webhook`)
The `shopify-webhook` Edge Function natively processes inbound JSON payloads directly from Shopify. Because Shopify requires OAuth Dev Apps for historical API pulls, this application relies **strictly** on live Webhook pushes for operational data.

**CRITICAL DEPLOYMENT FLAG:** The `shopify-webhook` Edge Function MUST be deployed with the `--no-verify-jwt` flag (`npx supabase functions deploy shopify-webhook --no-verify-jwt`). If deployed with default JWT verification, Supabase will reject Shopify's HMAC payloads with a 401 Unauthorized error before they reach the parser.

### B. Force Sync Proxy Architecture (`shopify-force-sync`)
To gracefully handle dropped webhooks without requiring terminal scripts or sacrificing native deduplication logic, the system utilizes a `shopify-force-sync` Edge Function.
* **Security:** Deployed with standard JWT verification. Can only be invoked securely from the frontend authenticated UI.
* **Architecture:** It utilizes the `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` secrets to query the Shopify REST API for a specific Order ID.
* **Data Parity:** Instead of duplicating complex parsing logic, it cryptographically signs the fetched JSON payload and *proxies* it locally via POST request directly to the `shopify-webhook` endpoint. This guarantees 100% data parity and leverages existing idempotency locks.

**Required Shopify Admin Configuration:**
To ensure data flows correctly into the `sales_ledger`, the following Webhooks MUST be manually configured in the Shopify Admin Panel (Settings -> Notifications -> Webhooks) pointing to the Supabase Edge Function URL:
1. **Event:** `Order creation` (Pushes initial sales data, items, and estimated fees)
2. **Event:** `Fulfillment creation` (Pushes the actual Tracking Number and Carrier Name the moment a label is generated)
3. **Event:** `Order update` (Critical for mapping refunds, cancellations, and tag changes backwards into the ledger)

**Shopify Tag Parsing Logic:**
To bypass the limitation of Shopify's API not exposing exact label costs, the Edge Function algorithmically scans `order.tags` for specific syntaxes. If it finds `Label: <cost>` / `Cost: <cost>` or `Type: <transaction_type>`, it overrides the shipping cost deduction and transaction type before writing. Since webhook v54 (2026-12-23) `parseLabelTagCents` sums every `Label:`/`Cost:` tag in integer cents (keyword must start the tag; amount `$4.55`, `4.5`, `6`, `4.55 USD`; the same amount repeated under the same keyword counts once; zero, negative, >2 decimals, trailing text or above the $500 per-tag cap is rejected with a `console.warn`). Stored `net_profit` excludes sales tax since v54.

**Order-level postage precedence (webhook v55, deployed 2026-12-23 — the ledger records this deploy as v54; same day; label-cost Batch B4b; sentinel block `LABEL POSTAGE PRECEDENCE` in `index.ts`, pure functions `resolveOrderPostage` / `postageForRow` / `ghostPostage`, tested row by row in `tests/webhook-label-tags.test.js`):** postage is an order-level fact, so it is decided once per order from every existing row plus the summed tag `T`, in integer cents. (1) `T` = 0 (no tag, or all rejected): nothing changes; removing a tag never erases a stored cost. (2) Any existing row with cost > 0 whose source is not `label_tag` (`billing_csv`, `manual`, `etsy_statement`, legacy NULL, a contradictory `not_required` with a cost, or any unrecognised value) is **protected**: every row of the order keeps its cost and source, the tag is ignored (a `console.warn` names both numbers when they differ, or "mixed postage rows left as is" when a tag row sits beside a protected one), and a line newly inserted into such an order gets cost 0 with its stored `net_profit` adjusted by the same cents. An agreeing tag never stamps a legacy row. (3) Otherwise the tag is **adopted** on the first active row (`cost = T`, source `label_tag`; also over a cost-0 `not_required` marker, with a warning), and every other row still holding an older tag cost is cleared to 0 with an explicit NULL source, so the order is never double counted. (4) An order with no active row (all lines returned) cannot carry the tag: it is not stored, stored values are kept, and a warning is logged. (5) Ghost rows (a line removed in Shopify) are set `Cancelled`; their cost and source are cleared only when the cost is a tag cost or already 0; a protected or legacy cost is left untouched (owner Q-B2-3: removing a line does not un-buy a label; the cancelled row is excluded from Net so the order is flagged for re-homing). The `postage_source` key is sent only on the adopt/clear paths and is never part of the `ledgerRows.push` insert literal.

**Accepted race (owner Q-B2-9):** the webhook reads the order's rows and later updates them with no version check; an importer commit landing in that millisecond window can be overwritten for that order. Accepted because the importer is a manual, reviewed action that SETS values (re-importing the same CSV repairs it), its rollback CSV records the old cost and source, and Net is recomputed from the ledger. Conditional-update hardening is roadmap item B4i. Concurrent webhooks for the same order are covered by the bounded 23505 retry.

### B. Required Environment Variables
The Edge Function relies on the following secrets stored in Supabase (Settings -> Edge Functions -> Secrets):
* `SHOPIFY_WEBHOOK_SECRET`: The HMAC verification key provided by Shopify to prevent unauthorized POST requests.
* `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`: Native Supabase client bypass variables.
* `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` (force-sync only): exchanged for a short-lived Shopify admin token.
* `SHOPIFY_DOMAIN` (force-sync only; default `neogleamz.myshopify.com`): the shop host; also the only host catalog paging may follow.
* **Backfill script (`scripts/backfill-shopify-operational-data.js`, `feat/profit-numbers-fix` Batch 4, 2026-12-27):** also reads `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_DOMAIN` and the new optional `SHOPIFY_API_VERSION` (validated; default `2026-01`; Shopify served `2026-01` even for requests pinned at `2024-01` on 2026-12-27), plus `SUPABASE_URL` (or `VITE_SUPABASE_URL`) and `SUPABASE_SERVICE_ROLE_KEY`. They live in the local `.env.local` (placeholders in `.env.example`), not in the Edge Function secrets; values are never printed.

### C. Deduplication Logic & Financial Idempotency (`shopify-webhook`)
To prevent compounding data corruption from Shopify retries, the edge function MUST execute a manual pre-flight deduplication loop. It queries the `sales_ledger` for existing `order_id` values, strictly segregating rows into `insertRows` and `updateRows`, applying `.update()` to existing entities mapped strictly by the primary key `id` rather than blindly inserting duplicates. Furthermore, the upsert logic strictly enforces **Financial Idempotency**: it explicitly blocks Shopify payloads from overwriting existing `actual_shipping_cost` or manual COGS overrides with `null` or `0`, preserving local data integrity. Since v55 a tag never overwrites a `billing_csv`, `manual`, `etsy_statement` or legacy (NULL-source) cost; a zero/absent tag never overwrites anything; a ghost-row cancel zeroes only a tag or zero cost (see the order-level postage precedence above). Replaying the same event leaves the stored cost and source identical.

**Order header (PROFIT FORENSICZ Phase 3 Batch 1, deployed as v60 on 2026-12-28 from main; sentinel block `ORDER HEADER DECISION` in `index.ts`, pure function `buildOrderHeaderPayload`, tested in `tests/webhook-order-header.test.js`):** after every ledger write and alias upsert, the webhook makes one non-fatal upsert into `public.sales_orders` (`onConflict: order_id`, `written_by = webhook`) using the same order-level values the ledger lines carry: zeros for the four kept-line money fields when the order has no active line, refunded tax only when known and the order has a refund, text trimmed and cut to 64 characters. If the header cannot be built or written, it logs a reference code and the database error code only, deletes that order's header so readers fall back to the lines, and still answers 200 with the log marked processed. Ledger payloads are unchanged.

**Fees, payouts and refunded tax (`feat/profit-numbers-fix` Batch 3, deployed as v58 on 2026-12-27 from main, then v59 the same day for the REFUNDED AMOUNT DECISION block (behaviour-identical code move); sentinel block `FEE TAX DECISIONS` in `index.ts`, pure functions `isRealFeeSource`, `moneyToCents`, `storedFeeLock`, `feeWriteDecision`, `updatedRowNet`, `refundedTaxFromRefunds`, `refundedTaxForRow`, tested in `tests/webhook-fee-tax-helpers.test.js`):** the webhook payload never carries real processing fees (no order transactions), so the webhook only ever stores an estimate (still the fixed 2.9% + $0.30; the engine recomputes the shown fee from `channel_fee_rates`). Insert: `fee_source = 'estimated'`, `actual_payout = 0`, `refunded_tax` per the rule in § Database Schemas (47-key insert literal, pinned in `tests/webhook-label-tags.test.js`). Update: if any existing row of the order holds a real `fee_source` the order is locked: no row gets `transaction_fees` or `fee_source` written, stored `net_profit` subtracts the stored real fee once on the first active row, and a new line inserted into a locked order gets fee 0 (unless it is the first active row). `actual_payout` is never written on update or ghost cancel. A NULL `refunded_tax` never blanks a stored value. HMAC verification still precedes the first write. **Real fees now exist (2026-12-27):** the Batch 4 backfill (see § D) stored real Shopify fees on 41 website orders, and the webhook's order-wide lock keeps them on update (`tests/webhook-fee-tax-helpers.test.js` proves it; the first live Shopify update to a backfilled order is still to be observed).

### D. Historical API Backfill Architecture (`backfill-shopify-operational-data.js`)
* **Execution:** A standalone Node.js script (rewritten in `feat/profit-numbers-fix` Batch 4, 2026-12-27; plan `docs/plans/feat-profit-numbers-fix-pass4.md`, tests `tests/shopify-fee-backfill.test.js`) that retroactively stores Shopify's real processing fees and exact refunded sales tax on the website's `sales_ledger` rows, bypassing the 60-day read limit. It reads and writes only the money columns listed under Writes.
* **Authentication Matrix:** Due to Shopify deprecating static Admin API passwords, this script relies on a **Custom App Client Credentials OAuth Flow**. It natively exchanges `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` (stored securely in `.env.local`) for an ephemeral access token before executing GraphQL queries.
* **Permission Scopes:** The Custom App must explicitly be granted `read_orders`, `read_fulfillments`, and critically, `read_all_orders` (to access history beyond 60 days).
* **Behaviour (rewritten 2026-12-27):**
  * **Scope:** website Shopify orders only (ledger `Source` exactly `web` or `shopify_draft_order`). Each order is resolved by `linked_order_id` first, then by a unique order-name fallback.
  * **Fee rule:** the fee is summed over every successful `SALE`/`CAPTURE` transaction. An empty fee list, no capture, a non-USD currency, a zero fee or a fee above 15% of the capture means the fee is **unknown and is never written as zero**.
  * **Writes (four columns only):** `transaction_fees`, `fee_source = 'shopify_order_tx'` and `actual_payout` (= captured amount minus the real fee) on ONE payment row per order (largest `total` above 0, lowest `id` on a tie), plus `refunded_tax` (the webhook's rule, ported line for line and pinned by a Jest parity test) on every row carrying a refund. It never writes `net_profit` or `cogs_at_sale`, and never touches an order that already holds a real `fee_source`.
  * **Safety:** PREVIEW is the default and changes nothing; `--apply` requires the preview's plan fingerprint (`--confirm <fingerprint>`) and refuses if a fresh re-plan differs. Every update is keyed by `id` with `IS NULL` guards on the columns it fills and a write fence, so a row changed since the preview is skipped and reported. A rollback CSV and rollback SQL are written under `scratch/` BEFORE the first update. Failures print fixed messages (plus an HTTP status or database code) only.
  * **Run record, 2026-12-27:** 44 rows updated, 0 changed since review, 0 failed: real fees on 41 orders ($117.90 total) and exact refunded tax on 6 rows ($16.18). 12 website orders stay estimated (no fee to read). The in-app ↻ BACKFILL button then refreshed stored net (total $4,019.97; $4,008.00 after the #1063 refund repair the same day).
  * **After any backfill run:** press the ledger BACKFILL button (NEXUZ → SALEZ → 🛍️ SHOPIFY ORDERZ → ↻ BACKFILL) to refresh stored `net_profit`. Limit: the script skips an order whose payment row already carries the webhook's `estimated` stamp (reason `webhook-estimated`), so orders created or updated after webhook v58 (2026-12-27) are not filled by a re-run; their fees stay estimated.
* **The Label Cost Limitation:** Due to structural API limitations, Shopify's public API does NOT expose specific shipping label costs purchased through Shopify Shipping. This is intentionally omitted from the backfill script; label costs must be calculated via internal COGS estimation or manually backfilled via the Shopify Billing CSV Importer in the CEO Dashboard, which maps raw charges to the `sales_ledger`. Since label-cost Batch B4b the importer reads `postage_source`, stamps `billing_csv` on every row that receives a cost (clearing a zeroed sibling's `label_tag`/`billing_csv` source to NULL), skips WHOLE any order holding a `manual`/`etsy_statement`/unrecognised source with cost > 0 and reports it in the trace (owner Q-B2-2; clear the source by SQL to re-open it), overrides a `not_required` marker when the CSV shows a charge (counted in the trace), and its rollback CSV appends `old_postage_source,new_postage_source` after the four cost columns (formula-guarded, downloaded before the first write). The CSV backfill itself (B4c) is parked until the owner supplies the files; Etsy/eBay/TikTok labels still have no importer (B4d).

### E. CORS, Method Guards & Replay Audit (`chore/backend-security-hardening` Batch 1, source 2026-12-24; live after the next `/ship-it` deploy of both functions)
* **CORS allowlist:** both functions share a byte-identical `CORS ALLOWLIST` sentinel block (`buildCorsHeaders`). Only `https://neogleamz.github.io`, `http://127.0.0.1:5500` and `http://localhost:5500` are echoed in `Access-Control-Allow-Origin`; any other or missing origin gets no allow-origin header (never `*`). Every response carries `Vary: Origin`, `Access-Control-Allow-Headers: authorization, x-client-info, apikey, content-type` and `Access-Control-Allow-Methods: POST, OPTIONS`. `OPTIONS` answers 204 for an allowed origin and 403 otherwise. Server-to-server callers (Shopify, force-sync's proxy call, scripts) send no Origin and are unaffected; CORS is not the auth boundary.
* **Method guards:** `shopify-webhook` answers 405 for non-POST (unchanged); `shopify-force-sync` now answers 405 for anything other than POST/OPTIONS before reading the body.
* **JWT flags (decided):** `shopify-webhook` stays `verify_jwt = false` permanently (Shopify signs the body; the replay branch checks the admin token itself), deployed with `--no-verify-jwt`. `shopify-force-sync` stays `verify_jwt = true` (config.toml and live), deployed without that flag, and still re-checks the admin role in code. Pinned by `tests/edge-function-security.test.js`.
* **Signature check:** `verifyShopifyWebhook` uses `crypto.subtle.verify('HMAC', …)` over the raw body (the platform verification primitive, not a string compare), wrapped in `SIGNATURE VERIFY` sentinels and tested behaviourally with real HMACs.
* **Admin replay:** reviewed and sound (server-side `auth.getUser`, `user_profiles.role = 'admin'`, fail-closed, payload replaced from the stored log row). Added: `shopify_event_id` must be a string ≤ 200 chars (else 400), and one `admin_audit_logs` row (`webhook_replay`) is written before the log read; if that insert fails the replay is refused with 500.

### F. Request Routing, Input Checks & Error Replies (`chore/backend-security-followups` Batch 1, source 2026-12-24; live after the next `/ship-it` deploy of both functions)
* **Routing rule (`shopify-webhook`, sentinel block `REQUEST ROUTING`):** a request that carries a non-blank `x-shopify-hmac-sha256` header is a **signed delivery**; anything else is an **admin request**. The body field `action: 'replay'` no longer chooses the path; it is only a required confirmation inside the admin path (any other action → 400).
  * Signed path order: read raw bytes → `verifyShopifyWebhook` (401) → parse (fixed 400; the body must be a JSON object) → format check of the topic and event-id headers (text, ≤ 200 chars, no control characters, else 400) → work. When the event-id header is absent, the id is `sha256-<hex of the raw signed bytes>` (`deriveEventId`), so the duplicate-delivery check still applies. Shopify and force-sync always send the header.
  * Admin path order: bearer token (401) → `auth.getUser` (401) → admin role (403) → body read with a 4 KB cap (413) → parse (400) → replay action (400) → event id: text, ≤ 200 chars, characters `A-Z a-z 0-9 . _ : + -` only (400) → audit row (fail-closed 500) → stored log read. The replayed payload and topic always come from the stored row.
  * Trusted request data: only the body is covered by the signature; the topic and event-id headers are format-checked, not trusted for authorisation.
* **Force-sync order of checks:** method → bearer → `getUser` → admin role → body parse (a malformed, null or array body is a 400) → Shopify configuration → work. `sync_catalog` must be exactly `true`. The order number is normalised by `normalizeOrderNumber` (sentinel block `FORCE SYNC INPUT`): text or a positive whole number, trimmed, a leading `#` stripped, at most 40 characters of `A-Z a-z 0-9 _ -`; missing → 400 "Bad request: missing order number", malformed → 400 "Bad request: invalid order number". Every Shopify reply is checked for success before it is read. Catalog paging follows a `Link` next-page URL only when `isShopifyAdminPageUrl` accepts it (https, no user info, host equal to the configured `SHOPIFY_DOMAIN`, path under `/admin/api/`); otherwise paging stops with a warning. The success reply no longer includes the webhook's reply text.
* **Error replies (sentinel block `ERROR REPLY`, byte-identical in both functions):** every reply is JSON with `replyHeaders(corsHeaders)` (CORS + `Content-Type: application/json` + `X-Content-Type-Options: nosniff`). A server fault returns **500** with `serverFaultBody(ref)`: a fixed sentence plus a reference code `REF-XXXXXXXX` (`buildErrorRef`); the full detail is written to the function log with the same code, never to the reply. User-actionable replies stay specific (admin required, order not found, bad order number, bad event id). The webhook's catch-all now returns 500 (was 400); Shopify retries on either. The replay audit-failure log line includes the database error code.
* **Browser side:** unchanged. Force Sync and Replay show `json.error`, so a server fault appears as the fixed sentence with its reference code; look the code up in the function logs.
* **Tests:** `tests/edge-function-security.test.js` evaluates the three sentinel blocks and asserts the check order of both handlers, that no reply carries error objects or proxied text, and that every reply carries the JSON content type.

---

## Security Patterns

### A. PII Hashing (`hashPII`)
- **Location**: `sales-module.js` L1 — called inside `processParsedSales()` during CSV import.
- **Algorithm**: SHA-256 via `window.crypto.subtle.digest()` (Web Cryptography API).
- **Constraint**: `crypto.subtle` is **only available in secure contexts (HTTPS or localhost)**. On plain HTTP it will throw `TypeError: Cannot read properties of undefined`.
- **Degradation behavior**: `hashPII()` is wrapped in `try/catch`. On failure it logs to `sysLog` and returns `null`. The upstream `processParsedSales` continues — customer hash fields will be `null` in the DB row rather than crashing the entire import.
- **Zero PII guarantee**: Raw email/phone/name/address values are NEVER stored. Only the SHA-256 hex digest is persisted.

### B. Client DOM Integrity & XSS Mitigation (`window.safeHTML`)
- **Location**: `neogleamz-engine.js` (L45) — globally accessible wrapper.
- **Algorithm**: The application architecture strictly maps all dynamic `.innerHTML` string evaluations through `window.safeHTML(...)` to sanitize injection payloads.
- **Execution Engine**: Utilizes **DOMPurify** internally natively enforcing a specialized structural configuration (`DOMPurify.addHook('uponSanitizeAttribute')`) designed to preserve legacy functional UI events (`onclick`, `onchange`) whilst surgically destroying disguised `javascript:` payload executions.
- **System Firewall**: The active web architecture globally utilizes a `Content-Security-Policy (CSP)` enforced at the `index.html` runtime via a meta tag (line 9: right after the charset tag and before every script, so it also covers `system-version.js`). Current state (2026-12-24, backend-hardening Batch 5):
  - `object-src 'none'`, `base-uri 'self'` and `form-action 'self'` are set.
  - `script-src` has **no** `'unsafe-eval'`. A browser sweep confirmed that no pinned library needs it. `script-src` has **no** `'unsafe-inline'` either (Batch 5): inline `<script>` blocks, inline `on*=` attributes and `javascript:` URLs are all blocked, and no hash, nonce or `'strict-dynamic'` is allowed (pinned in `tests/csp-policy.test.js`, which also pins zero inline handler lines in `index.html` and no `eval`/`new Function`/string timers/`createElement('script')` in `assets/js`). `index.html` has no inline `<script>` blocks: the theme boot (`system-theme-boot.js`, in `<head>`), the core app (`system-app-core.js`), the TIPZ board (`tipz-module.js`), the tab scroll arrows (`system-nav-scroll.js`) and the EDITZ helpers (`editz-dispatch-module.js`) are classic scripts in fixed slots. Keep them classic (no `type="module"`, `defer` or `async`): the modules rely on the core file's top-level `let`/`const` globals. `style-src` still allows inline styles (next step tracked in `chore/csp-tightening`).
  - **Hover styling:** never `onmouseover`/`onmouseout`. Use a scoped class with a `:hover` rule in the main `<style>` block; when the base look stays in an inline `style=""`, the hover rule needs `!important` to win. Delegator `data-mouseover` tokens log telemetry on every hover, so prefer CSS.
  - **Local dev (port 5500):** the IDE Live Server injects its own inline reload script, which the policy blocks (one expected console violation; auto-reload is off, refresh by hand). Never add its hash to the policy. Production has zero violations.
  - `connect-src` is limited to `'self'`, the Supabase hosts (https and wss), the local backup engine `http://127.0.0.1:4000` (NEXUZ → BRAINZ → CONNECT ENGINE) and `https://corsproxy.io` (SOCIALZ → ROSTER → Migrate Avatars).
  - [tests/csp-policy.test.js](../tests/csp-policy.test.js) pins the policy and fails if a loaded script host or a literal `fetch(` origin is not allowed. Change the policy and that test together.
  - Never add `upgrade-insecure-requests`, because it would break the local engine's http calls.
  - Sweep tip: Playwright's evaluate call allows eval while it runs, so CSP probes must run on a timer, and UI checks must use real clicks.
- **FORBIDDEN_TERNARY rule**: `window.safeHTML ? window.safeHTML(x) : x` is **permanently banned**. `window.safeHTML` is always defined by `neogleamz-engine.js` (it has its own `innerText` escape fallback). The ternary's false-branch `: x` creates an XSS gate if the engine module fails to load. Always use unconditional `window.safeHTML(x)`. The canonical scanner `node scripts/xss-audit.js` catches all violations.
- **Print window pattern**: print documents inherit the page's CSP, so inline script cannot run in them. For `printWin.document.write(html)` calls, either escape every interpolated value (text through an escape helper, layout numbers through `Number()`, keywords through an allow-list, as the label print routine does) or sanitize the assembled HTML string first: `const safe = DOMPurify.sanitize(html); printWin.document.write(safe);` — never pass raw template literals containing DB-sourced strings directly to `document.write`.
- **CSP §7.1 limitation**: `report-uri` directives inside `<meta http-equiv="Content-Security-Policy">` tags are silently ignored per W3C CSP Level 2 spec §7.1. The `report-uri` directive is only functional when delivered via an HTTP response header. Documented in-code; implementing it requires server-side header control (not available on GitHub Pages static hosting).
- **Scanner coverage (`scripts/xss-audit.js`)**: `collectFiles()` scans `index.html` + `assets/js/*.js` **and `tools/*.html`** (extended 2026-07-20 after a stored-XSS bug in `tools/remote-scanner.html` went undetected because that file family was previously unscanned). An `ADVISORY_ONLY_PREFIXES` tier (currently `['tools' + path.sep]`) demotes findings under `tools/` to non-blocking — they still print (tagged `[ADVISORY-ONLY — does not block]`) but don't fail the pre-commit gate, so a pre-existing 15-finding inline-handler backlog in `tools/*.html` doesn't retroactively break CI. `index.html`/`assets/js/*.js` remain fully blocking with a zero-violations guarantee.
- **Scanner output goes to stderr (2026-12-26 lesson)**: violations print with `console.error`, only the all-clear line uses stdout, so `node scripts/xss-audit.js > scratch/xss-before.txt` saves an empty file whenever there are hits. Save a before/after copy with `node scripts/xss-audit.js > scratch/xss-before.txt 2>&1`.
- **Known scanner blind spot**: `hasDynamic()` only recognizes `${...}` template-literal interpolation on the **same line** as the sink call (`.innerHTML =`, `document.write(...)`, etc.). A bare-variable assignment (`x.innerHTML = someVar;`, or a `document.write(html)` where `html` was assembled many lines earlier) is structurally invisible to the scanner regardless of file coverage — confirmed as the root cause behind 3 separate Critical/Moderate stored-XSS bugs (`fix/remote-scanner-history-xss`, `fix/print-reorder-report-document-write-xss`, and its `kpi-reports-module.js` sibling) that all showed 0 scanner findings both before and after their fixes. Manual code review of any `innerHTML`/`document.write`/`insertAdjacentHTML` sink is still required — do not trust a clean scanner run alone as proof of safety.

### C. CDN Subresource Integrity (SRI)
- **Status**: All 13 CDN `<script>` tags in `index.html` carry `integrity="sha384-..."` + `crossorigin="anonymous"` hashes (as of v1.5.1, 2026-07-01).
- **Pinned CDN versions**: `supabase-js@2.110.0`, `chart.js@4.5.1/dist/chart.umd.min.js`, `sortablejs@1.15.7`, `html5-qrcode@2.3.8`, `jspdf@4.2.1`, `qrcode@1.4.4/build/qrcode.min.js` (UMD bundle — not `lib/browser.js` which is CommonJS and throws `require is not defined`).
- **`?v=` cache-busters**: CDN lines must NEVER include `?v=` query strings — they invalidate SRI hashes. The `scripts/bump-system-version.js` version bump script skips any line containing `cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `unpkg.com`, or `cdn.sheetjs.com` to preserve SRI integrity on future bumps.
- **Regeneration utility**: `scripts/generate-sri-hashes.js` — fetches all 13 CDN scripts concurrently (with redirect following up to 5 hops) and computes `sha384` hashes. Run this when pinning a new CDN version.
- **Constraint**: When upgrading any CDN dependency, ALWAYS regenerate the SRI hash and update `index.html` in the same commit. Floating version strings (`@2`, `@latest`) are forbidden on CDN lines.

---

## 🧪 8. Automated Testing Architecture
* **Testing Framework**: The webapp relies on **Jest** combined natively with **jest-environment-jsdom** to simulate a browser execution environment from the terminal. 
* **Zero-Build Compatibility**: This ensures mathematical algorithms (e.g., `calculateProductBreakdown`, True COGS mapping) from the Vanilla `.js` stack can be run instantaneously via `npm test` without needing Webpack, browser drivers, or Node exports.
* **Mocks Setup**: `tests/setup.js` executes globally before tests, simulating native browser variables (`window.catalogCache`, `window.productsDB`, `window.inventoryDB`, `window.NEOGLEAMZ_CONFIG`) so mathematics execute deterministically during unit tests offline.
* **Core Suites Established**:
  1. `math-engine.test.js`: Validates True COGS, 3D Print Times, Stripe/eBay Fees, and Predictive LTV/CAC Metrics.
  2. `inventory-engine.test.js`: Validates Reorder Point (ROP) math, Trailing Velocity trailing averages, and Safety Stock calculations.
  3. `sales-engine.test.js`: Validates the complex revenue-shifting logic required to properly calculate the absolute True Net Profit when standard orders are chained to Pre-Ship Exchanges, Post-Ship Refunds, or Warranty claims.

### Static Code Analysis
* **ESLint Flat Config:** The project utilizes a modern ESLint v10 Flat Configuration (`eslint.config.mjs`) to strictly enforce Vanilla JS best practices and syntax sanitization. The `npm run lint` script performs algorithmic sanitization of the codebase pre-execution.

---

## 📡 9. Diagnostic Telemetry & Observability
* **Global `sysLog` Infrastructure**: The primary method for terminal telemetry is `sysLog(msg, color, payload)`.
* **Payload Deep Inspection**: The `sysLog` method has been natively upgraded to accept an optional third argument: `payload`. When passing deep JS objects or arrays (e.g., Supabase inbound hooks, database upsert mapping arrays), `sysLog` will intelligently serialize the payload and render it as a collapsible, monospaced `[Payload Data]` block natively within the Command Center terminal. This strictly negates the need to use `console.log()` for complex async state inspection.

## 💸 10. Financial Engine & Decoupling Architecture

### A. The Net Profit Sandbox (`sales-module.js`)
The core financial engine operates by aggregating raw data into logical blocks before executing final profit extraction. To prevent "ghost revenue" and double-counting during complex fulfillment flows (e.g., Post-Ship Exchanges), the system strictly decouples the Original Voided Transaction from the Replacement Transaction.

*   **Original Transaction (Voided)**: Visual aggregated properties (`r.total`, `r.exchAdj`) are explicitly zeroed out (`u.total = 0; u.exchAdj = 0;`). The system strictly retains its raw historical costs (Label Costs, Stripe Fees, COGS if un-restocked) to track the true loss of the transaction. It does NOT generate net revenue.
*   **Replacement Transaction**: Since `feat/profit-numbers-fix` batch 1 (2026-12-26, owner answer D19b) the engine (`runForensicAccounting`) values a replacement row at its own list line value, **capped** at the donor line value of the order plus any money recorded on the replacement row itself (`total` above zero); the cap is shared across replacement rows in carrier-key order, and the derivation text says "(capped from $x list)". Older text said the replacement received the voided row's captured total (`r.total = u.total;`) and any Outstanding Balance (`r.exchAdj = u.exchAdj;`); the Sandbox still appends the Outstanding Balance to its visualizer net. During Sandbox mapping, the Outstanding Balance (`outBal`) is specifically appended to `rawNet` (`let net = rawNet + outBal;`) to guarantee the actual payment difference is reflected in the final Net Profit visualizer.

### B. Stripe/Gateway Fee Baseline Extraction
Since `feat/profit-numbers-fix` batch 2 (2026-12-26) the fee rule is: a **real** stored fee (`fee_source` shopify_order_tx, shopify_balance_tx or channel_report) is used when it passes the trust checks (numeric, not negative, no conflicting values across the order's rows, at most 15% of captured — 30% for eBay); otherwise the fee is **estimated** by `getEngineStripeFee(amount, source, saleDate)` from the dated `channel_fee_rates` row for the channel (`window.normalizeFeeChannel`), falling back to the built-in constants. `engineParts.feeBasis` is Actual, Channel report, Estimated or None, with `feeSource` and `feeRejected` (invalid, negative, conflict, over-cap). Exact `refunded_tax` replaces the pro-rata tax estimate when stored (`engineParts.taxRefundBasis` Exact / Estimated / None). The built-in constants: 2.9% + $0.30 for web/Etsy/TikTok, a 23.88% blended rate for eBay, $0 for `manual`, and $0 when the base is ≤ $0. The base is line revenue + order shipping + order tax + unspent exchange credit, charged once per order on the deterministic carrier row and quantized to cents (half away from zero). The old payout-based branch was removed in batch 2; `sales_ledger.actual_payout` is itself an old webhook estimate and is never read by the engine. Fees stay badged Estimated until a real source is stored (ADR DR-4; Batch 4 backfill).

**Carrier row (order-level money):** fee, shipping/tax memo, unspent exchange credit and the refund concession attach to ONE row per order, chosen independently of input order. Rows are ordered by (`line_item_id`, `id`, input index) with NULL/empty last and digit-only ids compared by length then lexicographically; the carrier is the first row in the first non-empty tier: (1) revenue-bearing and fulfilled, (2) revenue-bearing, (3) any non-voided, non-donor row, (4) any row. An order whose rows are all `IGNORE` has no carrier (no fee, credit or concession; net $0.00). Refund concessions reduce net only by their non-tax share (pro-rata `concession × order tax ÷ order charges`); refunded tax was never in net.

### C. Snapshot-First COGS
`lineCogs = cogs_at_sale > 0 ? cogs_at_sale : getEngineTrueCogs(recipe) × qty`. `cogs_at_sale` is a **line total** (the webhook writes `computeCogs × qty`; backfill and cell edits write line totals) and must **never** be multiplied by `qty` again; only the live fallback is. Transaction-type rules then zero the line. Snapshots are written only when null/0, or when `qty_sold`/recipe changes (a qty edit scales the snapshot per unit; a recipe edit re-snapshots at live cost); type edits, sibling updates, backfill and the Sandbox commit never overwrite them. The engine emits `engineParts.cogsBasis` (`Snapshot` / `Live fallback` / `None`) and the unzeroed `engineParts.cogsLine`, which is the only value writers may persist. `engineParts` is engine output, never a DB column (stripped by the CSV import blocklist).

### D. Zero-Trust Ledger Protocol (Forensic Mappings)
All financial rendering and aggregation must strictly filter through the forensic payload generated by `neogleamz-engine.js`. The engine actively assigns an `isCostOnlyItem` boolean flag for `IGNORE`, `Cancelled`, `Warranty`, `Gift`, `NEEDS ATTENTION`, `Partial Refund` and the `Refunded - Restocked / Scrapped / Warranty` orders (the flag feeds the ORDERZ Average Order Net order count). Since `feat/profit-numbers-fix` batch 1 (2026-12-26, owner answers D19a, D20, D21): `Gift`, `Warranty` and `NEEDS ATTENTION` lines carry $0 line revenue (no order-total fallback); refund-loss lines (`Refunded - *`) keep the value the customer paid and only money actually refunded is deducted at order level (only `Cancelled`, `IGNORE` and `Partial Refund` lines still reduce the refund concession); a donor shipping label is dropped only when a non-donor, non-voided row has the same cost to the cent and the same non-empty tracking number. For the voided and cost-only types (`IGNORE`, `Cancelled`, `Partial Refund`, `Gift`, `Warranty`, `NEEDS ATTENTION`) the engine zeroes the line revenue and only computes the baseline COGS or physical shipping losses, preventing raw Shopify API data from artificially inflating global net profit views. `isCostOnlyItem` is **not** a revenue switch for the `Refunded - *` refund-loss rows: they keep `isCostOnlyItem === true` (for the Average Order Net count) but carry the paid line value (private `_carriesRevenue` flag inside the engine).

---

## 🛠️ 11. Task Engine Architecture
* **Command Palette (Cmd+K)**: The application utilizes a global Command Palette (ID: `#neoCommandPalette`) summoned via `Cmd+K` or `Ctrl+K` from any context. This serves as the primary navigation and action hub.
* **Spreadsheet Data Grid**: The task lists utilize a strict `display: grid` CSS layout to align `Task`, `Owner`, `Status`, `Timeline`, and `Priority` columns dynamically without `flex` wrapping failures.
* **List View Sorting & Prioritization**: Task ordering inside the List View is governed dynamically by `metadata.sort_order` integers. When users manually drag and drop rows via `SortableJS` inside a `.te-sortable-cycle-list` wrapper, the exact index sequence is mathematically persisted directly back to Supabase.
* **Global Column Sort Overrides**: Clicking list view headers (`data-col`) injects a dominant state into `window.teCurrentSort` (e.g., `{col: 'title', dir: 'asc'}`). This strictly overrides manual `sort_order` rendering until the column is clicked a third time to clear the sort state, seamlessly returning the DOM to the saved manual priority stack.
* **Kanban Board Mechanics**: The Board view implements dual-interaction logic for tasks. Native dragging automatically triggers state mutation via `SortableJS` handlers, while the `data-click` delegators strictly enforce opening the task Context Flyout and the inline Status Selector from the pill buttons without colliding with drag events.
* **Activity Timeline**: The Context Flyout uses a vertical CSS `border-left` connector (`.task-timeline-container`) combined with absolute-positioned `.task-timeline-node` dots to visualize the linear history of task interactions and user comments.
* **Flyout Context Resizer**: The right-side context flyout implements a native vanilla horizontal resizer (`initFlyoutResizer`) to allow the user to expand or collapse the context panel. It binds `mousemove` and `mouseup` to the document body to dynamically calculate the reverse horizontal inverse offset for fluid width adjustments, overriding standard width parameters and storing state preferences.

---

## 12. SOP Print Pipeline & Editor Architecture

### A. The 3-Mode Print Modal (openSopPrintModal)
The SOP print system was refactored from a direct window.print() call to a structured selection modal. The global function openSopPrintModal(context) accepts a context string ('production' or 'packerz') and injects a full-screen modal with 3 print mode buttons. Execution is handled by window.executeSopPrint(mode) where mode is one of:
* **checklist** � Renders only the checklist SOP rows. Markdown-formatted headers (# Header) are styled as <h3> section blocks. Block-quote subtexts (> text) are rendered as styled .sop-subtext callout spans. Checkboxes are stripped from header rows.
* **
ichtext** � Renders only the Rich Text (contenteditable) SOP body, injecting white-space: pre-wrap to preserve operator-entered formatting during physical print output.
* **ull** � Renders both checklist and rich text sections sequentially in a single print document.

The modal is registered in system-event-delegator.js via the following data-click case labels:
* click_window_openSopPrintModal_prod ? openSopPrintModal('production')
* click_window_openSopPrintModal_pack ? openSopPrintModal('packerz')
* click_window_closeSopPrintModal ? closeSopPrintModal()
* click_executeSopPrint_checklist ? executeSopPrint('checklist')
* click_executeSopPrint_richtext ? executeSopPrint('richtext')
* click_executeSopPrint_full ? executeSopPrint('full')

### B. SOP Button Bar Responsive Standard
All SOP action button bars (Master Production, Master Packerz, Inline Packerz, Inline Batchez) must adhere to the following CSS architecture to ensure fluid layout when panes are resized via horizontal sliders:
`css
/* Outer wrapper */.sop-controls-container { display: flex; min-width: 0; overflow: hidden; }
/* Button bar row */ display: flex; flex-wrap: wrap; gap: 5px; align-items: center;
/* Each button */ white-space: nowrap; flex-shrink: 0; padding: 4px 10px; border-radius: 20px;
`
**CRITICAL:** lex-wrap: nowrap is FORBIDDEN on SOP button bar containers. All button rows must use lex-wrap: wrap to allow graceful vertical stacking at narrow viewport widths.

### C. Rich Text Toolbar (
t-toolbar) Flex Rules
The Rich Text editor toolbar is generated by getRTToolbar() in production-module.js. To prevent overflow when the editor pane is compressed by the horizontal split resizer, the following constraints are mandatory:
* **Container:** display:flex; flex-wrap:wrap; overflow:hidden; gap:4px; min-width:0;
* **Font-size <select>:** max-width:100px; min-width:0; � prevents the select from expanding and blowing out the toolbar width.
* **Color <input type="color">:** lex-shrink:0; � prevents the color swatch from being squished into an unusable state.
* **Action row (PHOTO/UPLOAD/NEW URL):** display:flex; flex-wrap:wrap; gap:5px; � allows the 3 media action buttons to reflow to a second row at narrow widths.

### D. Event Delegator Case Label Naming Convention
* **Global Telemetry:** All 11 event type listeners (`click`, `keyup`, `keydown`, etc.) in the `system-event-delegator.js` are wrapped with a global telemetry interceptor that fires a silent ping to `sysLog('[Telemetry] CLICK: action', false, null, true)` before the `switch` statement executes. Any unhandled exception within the delegator is caught and piped to `sysLog` with a full stack trace, triggering the Master Status to permanently stay `red`.
To prevent 
o-duplicate-case ESLint errors in system-event-delegator.js, case label strings must be globally unique. Historical violations and their canonical resolutions:
* click_window_openPrintSOP_currentPri was ambiguous — the 3D Layerz print handler is now **click_window_openLayerzPrintSOP_currentPri** (calls window.openSopPrintModal('production', cleanName) — not window.openPrintSOP, a prior doc-drift; window.openPrintSOP itself was deleted as dead code in `debt/nomenclature-remediation` Batch 10, and the click_window_openPrintSOP_currentPri case token was deleted in the same batch as a duplicate fallthrough label).
* click_printPackerzSOP existed at L275 (new openSopPrintModal routing) and L897 (legacy printPackerzSOP()). The legacy handler is now **click_printPackerzSOP_legacy**. New DOM elements must only ever reference the L275 case.

## 13. Mobile Viewport Responsive Styling & WebRTC Camera Standards

To guarantee a seamless mobile experience across varying smartphone dimensions (preventing critical cockpit elements from overflowing and avoiding empty vertical space on tall devices), all mobile views must adhere strictly to these architectural standards:

### A. Viewport-Relative Height Scaling (vh/dvh)
- **Clamp-Driven Dimensions**: Avoid static pixel heights or paddings for primary layout containers or inputs. Developers must use viewport-relative height units (`vh` or `dvh`) nested inside CSS `clamp()` functions to allow elements to contract on shorter viewports and expand on taller screens.
- **Dynamic Tokens**: Centralize elements height into a custom token:
  `--element-height: clamp(42px, 5.5vh, 48px);`
  Apply this to all primary dropdowns, inputs, and button components to ensure finger-accessible tap targets (`>= 42px`) that scale with the device size.
- **Responsive Padding & Gaps**: Scale body padding, main flex gaps, and cockpit container padding fluidly:
  * Body Padding: `padding: clamp(6px, 1.2vh, 12px) 10px;`
  * Container Gaps: `gap: clamp(6px, 1.2vh, 12px);`
  * Cockpit Card Gaps: `gap: clamp(6px, 1vh, 10px);`
  * Stock Grid Gaps: `gap: clamp(4px, 0.8vh, 8px);`

### B. Distortion-Free Camera Views (object-fit: cover)
To prevent real-time WebRTC camera feeds from skewing, stretching, or distorting inside custom-sized border containers (e.g. square scanner windows):
- Developers must apply `object-fit: cover !important;` directly to the `<video>` element injected by the scanning engine. This crops and centers the active camera stream cleanly inside the border container without distorting its aspect ratio.

### C. Dynamic qrbox Calculation Callback
When initializing `html5-qrcode` inside responsive dynamic containers, passing static integer bounds for `qrbox` (e.g., `{ width: 180, height: 180 }`) is strictly forbidden, as it can cause the scan box to exceed the container boundaries on short screens.
- Always implement a dynamic sizing callback that scales the active alignment frame proportionally to the active stream dimensions:
  ```javascript
  qrbox: (width, height) => {
      const size = Math.min(width, height);
      const qrSize = Math.floor(size * 0.82); // target 82% of the active camera stream
      return { width: qrSize, height: qrSize };
  }
  ```

### D. iOS Safari Auto-Zoom Prevention
To maintain viewport position and prevent iOS Safari from triggering an automatic viewport zoom when focused:
- Any form input, text area, or selection dropdown field in the mobile UI must be styled with a `font-size` of strictly **`>= 16px`** (e.g. `font-size: 16px` or `font-size: clamp(16px, 2vh, 20px)`).


## 14. Vanilla JS Focus-Range Preservation & Drag-Resizer Layouts

To ensure flawless user interaction and scaling boundaries when building highly dynamic Vanilla JS pages:

### A. Focus-Loss Mitigation on Dynamic innerHTML Overwrites
Replacing a container's `innerHTML` while the user is actively typing inside a child input destroys the DOM focus and caret range. To seamlessly preserve input state:
1. **Layout Isolation**: Position global search elements (e.g. `#rawInvSearch`) physically outside the target dynamic container (e.g. `rawTableContainer` housing the dynamic `#invTableWrap`).
2. **Caret Selection & Focus Restoration**: For inline column-level filters that must be redrawn dynamically on `keyup`:
   - Prior to redrawing the table, capture the currently focused element's custom descriptor attribute (e.g., `data-col`) along with its `selectionStart` and `selectionEnd` cursor range metrics.
   - Immediately post-render, query the fresh DOM tree for the matching input, restore its `focus()`, and re-apply the caret range via `setSelectionRange(start, end)`.

### B. Drag-Resizer Flex Pane Adaptability
In horizontal/vertical split-pane layouts (such as the BOMS or STOCKPILEZ Raw Component split-pane layout separated by a draggable resizer):
- Dynamic inner containers must never enforce rigid flex weights or absolute widths that overlap adjacent elements.
- The resizing control (`initHorizontalResizer()` or equivalent) must directly target and adjust the width of the outer layout parent container (e.g. `rawTableContainer`), forcing the adjacent elements to absorb flex-shrink/grow distribution organically and cleanly.


## Serverless & Edge Functions

### Webhook Idempotency, Database Constraints & Auth Security
To prevent race conditions during simultaneous Shopify webhook transmissions (e.g., `orders/create`, `orders/paid`, and `orders/updated` arriving within milliseconds of each other) while preserving support for multi-line same-SKU exchanges, the architecture enforces a three-layer defense:
1. **Webhook Event-ID Deduplication (`shopify_webhook_logs`):** `shopify-webhook` logs each delivery by its `UNIQUE(shopify_event_id)` key. On a `23505` collision, deliveries already marked `'processed'` or `'pending'` (< 2 minutes old) return `200 { success: true, deduplicated: true }` immediately instead of re-executing. Both `products/*` and `fulfillments/create` mark their log entries `'processed'`. `shopify-force-sync` supplies a deterministic `x-shopify-webhook-id` (`force-sync-${internalOrderId}-${updated_at}`) and topic `orders/updated`.
2. **Load-Bearing Partial Unique Index (`public.sales_ledger`):** `idx_sales_ledger_order_line_item_unique` enforces `UNIQUE (order_id, line_item_id) WHERE line_item_id IS NOT NULL AND line_item_id <> ''` (replacing the dropped legacy `sales_ledger_order_sku_unique`). Legacy CSV rows (`line_item_id IS NULL`) remain unaffected, and same-SKU exchanges remain permitted because each Shopify line item carries a distinct `line_item_id`.
3. **Bounded `23505` Retry & Monotonic Merge (`shopify-webhook/index.ts`):** Concurrent distinct-topic webhooks that collide on `23505` during `INSERT` retry the `SELECT → split → INSERT/UPDATE` cycle (up to 3 total attempts) and converge cleanly via selective `UPDATE`. Monotonic merge guards prevent out-of-order webhooks from regressing `fulfillment_status = 'fulfilled'`, wiping `tracking_number`/`carrier_name`, overwriting custom `transaction_type`, or clobbering manual/Billing CSV `actual_shipping_cost` (since v55 a `Label:`/`Cost:` tag is adopted only under the order-level postage precedence in §7: never over a protected or legacy cost, never double counted across rows; `net_profit` is recalculated from the decided cost).
4. **Edge Function Authentication:** Native Shopify deliveries are verified with constant-time `crypto.subtle.verify` HMAC-SHA256. Manual UI webhook replays (`action: 'replay'`) and all `shopify-force-sync` calls require an authenticated `Authorization: Bearer <jwt>` whose `user_profiles.role = 'admin'`; replay strictly replaces the request body/topic with `structuredClone(logEntry.payload)` from `shopify_webhook_logs`.

### Storefront Aliases Schema (`public.storefront_aliases`)
To support Shopify and Etsy multi-channel variant mapping, the `storefront_aliases` table maintains storefront SKU mapping constraints:
* **`product_sku` (text, Primary Key / Foreign Key)**: References the internal product recipe SKU code (originally named `alias_sku`).
* **`shopify_sku` (text, Nullable)**: Stores the actual Shopify SKU code associated with the storefront alias, matching Shopify catalog sync variant SKU mappings.
* **`is_primary` (boolean, Default false)**: Designates whether the alias is the primary mapping source when multiple storefront channels map to the same internal recipe, overriding emulated fallbacks.

### Boot-Time Storefront SKU Mapping Scanner & Real-Time Sync Recalculator
The system implements a continuous data integrity scanning protocol for storefront (Shopify/Etsy) transaction logs.
1. **Boot Scanner**: During initial application load, `window.scanOrphanStorefrontSKUs` automatically reviews the `sales_ledger` table (`salesDB` memory) against active mappings in `storefront_aliases` (`aliasDB`) and product records in `productsDB`. If storefront SKUs lack valid mappings or reference missing recipes, they are classified as orphans and trigger a pulsing flashing neon orange/red alert button (`#btnUnmappedSkuAlert`) in the header.
2. **Interactive Mapping & Recalculation**: Clicking the alert navigates to the upgraded SKU Alias Manager panel card, which partitions mappings into `🔗 Active Mappings` and `⚠️ Unmapped / Orphans` tabs. Selecting a recipe and executing `MAP` fires `window.resolveOrphanSKUMapping`, which:
   - Persists the mapping to `storefront_aliases` and updates local state.
   - Triggers the forensic accounting engine `window.runForensicAccounting` on sibling lines for all historical orders containing the unmapped SKU.
   - Automatically recalibrates the `cogs_at_sale`, `transaction_fees`, and `net_profit` fields, pushing updates to Supabase in parallel via `Promise.all`.

### Dynamic Audit Metrics Grid & Secure Mobile Wi-Fi Tunneling

The application integrates real-time physical inventory counting and remote capture tools over local Wi-Fi.
1. **Dynamic Metrics Grid**: The Physical Audit card renders a unified 6-column glassmorphism layout for all item classifications (including finished good recipes, sub-assemblies, and catalog raw goods). This provides granular, synchronized visibility into **Purchased / Produced**, **Proto Consumed**, **Prod Consumed**, **Total Consumed**, **Scrapped**, and **Expected Stock**, with all metric boxes mapped to their canonical STOCKZ hex colors (Prototype is purple `#8b5cf6`, Production is blue `#3b82f6`, Consumed is red `#ef4444`, Scrap is maroon `#b91c1c`, Expected Stock is amber/orange `#f59e0b`) to maintain absolute visual and mathematical consistency.
2. **Secure Mobile WebRTC Tunnels**: Modern mobile WebRTC standards block camera/scanner access on non-secure `http:` connections. The local Wi-Fi IP override inputs support full `https://` protocol-aware overrides (e.g., from `ngrok` or `localtunnel`), preserving secure tunnels to bypass WebRTC blocks natively on handheld devices.
   - **Phone pairing (`fix/security-must-fix` Batch 2, 2026-12-24):** both phone tools (PACKERZ SOP camera **REMOTE MOBILE** with `tools/remote-capture.html`; STOCKZ **📦 Cycle Counts → 📷 SCAN PORTAL → 📱 Smartphone Link** with `tools/remote-scanner.html`) pair through `assets/js/pairing-engine.js` (`window.PairingEngine`, tests `tests/pairing-engine.test.js`). Each pairing has a fresh random 32-hex code carried only in the QR link fragment (`#code`), drawn locally with the pinned QR library; the Realtime broadcast channel (`neogleamz-camera-sync-<code>` / `neogleamz-cc-sync-<code>`) is open only while the pairing screen is open. The first phone to send `MOBILE_CONNECT {deviceNonce}` claims it (`PAIRING_ACK` / `PAIRING_REFUSED {reason}`); every later phone message must carry the same `deviceNonce`. Unclaimed codes renew after 10 minutes; a linked pairing ends at Close / Back / Save & Close / phone Discard or after 4 hours. No sign-in is ever sent to the phone: the scanner page needs only the channel; the capture page asks `UPLOAD_PERMISSION_REQUEST` and the Hub replies `UPLOAD_PERMISSION {path, token}` from `createSignedUploadUrl` (Hub-chosen folder and `remote-<ms>-<hex>.jpg` name, max 50 per pairing). The Hub accepts "photo done" and delete requests only for paths it issued in that pairing and performs storage deletes itself. The cycle-count screen shows only the last 4 characters ("Pairing code ends …xxxx"). The automatic wake-up of a second signed-in Hub window on a phone was dropped (owner 2026-12-24). Phone pages load supabase-js 2.110.0 and html5-qrcode 2.3.8 with SRI.
   - **Server-checked phone links (`fix/hub-followups` Batch 2, 2026-12-26):** before drawing a QR code the Hub registers the link with `PairingEngine.registerLink(client, topic)` (inserts `{topic}` into `public.phone_links`, after clearing links older than 24 hours) and then opens the channel with `PairingEngine.linkChannelOptions()` (a fresh `{ config: { private: true } }` per call, because supabase-js rewrites the object it is given; never pass the frozen `LINK_CHANNEL_OPTIONS`). Link names come only from `PairingEngine.linkTopic('cc'|'camera', id)`. `startCcPairing` and `beginCameraPairing` are async, never reject and use a start counter so a Close or renewal during registration opens nothing. A refused registration, or a refused or timed-out join before the first `SUBSCRIBED`, ends the pairing, clears the QR and shows "Could not start a secure link. Reload the Hub and try again." (no fallback to an unchecked link). Close, Back, renewal and stop remove the link (`PairingEngine.revokeLink`, fire and forget). The cycle-count link is registered when the 📦 Cycle Counts window opens, not at 📱 Smartphone Link. Phone pages show "Could not join the secure link" / "Scan the new QR code on your PC." if refused before their first connect. The camera phone page now requires its `deviceNonce` on every Hub message (fail closed) and the Hub adds it to all camera messages. Cycle-count `MOBILE_SAVE_COUNT` is bounded by `PairingEngine.boundedAuditQuantity` (0 to 1,000,000) and `boundedAuditNotes` (500 characters), and the item key (also for `MOBILE_ITEM_SELECTED`) must be a listed item. After a ship that changes the link form, reload every open Hub tab and rescan the QR. Schema: § 3 "Hub Phone-Link Access". **Local phone testing (2026-12-26):** a phone opening the scanner from `http://<PC LAN IP>:5500` is not a secure page, so the live scanner camera is blocked there (the Chrome "insecure origins treated as secure" flag did not help on the owner's Pixel). Pairing, the item dropdown and the SOP camera (it uses the phone's own camera app) still work locally; check the scanner camera on the HTTPS live site after `/ship-it`. The scanner now names the real camera start failure ("Insecure Context (HTTP)" only when the browser reports the page as not secure; otherwise "Camera Blocked", "Camera In Use", "No Rear Camera Found" or "Camera Could Not Start") and retries on a PHONE ONLY / PC ONLY / BOTH tap.
   - **Cycle-count phone link and SOP Media Library (`fix/hub-bug-fixes` Batch 2, 2026-12-26):** the scanner page's planning sliders send `MOBILE_PLANNING_UPDATE {minTarget, leadTime}` as numbers after pairing (at most one send every 150 ms, last value always sent); the PC clamps each value to its slider's `min`/`max` and answers `PC_PLANNING_UPDATE {itemKey, planning}` (velocity, reorder point, alert badge; the phone's sliders are not moved). Every PC-to-phone message carries the phone's `deviceNonce`, and the phone ignores messages without it. The phone valuation preview uses `PC_STOCK_UPDATE.cost`, kept only for the selected item. **Plain values only (`fix/hub-followups-2`, 2026-12-26):** the PC sends no markup to the phone. `PC_STOCK_UPDATE` carries `tiles` (six numbers: raw item = purchased, proto consumed, prod consumed, total consumed, scrapped, expected; recipe = prod produced, proto produced, sold + prod consumed, proto consumed, scrapped, expected); `planning` carries `alertState` (`reorder` or `healthy`); `PC_HISTORY_UPDATE` is `{itemKey, status: ok|empty|error, rows}` (at most 100 rows of 11 plain fields, text capped). The phone page builds its tiles, history rows and badge with DOM text, takes labels and colours from its own constants, shows history only for its selected item, and has history Empty and Error texts. An open phone page must be reloaded once after a deploy that changes these messages. **Close Portal** (`#closePortalBtn`, 48px) calls `window.close()` and, if the tab stays open, shows the `#closePortalFallback` panel "You can close this tab now". The SOP editor toolbar's **📎 Library** button opens `sopMediaPickerModal` in browse-and-manage mode (`window.openSOPMediaLibrary`: no insert, no TAKE PHOTO, its own sub-heading `#sopMediaSubtitle`); the inline editors still open it in insert mode. The library builds its cards and breadcrumb as DOM text, accepts only its own drag type, deletes folders recursively (10 levels max), runs one storage action at a time, and its close button is a red 48px **Close**. Background-click close is fixed for `sopMediaPickerModal`, `sopAuditLogModal`, `packerzArchiveModal` and `sopTokenGuideModal`.
3. **Cross-Archive Operator Auditing**: Operator identities (email and ID captured from `window.currentUser` or `'guest_operator'`) are recorded at creation, completion, and archiving across Batchez, Layerz, and Packerz logs without database alterations. This is done by storing the operator metadata in existing JSONB columns (`wip_state` and `packer_telemetry` arrays) and displaying them within the expanded card details of the Archive Explorer and SOP Audit Log modal.
4. **Prototype Print Queue Accounting**: Print jobs spawned from a parent Prototype Work Order inherit the `wip_state.batch_type = 'Prototype'` tag. When finalized, `executePrintInventoryMath` dynamically registers the printed parts under the Prototype Produced pool (`prototype_produced_qty`) and components under the Prototype Consumed pool (`prototype_consumed_qty`), preventing prototype print metrics from misaligning the standard Production inventories.

### Diagnostic & Administration Scripts

To preserve repository cleanliness, all one-shot Python/JS diagnostic utilities, trace scripts, and administrative hooks (such as dump_buttons.py, trace3.py, and database schema checkers) MUST be stored exclusively inside the scripts/ directory. No loose diagnostic or utility scripts are permitted to reside in the repository root.

### Root Directory Isolation & Whitelisting Standard (CRITICAL)
To maintain absolute workspace hygiene, a strict, programmatic root-level file whitelist is enforced globally. 
* **Whitelisted Root Files:** The only authorized files permitted in the repository root are configuration assets (`.gitignore`, `.eslintrc.json`, `eslint.config.mjs`, `jest.config.js`, `.hintrc`, `.htmlhintrc`, `.prettierrc`, `.prettierignore`, `package.json`, `package-lock.json`, `.env.example`, `.env.local`), core markup templates (`index.html`, `qa-dashboard.html`), and standard documentation (`README.md`, `CHANGELOG.md`).
* **Interactive Diagnostic Output Rule:** Any diagnostic outputs, console logs, buttons dumps (such as `all_buttons.txt`, `modals_trace.txt`, `pane_orders.txt`), or scratchpads must be created either inside a dedicated `/diagnostics/` subfolder, or securely stored under the local developer sandbox `C:\Users\Chriviper\.gemini\antigravity-ide\brain\<conversation-id>/scratch/`.
* **Programmatic Git Hook Guardrail:** Enforced via [.githooks/pre-commit](file:///d:/GitHub/neogleamz.github.io/.githooks/pre-commit) (active via `git config core.hooksPath = .githooks`), which automatically runs during any `git commit` and executes three sequential gates: (1) **Root whitelist check** — parses staged changes; any unwhitelisted root-level file aborts the commit immediately. (2) **Blocking XSS audit** — runs `node scripts/xss-audit.js` (no `--warn`); promoted from advisory to blocking mode on 2026-07-01 after the codebase reached 0 violations, so any new forbidden DOM-injection pattern (UNGUARDED_INNERHTML, FORBIDDEN_TERNARY, inline handlers, unsanitized `document.write`) aborts the commit outright. (3) **Automated version bump** — runs `npm run version:bump` and auto-stages [assets/js/system-version.js](file:///d:/GitHub/neogleamz.github.io/assets/js/system-version.js) + [index.html](file:///d:/GitHub/neogleamz.github.io/index.html) cache-busters into the same commit.

---

## 📚 8. Supplementary Architectural Documentation

To maintain deep topological and execution context for developer agents, the following dedicated architectural resources are maintained inside the `/docs/` directory:

| Document / Asset | Absolute Path | Description / Core Structure | Key Contents |
| :--- | :--- | :--- | :--- |
| **Canonical Nomenclature Dictionary (generated)** | [nomenclature_dictionary.md](file:///d:/GitHub/neogleamz.github.io/docs/nomenclature_dictionary.md) | Human-readable view generated from tools/nomenclature-registry.json — do not hand-edit. Standardizes the mapping between user-facing UI Tab Labels, canonical DOM IDs, legacy-alias notes, rename-forbidden identifiers, and dynamic-id allowlist patterns. | Regenerate via `node scripts/generate-nomenclature-dictionary.js`. For the full Mermaid Architectural Topology Blueprint, see this document's own §0 (single canonical copy). |
| **Canonical Nomenclature Registry (machine authority)** | [nomenclature-registry.json](file:///d:/GitHub/neogleamz.github.io/tools/nomenclature-registry.json) | The single machine-readable source of truth for hub/pane canonical names, legacy-alias records, rename-forbidden identifiers, and dynamic-id allowlist patterns. | Consumed by the generated dictionary above and by the Phase 2 nomenclature scanner (`scripts/nomenclature-audit.js`, N1–N7 checks). |
| **Global Architecture Blueprint** | [diagram-1.svg](file:///d:/GitHub/neogleamz.github.io/docs/diagram-1.svg) | A fully compiled high-resolution vector SVG blueprint rendering all Neogleamz hubs, modal triggers, and dynamic visual interactions. | Provides a high-resolution topological visual matching the core Nomenclature dictionary structure. |
| **Task Engine Evolution** | [task_engine_evolution.md](file:///d:/GitHub/neogleamz.github.io/docs/task_engine_evolution.md) | Documents the Vanilla JS Kanban board and split-pane resizer architectures, contrasting feature sets with linear/agile tools. | Contains a detailed Database ERD mapping `PROJECTZ`, `CYCLEZ`, `SPRINTZ`, `TASKZ`, `TASK_DEPENDENCIES`, and `TASK_TEMPLATES` schemas. |
| **Shared Archive Explorer Diagram** | [test_shared.md](file:///d:/GitHub/neogleamz.github.io/docs/test_shared.md) | A focused architectural map illustrating shared UI sub-modules. | Visualizes how the BATCHEZ pane (MAKERZ) and PACKERZ pane (FULFILLZ) seamlessly leverage a shared Archive Explorer. |

All developers and subagents must consult these specialized documents to maintain system-wide architectural consistency.


# Core Instruction: Database Engineering Over Frontend Bandages

1. **Know the Schema:** You must always be 100% aware of the current Supabase PostgreSQL schema. When handling data logic, query the schema and constraints first to understand the absolute source of truth.
2. **Database Engineer Hat:** When facing a scenario where frontend UI logic or data mapping feels convoluted or requires heuristic "bandages" (fuzzy string matching, guessing, complex fallbacks), STOP immediately.
3. **Challenge Dogma:** Question the underlying database constraints and schema. Often, a dogmatic `UNIQUE` constraint or a missing column is the true root cause. 
4. **Architect Explicit Truth:** Instead of writing sloppy frontend JavaScript to guess data lineage, architect the backend to permanently and explicitly store the truth. Use explicit references, UUIDs, foreign keys, and direct column mappings to eliminate ambiguity.
5. **Backend First:** The database is the ultimate source of truth. Fix the architecture at the root, and the frontend will naturally become simple and clean.

### Label Inventory Architecture
* **Labelz vs Barcodz vs Stockz:** The physical sticker inventory is tracked natively in Stockz (inventory table) using an `is_label: true` flag to categorize it as a raw material. The visual template and coordinate mapping for printing is stored independently in `label_designs` (for Labelz pane) and `barcodzDB`. The physical inventory systems and the design matrix are bridged cleanly via the `slug` (e.g., `142-glowz-round`). This prevents visual JSON from bloating the financial inventory ledger while enabling true physical deduction during product SOP finalization.
* **Recipe Manager Barcode Bypass:** When recipes are scanned by the Recipe Manager Staging modal or on boot, barcode labels (which natively use the `BARCODE_LABEL:::` component prefix) must be strictly bypassed. Because they are not strictly physical "raw material" entries inside the core `catalogCache`, running standard validation against them will falsely trigger an "Orphaned" state. The validation engines exclusively skip `RECIPE:::` and `BARCODE_LABEL:::` prefixes.

---

## 🏗️ 15. Zero-Drift Sandbox Protocol (Local Engine)

To resolve systemic SQL timeout failures and circular foreign key constraint errors during full database restores via Supabase Edge Functions, Neogleamz enforces the **Zero-Drift Sandbox Protocol**.

### A. Local Node.js Engine (`local-engine.js`)
* **Purpose**: Orchestrates heavy, long-running backup (`npx supabase db dump`) and Docker-based `psql` restore operations natively on the host machine to bypass the 10-second serverless timeout hard limits.
* **Architecture**: `node tools/local-engine.js` (started by `START_NEO_ENGINE.bat`) listens on `127.0.0.1:4000` only and serves `GET /ping`, `GET /api/vault/sql-backups`, `POST /api/vault/sql-backup`, `POST /api/vault/sql-restore` and `POST /api/sandbox/backup-and-start` (callers: NEXUZ → BRAINZ buttons in `system-tools-module.js`).
* **Request rules (`fix/security-must-fix` Batch 2, 2026-12-24; tests `tests/local-engine-security.test.js`):** every request needs an exact allowed `Origin` (`https://neogleamz.github.io`, `http://127.0.0.1:5500`, `http://localhost:5500`) and `Host` (`127.0.0.1:4000` / `localhost:4000`), otherwise 403 with no CORS headers (so opening the address directly in a browser tab now returns 403). Allowed origins are echoed exactly with `Vary: Origin` (preflight cache 600 s). Restore bodies must be JSON, at most 2 KB, keys `file` and `target` only; `target` is `sandbox` or `production` (production stays blocked); `file` must match `^(schema|data)_<ISO-time>.sql$`, exist in `supabase/dumps` and resolve inside it (refusals 400/404/413/415 as `ERROR:` lines). The sandbox restore runs `docker` with an argument array and no shell; the fixed `npx` commands use a literal-only runner. Errors never echo internal messages. The module exports its helpers and only listens when run directly.
* **HTTP Chunked Streaming**: During a heavy task (e.g., executing `psql`), the engine does NOT wait for the entire process to finish before returning a response. Instead, it leverages HTTP Chunked Transfer Encoding (`Transfer-Encoding: chunked`) and `res.write()` to stream `stdout` and `stderr` logs back to the frontend in real-time.

### B. Frontend VAULT TRACE Terminal Integration
* **Streaming Parser**: The frontend module (`system-tools-module.js`) utilizes `fetch()` with native `ReadableStream` and `TextDecoder` to ingest the chunked HTTP chunks from the local engine as they arrive.
* **Live DOM Repainting**: Rather than freezing the UI, the frontend dynamically repaints the incoming logs line-by-line into a visual Terminal window (`#backupProgressTerminal`; the sandbox card uses `#engineTerminal`), giving the operator full confidence and transparency into the internal Docker process.
* **Backup list (BRAINZ → SQL RESTORE `#sqlBackupSelect`)**: `window.fetchSqlBackups()` runs when the BRAINZ pane opens (`showNexlPane`), after a successful CONNECT ENGINE and after FULL SQL BACKUP — not at page load. States: Loading backups... / Local engine offline (start `START_NEO_ENGINE.bat`, then CONNECT ENGINE) / No backups yet / the `data_` files newest first.
* **Global Whitelists**: To prevent ESLint errors, any new local engine interaction functions must explicitly define global variables or rely on native browser APIs (e.g. `window.pingLocalEngine()`, `/* global TextDecoder */`).

### C. Restricting Circular Foreign Key Blocks
* **The Problem**: Restoring a database with tightly coupled tables (e.g. Task Engine subtasks linking to parents) natively triggers `circular foreign-key constraints` errors in standard `psql` pipelines.
* **The Solution**: The backup step prepends `SET session_replication_role = 'replica';` to every data dump (and the sandbox start prepends it to the seed), so the restore's `psql -f` runs with constraint validation suspended. This temporarily suspends strict constraint validation during the import, allowing all rows to insert organically before constraints are verified, preventing deadlock failure cascades.

---

## 16. Sub-Assembly Scrap Propagation & Realtime Sync UI Safeguards

### A. Sub-Assembly Scrap Propagation to Raw Materials
When a sub-assembly (e.g. `Haloz LED Strip`) is finalized as scrapped (either as the main product of a work order or a nested component), the system automatically rolls down its Bill of Materials (BOM) recursively via `getRecursiveRawMaterials` to identify the constituent raw components (such as JST connectors or LED strips).
- The system **deducts** the proportional recipe quantity of these raw materials from the `consumed_qty` (CONS) column.
- The system **adds** the exact same quantity to the `scrap_qty` (SCRAP) column.
- This shifting ensures that the materials consumed inside scrapped products are reported in the scrap columns on the stockpile dashboard without double-deducting them (retaining perfect physical stock calculations).

### B. Archived Work Order Detail View Safeties
In realtime multi-tab workflows, database updates to a work order can trigger background sync repaints across multiple browser instances.
- The detail pane rendering engine (`renderActiveWO`) enforces a strict lifecycle guard. If the active work order has a status of `Archived`, or if the work order has been deleted, the detail container (`woMainArea`) is immediately hidden (`display = 'none'`) instead of remaining visible with clickable stages.

### C. Cycle Count Reason Code Strict Validation
To prevent mismatched or legacy reason code strings from the mobile remote scanner polluting database ledgers:
- The desktop sync receiver strictly validates the incoming count's reason code against the official allowed list.
- If an incompatible code is detected, the desktop rejects the save, shows an error toast, and broadcasts a `PC_OUTDATED_MOBILE` command back to the handheld device.
- Upon receiving `PC_OUTDATED_MOBILE`, the handheld device alerts the operator and automatically triggers a `window.location.reload(true)` to force-load the latest live build.
