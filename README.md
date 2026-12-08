# HealthData Studio

A minimal React + TypeScript conversion of `healthcare_data_studio.html`. The original HTML is retained as the design reference. The application reuses its CSS, four-stage navigation, navy sidebar, typography, cards, tables and responsive layouts, with Lucide icons.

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
2. **Silver:** inspect the canonical source-record and patient-master schemas, then click **Run processing**. Open the five processing sections for executable rules, counts, Sarah’s before/after examples and complete input/output snapshots. Review quarantine records and identity evidence. **Approve merge** joins the candidate; **Reject merge** keeps both records; **Undo** rebuilds the provisional output. Check the pre-publication validation matrix, then **Publish to Silver** once every blocking check passes.
3. **Gold:** review the published Silver summary and Sarah reference, select the three privacy steps and click **Run privacy processing**. Open **Sensitive data identification**, **De-identification** and **Patient tokenization** to inspect actual classifications, field treatments, intermediate records and internal token mappings. The validation matrix must pass before **Publish to Gold**. The candidate/published dataset preview contains only allowlisted analytics fields.
4. **Data lineage:** inspect provenance and stage evidence. After publishing Gold, select a curated change and run **Preview impact** to compare source-to-KPI paths, values and dependencies. Select a KPI to inspect its field lineage.
5. **Floating analytics agent:** use the bottom-right launcher on any page. Ask workflow questions immediately or dataset questions after Gold publication. The right-side chat supports free-form questions, contextual follow-ups, minimize and expand; mobile uses a full-screen dialog. **View response lineage** minimizes chat and focuses its KPI. Conversation and draft text survive navigation.
6. **Recheck** replaces a connector’s previous checked data; **Disconnect** removes it. Both invalidate Bronze and all downstream publications. **Reset demo** disconnects all sources, clears data/results/conversations, cancels pending state updates and returns to Dashboard.

The three valid connector extracts contain **26 source rows**: 8 EHR, 10 Claims and 8 Pharmacy. There is one exact duplicate claim and one suggested name conflict (Sarah Johnson / Sara Jonson). Approving that merge produces **8 patient masters**; rejecting it produces **9**. One invalid claim amount (CLM-008) is quarantined. The reconciliation is **26 input rows − 1 quarantined row − 1 duplicate = 24 retained source rows**. Patient-master counts are a different unit: **9 before review, 8 after approval, or 9 after rejection**. Both resolved review paths can publish successfully. These small files are real synthetic records, rather than the original prototype's fixed 50,000-row placeholder counts.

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

- CSV with a nonempty, unique header row. Quoted commas, escaped quotes, multiline fields, UTF-8 BOM and CRLF are supported. Blank lines are ignored; malformed rows are rejected. Raw cell whitespace is retained until Silver performs cleansing, so the transformation evidence shows genuine before/after values.
- JSON arrays of record objects, a single record object, or an object containing a `records` or `entry` array. Nested values can be previewed, but the demo transformation uses flat fields; it is not a FHIR resource parser.
- The bundled extracts use a consistent `patient_id` across source systems for matching. Recognized fields include `patient_name`, `dob` (`YYYY-MM-DD`), `phone`, `email`, `diagnosis`, `practice`, `medication` and `dispense_date` (`YYYY-MM-DD`). Headers are matched case-insensitively with spaces/hyphens normalized for lookup. Salesforce aliases `Full_Name__c`, `Birth_Date__c` and `Email__c` map into the canonical fields. Actual mappings and raw values are recorded; the canonical schema tables describe the contract.
- Missing patient IDs or source-native keys are quarantined, never inferred from a name. Unknown fields remain visible in raw previews but are excluded from Gold.
- `public/sample-data/` contains the three valid CSVs, two intentional failure fixtures, and an additional valid JSON parsing example. The additional valid JSON example is not part of the connector manifests.

## Calculated values and simulations

**Calculated from source inspection and records:** discovered/checked/valid/corrupted/unsupported counts, record counts, extract sizes, patient previews, exact duplicate counts, normalized rows, master counts after decisions, full-master sensitive-field occurrence counts, excluded identifier values, generalized dates, tokens, validation outcomes and analytics-agent aggregates.

**Demonstration behavior:** Connections and source discovery use local fixture manifests and short delays. Bronze ingestion/publication are in-memory flags with a short delay. Silver executes the documented deterministic rules locally and retains their intermediate results. These are realistic synthetic-data examples, not production MDM or clinical validation. Match confidence is heuristic, not a clinical probability.

Gold inspects the full master, including nested arrays, and excludes direct identifiers, ID aliases, native claim/Rx IDs and source-trace identifiers. It creates sequential demo patient tokens, generalizes birth dates into age bands and medication dates into months, and retains allowlisted diagnosis, practice, medication and source labels. Arbitrary fields are excluded, but retained free-text labels are not inspected for embedded identifiers. These operations and checks do not certify privacy, consent or clinical suitability. Tokenization is not cryptographic or sufficient de-identification.

The simulated agent uses local keyword rules, not an LLM. It calculates patient, diagnosis, practice and medication summaries against published Gold. Its therapy-switch example counts patients with multiple distinct dated medications across the entire dataset; it is explicitly labeled a proxy and does not claim a six-month clinical switch definition. Practice ownership is unavailable, so it does not infer independent practices. Unsupported questions and direct-identifier requests receive explanatory responses; the keyword block is a demo, not a production access-control mechanism.

## Explainable Silver workflow

The page starts with the canonical contract and uses one **Run processing** action. Each independently expandable step contains its actual input/output counts, rules, reference-patient evidence and paginated batch snapshots. Preprocessing opens initially. Before a run, the page describes rules but does not present examples as executed results.

1. **Preprocessing:** map source aliases to canonical fields, preserving raw values, connector/feed, extract, native record key and the original row locator. EHR uses patient ID as its native key; Claims uses claim ID; Pharmacy uses Rx ID. Unmapped source columns stay in the raw snapshot.
2. **Cleansing:** trim/collapse whitespace, uppercase patient IDs and diagnosis labels, lowercase emails, normalize supported phones and unambiguous year-first dates (`YYYY-MM-DD` or `YYYY/MM/DD`). Dates must be real calendar dates and not future. US 10-digit phones receive `+1`; explicit international numbers accept 8–15 digits. This is a formatting rule, not external phone verification. Known demo medication labels receive consistent casing, without inferring clinical equivalence. Claims require finite nonnegative amounts with at most two decimal places. Invalid required keys/types, dates, or amounts quarantine the row; invalid optional contacts become null with a warning.
3. **Deduplication:** group by connector + feed + native key and compare normalized canonical payloads. Identical duplicates retain one input plus the eliminated row’s provenance. Conflicting payloads under the same key quarantine all versions. Different claim/Rx IDs remain separate events.
4. **Identity matching:** shared IDs link automatically only where supplied DOBs do not conflict. Contradictory DOB clusters stay separate for review. Different IDs with normalized name edit similarity of at least 75/100 enter the review queue; equal supplied DOB adds 10 points, capped at 99. This score never causes an automatic different-ID merge. Matching uses every master in the small synthetic batch.
5. **Survivorship:** valid demographics/contact values prefer EHR, then Claims, then Pharmacy. Native record IDs break ties within a source; connector/extract/row locators provide stable final tie-breakers. No recency is inferred. Each selected field records all candidates, the winning source row and the rule. Distinct diagnosis/practice labels, claims and medication events retain their source provenance. Approved merges preserve the EHR-anchored patient identifier and all accepted aliases.

**Sarah throughout the pipeline:** Salesforce supplies a padded name, year-first slash DOB, formatted phone, uppercase email and lowercase diagnosis. Claims supplies uppercase name and conflicting contact values; Pharmacy supplies medication formatting differences and Sara Jonson/PAT-1099 with matching DOB but an invalid optional email. Sarah’s primary EHR/Claims/Pharmacy rows and the unmerged identity candidate remain inspectable independently. The duplicate CLM-009 payloads are shown side by side. Approval produces Sarah Johnson/PAT-1001 with both patient IDs, two distinct claims and three distinct medication events; EHR contact values win. Rejection keeps PAT-1099 separate. Undo restores the original pending candidate, without mutating the snapshots.

**Publication validation:** the matrix shows severity, checked population, issue count, disposition and impact. It covers canonical required fields, dates, amounts, conflicting duplicate keys, retained-key uniqueness, optional fields, identity decisions, master IDs, provenance and source-row reconciliation. Quarantined failures and optional warnings do not block valid output. Pending identity reviews, inconsistent review decisions, missing output masters, broken provenance or count mismatches do block publication. The same validation is recomputed by the service publication action, independently of the button state.

Intermediate canonical/cleansed/retained rows, field changes, duplicate decisions, quarantine reasons, base identity groups, survivor evidence and validation results live in Context across navigation. Approve/Reject/Undo rebuild masters and validation from retained source rows, so connector order cannot determine field winners. A source recheck/disconnect or reset invalidates the complete audit trail along with downstream publication. Gold continues to use the published master fields; claims and row-level audit data do not enter the aggregate agent payload.

## Explainable Gold privacy workflow

Only **published Silver** masters feed Gold. One **Run privacy processing** action records the run timestamp, source snapshots, classifications, field transformations, intermediate analytics records, token mappings and validation results. Each of the three independently expandable evidence sections displays its rules and measured input/output counts; identification opens initially. Before a run, no transformations are presented as executed results.

- **Sensitive data identification:** walk every populated scalar path, including nested claims/events, approved patient ID aliases, source row locators and provenance arrays. Classify fields as direct identifiers, quasi-identifiers, clinical/financial attributes or operational metadata. Show the actual value, treatment, target path and reason. Count each populated occurrence once, even when an identical value appears at multiple paths; zero counts as a populated value, while null/empty values do not. Sarah’s evidence has a path/category/treatment/value filter, and the batch report includes every inspected master.
- **De-identification:** construct a fresh record from the existing Gold allowlist. Exclude names, contacts, original/alias/master IDs, claim/Rx IDs, detailed claims, row locators and internal metadata. Retain the approved clinical/practice/source summaries, calculate age bands from DOB on the captured UTC processing date, and replace exact medication dates with months. Sarah’s complete Silver snapshot and intermediate record are displayed side by side, with actual field-level treatment evidence. Missing, invalid, future or implausible (>120-year) DOB produces `Unknown` and a warning; invalid medication dates produce a blocking output-format failure. No age is guessed.
- **Patient tokenization:** sort masters by master ID, then assign `PTK-000001`, `PTK-000002`, and so on. One token is assigned to each published master, with no identity merging in Gold. The same batch produces the same ordering even when the input array is reordered. Tokens may change when the batch changes; they are sequential, non-cryptographic and have no persistent vault. Display Sarah’s internal master/original-ID/alias-to-token mapping separately from her final Gold record.

The reference is found using **PAT-1001**, not the first array position. Approving Silver’s candidate merge puts PAT-1099 in Sarah’s alias evidence; rejection keeps that patient separate and produces 9 Gold records instead of 8. If Sarah is absent, the reference sections show an empty state and never substitute another patient.

The switches retain their existing behavior of invalidating previous privacy results and Gold/Agent publication. An unchecked step is **Skipped**; selected downstream steps are **Blocked** when prerequisites did not complete. Intermediate evidence is available for completed steps, but Gold candidates and token mappings are produced only when all three steps finish. Changing a switch requires a fresh run.

**Metrics:** sensitive values identified count populated direct-identifier, quasi-identifier and clinical/financial occurrences. Excluded identifier values count direct identifiers actually excluded or replaced by a token. Dates generalized count usable DOB-to-band and event-date-to-month transformations. Token count describes patient masters, not field occurrences.

**Validation:** recompute step completion, exact output/nested-event allowlists, excluded identifier/trace fields, valid age/month categories, nonempty unique tokens, one ordered mapping per master, source-to-output projection agreement and input/intermediate/mapping/output reconciliation. Unknown ages are warnings; skipped/blocked steps, empty input, schema leaks, invalid month values or mismatches block publication in both the UI and service action. Stored pass labels alone never authorize publication.

**Internal evidence boundary:** input snapshots, classifications, original values and token mappings remain in `PrivacyResult` audit fields in browser memory. Only `PrivacyResult.records` is the Gold dataset used by the analytics agent; its `GoldRecord` interface is unchanged. Source IDs and mappings never enter those records. Inputs and intermediate/output arrays are copied, so processing does not mutate Silver. Navigation retains the audit; reset, source changes and privacy-option changes clear it with downstream publication. These are synthetic-data formatting and policy demonstrations, not production de-identification, privacy certification or proof of anonymity. Retained clinical labels are not scanned for embedded identifiers.

## Lineage change-impact previews

Publish Gold, select one scenario and click **Preview impact**. Supported scenarios remove a selected connector, reverse Sarah/PAT-1001 and Sara/PAT-1099’s resolved identity decision, correct Sarah’s E11.9 diagnosis to I10 in all associated EHR/Claims rows (including duplicate copies), or correct Pharmacy RX-002 from Semaglutide to Metformin. A missing source, event, diagnosis or review makes the scenario unavailable with a reason. Previews cannot be applied to the live workspace and are not a change-history feature.

The service copies the checked extracts, reruns the existing Silver rules, carries applicable stewardship decisions using patient ID/DOB/normalized-name evidence rather than generated master IDs, and runs Gold with the original privacy processing date. A new unresolved review or blocking validation failure prevents projected Gold KPIs; the published baseline remains available. Token assignment may change as the projected batch changes. Token values do not affect KPI calculations, and internal mappings are never passed to chat.

The graph highlights the stages that must be recomputed, with baseline/projected counts and row reconciliation. A Silver review change leaves Sources and Bronze unchanged. KPI cards distinguish **Value changed**, **Affected inputs; value unchanged** and **Unaffected**, using text and icons as well as color. Affected status describes dependency exposure, not a claim that the number changed. All KPIs remain visible; selecting one shows its source fields, Silver rules and Gold formula. Expand evidence to inspect actual source-field changes and diagnosis, practice, medication and source-coverage comparisons.

Shared KPI calculations cover patient masters, represented feeds, unique diabetes patients (any E10–E14 diagnosis), distinct practices, patients with medications, patients with multiple case-insensitive dated medication labels, and the therapy-switch demo proxy. Cohort/category counts can overlap. Missing denominators produce `N/A`; rate deltas use percentage points. The default approved batch has 8 masters and a 40.0% proxy; reversing the merge gives 9 and 33.3%. Correcting RX-002 gives a 20.0% proxy. Correcting Sarah’s diagnosis reduces the diabetes cohort by one without changing the patient count.

## Floating local Q&A

The agent is a shared chat window, not a workflow tab. Minimize/close preserves its conversation and draft; expand opens a larger dialog. Keyboard controls include Escape to close, restored launcher focus, and focus trapping in expanded/mobile mode. Response lineage links focus the related KPI. Legacy `/agent` bookmarks open the chat on Gold.

Free-form questions are interpreted by deterministic local rules, without an LLM. Workflow explanations cover connector checks, Silver cleansing/deduplication/matching/survivorship, Gold privacy and lineage even before Gold publication. Dataset answers calculate patient counts, diagnosis/diabetes cohorts, practices, medications, source coverage and the switching proxy from published Gold only. Follow-ups include “break that down by diagnosis,” “what about diabetes?” and “why did that change?” Ambiguous questions request a topic; unsupported requests explain the available capabilities.

A selected impact preview supplies only aggregate snapshots and comparison evidence to Q&A. Projected answers carry a **What-if projection** label; follow-ups retain that scope. Ask explicitly about **published Gold** to return to published values. A follow-up tied to an older cleared/replaced preview asks for a new selection rather than silently using another scenario. Individual patient questions remain blocked by the local demonstration rule. Raw source snapshots and token mappings are never passed to the question service.

Preview results, conversation and presentation state live in shared Context. Source changes, processing/review changes and privacy-option changes clear previews and affected conversations; reset also clears drafts, closes the panel and cancels pending state updates. Everything clears on refresh. No backend, external model, token vault or new external data requests are introduced.

## State and backend readiness

React Context holds connector states, inspection reports, valid source rows, workflow results, privacy options and conversation in browser memory across route navigation. Refreshing or closing the tab disconnects all sources and clears everything. Connecting, rechecking or disconnecting a source invalidates downstream results immediately. A scan replaces data for that connector rather than appending it, so rechecking does not accumulate duplicates. Changing privacy options clears Gold and its conversation. Workflow Q&A is available at every stage; numeric dataset answers require published Gold. Direct `/agent` visits redirect to Gold and open the floating chat. Reset also cancels pending state updates.

`src/services/mockService.ts` contains parsing and simulated processing/analytics operations. Replace its asynchronous functions with FastAPI REST calls when a backend is introduced; the page components can keep using the Context actions. No database, authentication, LLM, Reltio, Snowflake or Databricks integration is implemented.

All synthetic records and questions stay in the browser. The only application fetches load bundled sample files from the same origin. Use **synthetic healthcare data only**.

## Files

```text
public/sample-data/        Valid extracts and intentional malformed/unsupported fixtures
src/components/           Sidebar, Header, Layout, DataTable, ImpactExplorer, FloatingAgent
src/pages/                Dashboard, SilverLayer, GoldLayer, DataLineage
src/context/AppContext.tsx Connector lifecycle, shared state and workflow actions
src/services/mockService.ts Connector definitions, extract scanning and demo operations
src/types.ts              Shared TypeScript data types
src/App.tsx               Four workspace routes and legacy /agent redirect
src/main.tsx              React entry point
src/styles.css            Original CSS and responsive interaction styles
healthcare_data_studio.html Original reference, unchanged
```

## Validation

```bash
npm test          # Connector/Silver/Gold rules, impact scenarios, contextual Q&A and validation gates
npm run build     # TypeScript check and production bundle
```

The automated service checks use Node's built-in test runner and the existing TypeScript compiler; no additional test framework is required.
