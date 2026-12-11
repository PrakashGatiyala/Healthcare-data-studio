# HealthData Studio

A browser-only React + TypeScript demonstration for technical architects: **source tables → canonical healthcare models → mastered identities → governed domain products → evidence-grounded questions**. The interface keeps a short client walkthrough on the main pages, with a shared inspector for business rules, model & ontology, and execution evidence.

## Run

Use Node.js 20.19+ or 22.12+ and npm.

```bash
npm install
npm run dev
npm test
npm run build
```

Vite prints the local address. Development uses normal browser routes. Production uses hash routes (`#/silver`, `#/gold`, `#/lineage` and the legacy `#/agent` redirect), so refreshing a route works on GitHub Pages without server rewrites. No backend, external credentials, remote model or graph database is required. Application requests load bundled same-origin fixtures only.

## GitHub Pages deployment

Repository: [PrakashGatiyala/Healthcare-data-studio](https://github.com/PrakashGatiyala/Healthcare-data-studio). Deployments run from **main** using `.github/workflows/deploy.yml`: install locked dependencies, run tests, build, then publish `dist` to the `github-pages` environment.

Site: [HealthData Studio](https://prakashgatiyala.github.io/Healthcare-data-studio/). Example route: `/Healthcare-data-studio/#/silver`.

In GitHub **Settings → Pages**, choose **GitHub Actions** as the publishing source. Future updates deploy automatically after `git push origin main`; failed tests/builds stop publication. Workflow runs and the deployed URL appear in the repository’s **Actions** tab.

To preview the exact production paths locally:

```bash
npm run build
npm run preview
```

Open the preview server’s `/Healthcare-data-studio/` path. The production base path is case-sensitive. Bundled source files use the same base, and the skip-to-content link preserves the current hash route. If the GitHub repository name changes, update the production `base` in `vite.config.ts`.

## Walkthrough

1. **Bronze / Sources & ingestion:** connect Salesforce (EHR), Oracle Siebel (Claims), SAP (Pharmacy), and Membership & Eligibility. Inspect file checks and switch to **Records received** for raw columns and sample rows. Ingest valid data.
2. **Silver / Master data:** run processing. Inspect the five stages, Sarah’s candidate, simulated feature contributions and the canonical entity model. Approve or reject Sara; Undo restores pending review. Inspect the golden record and publish Silver.
3. **Gold / Data products:** build Member 360 and Claims 360. Select a product to see its grain, candidate records and contract. Use **Publish Member 360 & Claims 360** to publish both in one action after both validation gates pass. Individual publication remains available. Privacy is part of product construction rather than Gold’s entire purpose.
4. **Floating agent:** ask about the model/rules at any stage, or published product metrics after publication. Expand **How this answer was produced** to inspect ontology concepts, retrieved passages, versions, typed tools and snapshot provenance.
5. **Lineage:** select a curated change and preview its effect through the same processing services. Select a KPI to inspect its dependencies. Published data remains unchanged.

**Guided walkthrough** highlights the next action without making review decisions or skipping execution. **Business guide** opens the shared rules. Every stage has three inspection actions in this order: **Business rules**, **Model & ontology**, **Execution evidence**. Production architecture remains in the linked documentation rather than a UI tab. The agent remains a floating right-side chat, with expanded and mobile modes; it is not a workflow tab.

See [the presenter guide](docs/PRESENTER_WALKTHROUGH.md), [production reference](docs/PRODUCTION_ARCHITECTURE.md), and [stakeholder feedback](feedback_10th_Dec_Shravanti.md).

## Synthetic source contracts

| Connector                | Bundled tables                                                                                 |     Raw rows |
| ------------------------ | ---------------------------------------------------------------------------------------------- | -----------: |
| Salesforce / EHR         | EHR patients; malformed JSON failure example                                                   | 8 valid rows |
| Oracle Siebel / Claims   | Claim headers with supplied outcomes, claim lines, provider directory; unsupported XML example |  10 + 10 + 3 |
| SAP / Pharmacy           | Medication events                                                                              |            8 |
| Membership & Eligibility | Members, coverage periods                                                                      |        8 + 9 |

All connected: **9 extracts checked = 7 valid + 1 corrupted + 1 unsupported**, containing **56 parseable raw rows**. Clinical reconciliation remains **26 input − 1 invalid claim − 1 identical duplicate = 24 retained clinical rows**. The 30 reference rows have different grains and are processed separately. Counts are calculated from the actual fixtures and results, not fixed dashboard values.

The malformed JSON and unsupported XML never enter Bronze. Retrieval failures fail the connector scan, clear its previous data and allow recheck. Other sources keep their checked extracts. Rechecks replace rather than append data. CSV cells preserve whitespace until Silver cleans them; quoted fields and multiline CSV are supported. No upload controls are present.

## Modeling and identity resolution

Silver has normalized **Person, SourceIdentity, IdentityCrosswalk, Member, Coverage, Provider, Practice, Claim, ClaimLine, Adjudication, Diagnosis, MedicationEvent, Provenance, RuleExecution and Stewardship** tables.

- A person is a mastered identity; a member is a payer-specific role. Coverage is a separately keyed effective period.
- Source patient IDs are namespaced. Equal text across systems is not sufficient for an automatic merge. Core fixtures carry explicit verified enterprise crosswalk keys; PAT-1099 deliberately does not.
- Schema mapping, cleansing, date/amount checks, optional contact warnings, native-key deduplication and conflicting-payload quarantine are executable local rules.
- Candidate scoring is **simulated ML**, not a trained model: first-name similarity contributes up to 15, last-name similarity 15, DOB agreement 30, phone 20, address 10, postal code 5 and gender 5. Names use normalized edit similarity; other supplied attributes use exact normalized agreement. Explicit first/last names are not inferred from a display name. Missing fields contribute zero. Review starts at 60; scores of 85+ recommend verification. A demographic conflict prevents an automatic link. Different-ID recommendations always require stewardship.
- Sarah / Sara scores **74.9/100** in the default fixtures. This is not a calibrated probability. Exact-ID linkage and simulated recommendations are shown separately.
- Survivorship uses valid values and chooses the newest field update only when every competing valid candidate has a reliable comparable timestamp. Missing, malformed, future or incomparable times trigger **EHR → Claims → Member → Pharmacy** preference; tied timestamps use the same order. Stable native-record ordering breaks remaining source ties. Event dates, connection times and file-arrival times are not substitutes for field-update history. Valid Member demographics contribute only through a unique verified patient association with compatible DOB evidence. Distinct claims and medication events remain associated with the person; competing attribute values and duplicate provenance remain in internal evidence.

Sarah demonstrates three executed cases: her email comes from the newer Member update (`sarah.member@example.invalid`); equal phone update times select EHR; an unavailable name update selects EHR by source preference. Each comparison identifies the source, file and record, including the distinct Sara Jonson candidate. Internal attributes and field-update provenance are excluded from agent-facing products.

Member demographics are additional contributions, not extra clinical inputs. The eight accepted enrollment records retain their original business grain; the clinical reconciliation remains **26 − 1 invalid claim − 1 duplicate = 24**.

Default masters: **9 provisional, 8 after approval, 9 after rejection**. Both decisions still describe **8 payer memberships**. Sara’s rejected identity has no verified member association, so its medication event stays in Silver rather than inventing a ninth member. Approval links 8 medication events to members; rejection links 7.

The practical ontology has stable concepts, synonyms, relationships, cardinalities and rule references. **Logical data model** shows structural fields and relationships; **Semantic ontology** explains their meanings. Both views use the same registry. JSON-LD export includes classes, properties and relationships. This is not an OWL/SPARQL workbench or FHIR-conformance claim.

## Gold products and measures

**Member 360:** one payer-member per analytical snapshot. Includes demonstration tokens, age band, plan, active recorded coverage, consolidated code/medication summaries and associated claim summaries. It requires member and coverage sources and unique person links. Claims summaries are unavailable (`null`) when their supporting tables are absent.

**Claims 360:** one accepted claim header with a separate claim-line table, consistent member tokens, generalized service month, practice attribution and supplied financial outcome. It requires headers, lines, providers, members and coverage. It does not decide coverage benefits or adjudicate claims.

Default snapshot date: **2026-12-01**. Run/build timestamps are recorded separately. The default outputs are:

| Measure                               |             Value |
| ------------------------------------- | ----------------: |
| Golden persons after approval         |                 8 |
| Payer members                         |                 8 |
| Members with recorded active coverage |                 7 |
| Valid claim headers / claim lines     |            8 / 10 |
| Submitted amount                      |         $1,095.00 |
| Known allowed / known paid amounts    | $610.00 / $520.00 |
| Pending supplied outcomes             |                 2 |
| Denial rate among finalized outcomes  |     1 / 6 = 16.7% |
| Members with E10–E14 code             |                 4 |
| Medication-switch demonstration proxy |     2 / 5 = 40.0% |

Amounts use synthetic USD data. Header amounts are summed once per header, never repeated by a line join. Pending allowed/paid values are null, distinct from an explicit zero denied outcome. A service date outside recorded coverage is a visible warning, not a denial inferred by the application. A coded diabetes cohort is illustrative, not clinical validation. Practice labels do not establish organizational independence. The medication proxy uses distinct dated medication labels across the snapshot, not a clinically validated or six-month therapy-switch definition.

Each product has an independent dependency/quality/privacy gate. The prominent **Publish Member 360 & Claims 360** action validates both products before publishing them together; a blocked product prevents the joint action without partially publishing the other. Publishing one product individually first still allows the combined action to complete the pair once both pass. Service publication rechecks output allowlists, representations, keys, line reconciliation and projection integrity. Invalid outputs cannot publish just because a stored label says “pass.” Changing a privacy switch invalidates candidates, publications, projections and affected conversations. Skipped steps block downstream privacy processing; no product rows are produced unless all three privacy stages complete.

Internal privacy evidence includes the full person master and actual domain-entity projections: original member/claim keys, generalized dates, supplied amounts, coverage-derived status and final product values. This audit and private mappings never enter agent inputs. Gold outputs use explicit allowlists. Sequential tokens are not cryptographic, persistent-vault tokens or proof of anonymity. Retained free text is outside identifier-content inspection.

## Retrieval and agent boundary

The local GraphRAG index connects ontology concepts, business rules, measure definitions, product contracts and source passages through typed edges. Questions resolve entry concepts and measures, traverse up to three hops / 100 visited nodes, and select up to five connected passages using lexical relevance and graph distance. Each selected passage has a recorded path and citation. Documents are evidence leaves, so broad passages cannot expand retrieval indefinitely. Retrieval is deterministic and uses no remote embeddings.

Published Member 360 and Claims 360 records build a separate internal healthcare graph: members connect to diagnoses, medication/dispensing events, sources and claims; claims connect to diagnosis, practice, outcome and service-line nodes. Shared graph queries calculate the app’s KPIs and follow actual member-to-claim edges for cohort payments. Candidate data is never indexed by the agent, and individual graph keys never enter previews or exports.

Every question has a compact **Graph used for this answer** preview, plus an expandable graph explorer with node inspection, relationship paths, citations, snapshot/version details and aggregate evidence. A **Preview sample healthcare graph** option is available before the first question and is explicitly labeled as an example knowledge preview. Evidence facts appear only after the answer reveal completes. Read [the local GraphRAG design](docs/LOCAL_GRAPHRAG.md) for the execution and privacy boundaries.

The question service combines retrieved knowledge with typed aggregate product tools and **simulated deterministic answer composition**. It is a RAG demonstration, not live LLM generation. Answers cite knowledge-entry IDs and expose the query trace. Missing evidence or unsupported questions receive a clarification or insufficient-evidence response. Data questions require the relevant published product, including requests prefixed with “explain.” Missing publication returns an explicit **Publish Member 360 / Claims 360** request and a **Go to Gold data products** link, with no numeric placeholders, charts or result tables. Cross-product questions require both products; only missing products are requested. Workflow, ontology and rule explanations remain available before publication. An explicit projection scope persists through supported follow-ups and cannot silently switch to a newer scenario.

Every answer displays three independently expandable execution stages: **Ontology retrieved**, **Context fetched from Graph RAG**, and **LLM synthesis & guardrails**. Inspect resolved concepts/synonyms and relationships, exact retrieved passages with sources/versions/ranking, then actual tool parameters, snapshot IDs and guardrail outcomes. Generation is explicitly simulated; no live LLM is called. Clarifications, unsupported questions, private-identity refusals and unavailable data show the same stages with honest no-match, stopped, limited or not-reached outcomes. No hidden model reasoning is presented.

Each reply plays its recorded **Ontology → RAG → LLM** stages in order (800 ms each), then reveals the answer text over at most 2.2 seconds. These timings are demo presentation, not model latency. Metrics, tables and exactly **one clickable follow-up question** appear after the text finishes. **Skip animation** reveals the complete reply; reduced-motion preferences bypass playback automatically. Presentation timestamps survive navigation and minimize/expand, so history does not replay. Reset/source invalidation remove pending presentation with the conversation.

Example questions:

- “Explain the Silver golden record.”
- “How does identity matching work?”
- “Explain beneficiary enrollment.”
- “How many members have active coverage?”
- “What are submitted, allowed and paid amounts?”
- “What is the denial rate?”
- “What was paid for members with diabetes?”
- “Show the therapy-switch demo proxy.”
- “Why did the KPIs change?” after a lineage preview.

The agent boundary explicitly projects published allowlisted rows and safe snapshot metadata. Unpublished rows, original patient records, domain privacy evidence and token mappings are excluded. Individual-identity questions are blocked by a local demonstration rule; this is not production authorization.

## Lineage and state

What-if scenarios remove any connected source (including membership), reverse the reference stewardship decision, correct Sarah’s diagnosis, correct RX-002, or apply the finalized-only Claims reporting policy. They run copied data through the same mastering/product builders. Applicable decisions use patient and demographic evidence rather than position-dependent IDs. New unresolved reviews or missing product dependencies make affected projected metrics unavailable, not zero. The baseline analytical date and privacy options are reused.

The finalized-only policy produces **6 claim headers, 8 lines and $840 submitted**, with **$520 known paid**; Member 360’s full-population summaries stay unchanged. The medication correction changes the demonstration switch proxy to 20.0%. All KPIs remain visible with changed/affected/unchanged labels, and expandable category comparisons show actual distributions.

Context holds source scans, processing evidence, run/model/rule/ontology versions, products, conversation, impact preview, inspector and guide state across navigation. Refresh clears everything. Source changes invalidate downstream publications and conversations. Reset closes overlays, clears drafts and prevents pending asynchronous results from restoring old state. There is no persistent history, database, real authentication or clinical data.

## Code organization and checks

- `src/model/registry.ts`: schemas, semantic relationships, rules, product contracts, knowledge entries and production mapping.
- `src/services/`: connector/core processing, simulated seven-attribute matching, shared reference validation, field-update survivorship, domain modeling/products, local knowledge/healthcare graph indexing, retrieval/analytics and what-if adapters.
- `src/domain.ts` and `src/types.ts`: contracts for raw/canonical data, evidence, products and query traces.
- `src/context/`: shared workflow actions, publication state and cancellation.
- `src/components/`: reusable stage intro, technical inspector, model explorer, evidence views, guided coach and floating chat.
- `tests/`: connector, Silver, privacy, product, retrieval and impact checks; the helper transpiles modular TypeScript into a temporary directory using the existing compiler.

`npm test` covers real transformation evidence, bounded graph traversal, citation/path reconciliation, published-only graph indexing, cohort graph queries, privacy-safe graph exports, source-attributed seven-feature matching, comparable/tied/missing/invalid field times, verified Member demographics, namespace safety, conflicting keys, dates/amounts, reference joins, stewardship, product grain and money reconciliation, pending values, privacy projection evidence, publication mutation checks, actual retrieval/citations, scoped follow-ups, what-if isolation and connection-order independence. `npm run build` performs TypeScript checking and creates the production bundle.
