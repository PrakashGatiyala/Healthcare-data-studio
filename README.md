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

1. **Dashboard / Bronze:** click **Load sample data**, or upload synthetic CSV/JSON files independently for EHR, Claims and Pharmacy. Inspect filenames, byte sizes, calculated record counts and **Preview**. Click **Ingest into Bronze**.
2. **Silver:** click **Run processing**. Inspect calculated processing statistics, consolidated masters, source crosswalks and heuristic match scores. **Approve merge** joins a suggested identity pair; **Reject merge** keeps both records. You can undo a decision before publication. Resolve every queued case, then **Publish to Silver**.
3. **Gold:** select the three privacy steps and click **Run privacy processing**. Inspect an actual before/after example and demo validation results. All three steps must pass before **Publish to Gold**. The published dataset preview contains only allowlisted analytics fields.
4. **Data lineage:** inspect source-file counts, stage outputs and transformation details, then open Agent Studio.
5. **Agent Studio:** automatically connects to published Gold data. Ask an example question to see locally calculated metrics, tables and charts. **View response lineage** opens the metric's transformation path and the original question. The page has no upload, attachment or dataset selector.
6. **Reset demo** clears all source data, results and conversations and returns to Dashboard.

The three default sample files contain **26 source rows**: 8 EHR, 10 Claims and 8 Pharmacy. There is one exact duplicate claim and one suggested name conflict (Sarah Johnson / Sara Jonson). Approving that merge produces **8 patient masters**; rejecting it produces **9**. Both paths can publish successfully. These small files are real synthetic records, rather than the original prototype's fixed 50,000-row placeholder counts.

## Accepted data

- CSV with a nonempty, unique header row. Quoted commas, escaped quotes, multiline fields, UTF-8 BOM and CRLF are supported. Blank lines are ignored; malformed rows are rejected.
- JSON arrays of record objects, a single record object, or an object containing a `records` or `entry` array. Nested values can be previewed, but the demo transformation uses flat fields; it is not a FHIR resource parser.
- A 20 MB limit applies to each file. Invalid selections show an error and leave existing data intact.
- For meaningful demo matching, use a consistent `patient_id` across source systems. Recognized fields include `patient_name`, `dob` (`YYYY-MM-DD`), `phone`, `email`, `diagnosis`, `practice`, `medication` and `dispense_date` (`YYYY-MM-DD`). Headers are case-insensitive and spaces/hyphens are converted to underscores. Common aliases are supported in `mockService.ts`.
- Missing patient IDs are kept separate, never silently merged by name. Unknown fields remain visible in raw previews but are excluded from Gold.
- `public/sample-data/` includes the three default CSVs and an additional EHR JSON example for manual upload.

## Calculated values and simulations

**Calculated from the loaded records:** row counts, file sizes, source previews, exact duplicate counts, normalized rows, master counts after decisions, known sensitive-value counts, demo validation outcomes and Agent Studio aggregates.

**Demonstration behavior:** Bronze ingestion/publication are in-memory flags with a short delay. Silver uses simple exact ID matching, whitespace/header cleanup, exact row deduplication and heuristic name similarity. Candidate review is bounded to the first 500 masters and at most 20 non-overlapping cases; this is not an MDM system. Match confidence is not a clinical probability.

Gold excludes known direct identifiers, creates sequential demo patient tokens, generalizes birth dates into age bands and medication dates into months, and retains allowlisted diagnosis, practice, medication and source labels. Arbitrary fields are excluded, but retained free-text labels are not inspected for identifiers. These operations and checks do not certify privacy, consent or clinical suitability. Tokenization is not cryptographic or sufficient de-identification.

The simulated agent uses local keyword rules, not an LLM. It calculates patient, diagnosis, practice and medication summaries against published Gold. Its therapy-switch example counts patients with multiple distinct dated medications across the entire dataset; it is explicitly labeled a proxy and does not claim a six-month clinical switch definition. Practice ownership is unavailable, so it does not infer independent practices. Unsupported questions and direct-identifier requests receive explanatory responses; the keyword block is a demo, not a production access-control mechanism.

## State and backend readiness

React Context holds the source rows, workflow results, privacy options and conversation in browser memory across route navigation. Refreshing or closing the tab clears everything. Uploading/removing source data invalidates downstream results. Changing privacy options clears Gold and its conversation. Agent Studio is disabled until Gold publication; direct `/agent` visits redirect to Gold while locked. Reset also cancels pending state updates.

`src/services/mockService.ts` contains parsing and simulated processing/analytics operations. Replace its asynchronous functions with FastAPI REST calls when a backend is introduced; the page components can keep using the Context actions. No database, authentication, LLM, Reltio, Snowflake or Databricks integration is implemented.

All uploaded records and questions stay in the browser. The only application fetches load bundled sample files from the same origin. Use **synthetic healthcare data only**.

## Files

```text
public/sample-data/        Synthetic CSV and JSON files
src/components/           Sidebar, Header, Layout, DataTable
src/pages/                Dashboard, SilverLayer, GoldLayer, DataLineage, AgentStudio
src/context/AppContext.tsx Shared in-memory state and workflow actions
src/services/mockService.ts Browser-only parsing and demo operations
src/types.ts              Shared TypeScript data types
src/App.tsx               Five routes and Agent Studio publication gate
src/main.tsx              React entry point
src/styles.css            Original CSS and responsive interaction styles
healthcare_data_studio.html Original reference, unchanged
```
