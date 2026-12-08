# HealthData Studio

A minimal React + TypeScript conversion of `healthcare_data_studio.html`. The original HTML is retained as the design reference. The application reuses its CSS, five-page workflow, navy sidebar, typography, cards, tables and responsive layouts, with Lucide icons.

## Run locally

Use Node.js 20.19+ or 22.12+ and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

```bash
npm run build     # TypeScript check and production build in dist/
npm run preview   # Preview the production build
```

For static hosting, configure a fallback to `index.html` for React Router paths such as `/silver`, `/gold`, `/lineage` and `/agent`.

## Demonstration walkthrough

1. **Dashboard / Bronze:** click **Connect** on Salesforce (EHR), Oracle Siebel (Claims), and/or SAP (Pharmacy). Each simulated connection automatically discovers and checks its bundled extracts. Inspect the pre-ingestion matrix, file-level report and PAT-1001 patient preview, then click **Ingest valid data into Bronze**. Connecting every source is optional; failed extracts are excluded.
2. **Silver:** click **Run processing**. Inspect calculated processing statistics, consolidated masters, source crosswalks and heuristic match scores. **Approve merge** joins a suggested identity pair; **Reject merge** keeps both records. You can undo a decision before publication. Resolve every queued case, then **Publish to Silver**.
3. **Gold:** select the three privacy steps and click **Run privacy processing**. Inspect an actual before/after example and demo validation results. All three steps must pass before **Publish to Gold**. The published dataset preview contains only allowlisted analytics fields.
4. **Data lineage:** inspect connector provenance, accepted/excluded extracts, stage outputs and transformation details, then open Agent Studio.
5. **Agent Studio:** automatically connects to published Gold data. Ask an example question to see locally calculated metrics, tables and charts. **View response lineage** opens the metric's transformation path and the original question. The page has no upload, attachment or dataset selector.
6. **Recheck** replaces a connector’s previous checked data; **Disconnect** removes it. Both invalidate Bronze and all downstream publications. **Reset demo** disconnects all sources, clears data/results/conversations, cancels pending state updates and returns to Dashboard.

The three valid connector extracts contain **26 source rows**: 8 EHR, 10 Claims and 8 Pharmacy. There is one exact duplicate claim and one suggested name conflict (Sarah Johnson / Sara Jonson). Approving that merge produces **8 patient masters**; rejecting it produces **9**. Both paths can publish successfully. These small files are real synthetic records, rather than the original prototype's fixed 50,000-row placeholder counts.

## Source connectors and pre-ingestion checks

| Connector     | Illustrative feed | Discovered extracts                              | Expected result                             |
| ------------- | ----------------- | ------------------------------------------------ | ------------------------------------------- |
| Salesforce    | EHR               | `ehr_synthetic.csv`, `ehr_corrupted.json`        | 1 valid CSV (8 records), 1 malformed JSON   |
| Oracle Siebel | Claims            | `claims_synthetic.csv`, `claims_unsupported.xml` | 1 valid CSV (10 records), 1 unsupported XML |
| SAP           | Pharmacy          | `pharmacy_synthetic.csv`                         | 1 valid CSV (8 records)                     |

These platform-to-feed assignments are synthetic demo examples, not claims about real platform capabilities. All connectors start disconnected. They require no credentials, OAuth, configuration or external API calls. Manual uploads and manual sample-loading controls have been removed.

Connecting runs **Connecting → Checking → Connected**, with an issues indicator when corrupted or unsupported extracts are found. The matrix shows discovered files, checked files, valid files, corrupted files, unsupported formats and records ready for ingestion, by connector and in total. With all three connected, there are **5 discovered/checked files = 3 valid + 1 corrupted + 1 unsupported**, and **26 valid records**. Counts are calculated from the fixture manifests, actual parsing results and file contents, not fixed dashboard metrics. Failed files remain visible with their reasons and never enter the downstream dataset.

Retrieval failures (including HTTP errors or missing fixtures served as an HTML fallback) produce a retryable scan error, not a corrupted-file count. A failed scan does not retain that connector’s previous data or partially retrieved extracts. Click **Recheck** to retry; other connectors retain their valid data. While connecting, scanning or processing, conflicting actions are disabled. Reset stays available.

The patient preview shows **PAT-1001** across EHR, Claims and Pharmacy: 1 EHR row, 3 Claims rows (including an exact duplicate), and 2 Pharmacy rows. It retains raw source fields and does not match, deduplicate or merge records. Each panel shows a connection/checking prompt until its source is ready. Source rows and preview data remain in browser memory across navigation.

## Connector extract formats

- CSV with a nonempty, unique header row. Quoted commas, escaped quotes, multiline fields, UTF-8 BOM and CRLF are supported. Blank lines are ignored; malformed rows are rejected.
- JSON arrays of record objects, a single record object, or an object containing a `records` or `entry` array. Nested values can be previewed, but the demo transformation uses flat fields; it is not a FHIR resource parser.
- The bundled extracts use a consistent `patient_id` across source systems for matching. Recognized fields include `patient_name`, `dob` (`YYYY-MM-DD`), `phone`, `email`, `diagnosis`, `practice`, `medication` and `dispense_date` (`YYYY-MM-DD`). Headers are case-insensitive and spaces/hyphens are converted to underscores. Common aliases are supported in `mockService.ts`.
- Missing patient IDs are kept separate, never silently merged by name. Unknown fields remain visible in raw previews but are excluded from Gold.
- `public/sample-data/` contains the three valid CSVs, two intentional failure fixtures, and an additional valid JSON parsing example. The additional valid JSON example is not part of the connector manifests.

## Calculated values and simulations

**Calculated from source inspection and records:** discovered/checked/valid/corrupted/unsupported counts, record counts, extract sizes, patient previews, exact duplicate counts, normalized rows, master counts after decisions, known sensitive-value counts, demo validation outcomes and Agent Studio aggregates.

**Demonstration behavior:** Connections and source discovery use local fixture manifests and short delays. Bronze ingestion/publication are in-memory flags with a short delay. Silver uses simple exact ID matching, whitespace/header cleanup, exact row deduplication and heuristic name similarity. Candidate review is bounded to the first 500 masters and at most 20 non-overlapping cases; this is not an MDM system. Match confidence is not a clinical probability.

Gold excludes known direct identifiers, creates sequential demo patient tokens, generalizes birth dates into age bands and medication dates into months, and retains allowlisted diagnosis, practice, medication and source labels. Arbitrary fields are excluded, but retained free-text labels are not inspected for identifiers. These operations and checks do not certify privacy, consent or clinical suitability. Tokenization is not cryptographic or sufficient de-identification.

The simulated agent uses local keyword rules, not an LLM. It calculates patient, diagnosis, practice and medication summaries against published Gold. Its therapy-switch example counts patients with multiple distinct dated medications across the entire dataset; it is explicitly labeled a proxy and does not claim a six-month clinical switch definition. Practice ownership is unavailable, so it does not infer independent practices. Unsupported questions and direct-identifier requests receive explanatory responses; the keyword block is a demo, not a production access-control mechanism.

## State and backend readiness

React Context holds connector states, inspection reports, valid source rows, workflow results, privacy options and conversation in browser memory across route navigation. Refreshing or closing the tab disconnects all sources and clears everything. Connecting, rechecking or disconnecting a source invalidates downstream results immediately. A scan replaces data for that connector rather than appending it, so rechecking does not accumulate duplicates. Changing privacy options clears Gold and its conversation. Agent Studio is disabled until Gold publication; direct `/agent` visits redirect to Gold while locked. Reset also cancels pending state updates.

`src/services/mockService.ts` contains parsing and simulated processing/analytics operations. Replace its asynchronous functions with FastAPI REST calls when a backend is introduced; the page components can keep using the Context actions. No database, authentication, LLM, Reltio, Snowflake or Databricks integration is implemented.

All synthetic records and questions stay in the browser. The only application fetches load bundled sample files from the same origin. Use **synthetic healthcare data only**.

## Files

```text
public/sample-data/        Valid extracts and intentional malformed/unsupported fixtures
src/components/           Sidebar, Header, Layout, DataTable
src/pages/                Dashboard, SilverLayer, GoldLayer, DataLineage, AgentStudio
src/context/AppContext.tsx Connector lifecycle, shared state and workflow actions
src/services/mockService.ts Connector definitions, extract scanning and demo operations
src/types.ts              Shared TypeScript data types
src/App.tsx               Five routes and Agent Studio publication gate
src/main.tsx              React entry point
src/styles.css            Original CSS and responsive interaction styles
healthcare_data_studio.html Original reference, unchanged
```

## Validation

```bash
npm test          # Connector parsing, count reconciliation, errors and downstream data tests
npm run build     # TypeScript check and production bundle
```

The automated service checks use Node's built-in test runner and the existing TypeScript compiler; no additional test framework is required.
