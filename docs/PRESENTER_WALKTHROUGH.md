# Presenter walkthrough

Audience: technical architects. Main path: approximately 10–15 minutes, with optional inspection for a longer technical session. All people and transactions are synthetic.

## Opening: the value of a shared model

Say: “The goal is not to move files through colored stages. It is to establish a reusable model, retain the evidence that makes it trustworthy, publish products with precise meanings, and give an agent only the data and knowledge it is allowed to use.”

Start with **Guided walkthrough**. Explain the four stage links and the persistent floating agent. The three inspection actions (Business rules → Model & ontology → Execution evidence) have the same purpose on every page, so the audience does not need to learn a new interface at each step.

## 1. Bronze: see the original shapes

Connect the four sources. Show that nine extracts are checked, seven parse successfully, one is corrupted and one unsupported. Expand a diagnostic only if asked. These failed extracts do not enter processing.

Switch to **Records received**. Compare claim headers with lines, members with coverage, and raw EHR formatting. The raw source values are preserved; this is not yet the canonical model. There are 56 raw rows, but “rows” are not yet interchangeable business facts.

Ingest valid input and continue to Silver.

Optional detail: inspect the source definitions and failure reasons; use the separate production reference for ingestion architecture. Explain that actual production ingestion would use managed connectors, durable checkpoints and immutable raw storage. The demo fetches bundled same-origin files instead.

## 2. Silver: model entities and relationships

Run processing. Show the five stage cards. Explain the clinical partition: 26 rows, one invalid claim, one identical duplicate, 24 retained clinical rows. Reference-table populations are separate.

Open **Model & ontology**. Walk the audience through Person → Member → Coverage and Claim → ClaimLine → Adjudication. A patient identity does not equal a payer membership; a submitted amount does not equal a payment. Logical tables explain joins; the ontology explains their business meanings and vocabulary. The same registry drives validation and agent retrieval.

Optional detail: select a concept, inspect its fields and relationships, then switch to semantic view and export JSON-LD. Do not describe this as an OWL inference engine or a deployed FHIR server.

## 3. Resolve the reference identity

Return to the Sarah/Sara review. The EHR, Claims and Pharmacy identities with verified enterprise crosswalks link deterministically. The different-ID Sara candidate receives a 74.9 simulated score: first name contributes 12, last name 12.9, DOB 30, address 10, postal code 5 and gender 5. Phone is unavailable and contributes zero. Every compared value names its real source and filename.

Say: “We mimic a model execution so you can inspect features and decisions. No model has been trained, and 74.9 is not a probability.”

Reject first if demonstrating the distinction: nine person masters still represent eight verified payer members. Sara’s event remains unlinked to membership. Undo, then approve for the default client path.

## 4. Present the golden record

Show the highlighted survivorship sequence: valid values, comparable field update times, then EHR → Claims → Member → Pharmacy preference when times tie or are unavailable. Open Sarah’s email evidence: Member wins because all competing update times are available and its update is newest. Select phone: times tie, so EHR wins. Select name: a source time is missing, so source preference wins. Explain that care dates and arrival times never substitute for field update times.

Show Sarah’s chosen attributes and winning sources. Approval retains both accepted clinical aliases, two distinct claims and three medication events. Selecting one email does not remove a transaction. The source records, conflicting values, duplicate contribution and rule are still inspectable.

Publish Silver. The golden record is an MDM outcome created here; the word “golden” does not mean it belongs in the Gold layer.

Optional detail: inspect before/after transformations, quarantine, conflicting keys, feature contributions, survivorship candidates, canonical tables and publication validation. In production these actions would be audited in a durable MDM/stewardship service.

## 5. Gold: two products, two grains

Build candidates. Show Member 360 and Claims 360. Member 360 has eight member rows. Claims 360 has eight claim headers and a separate ten-line table.

Show the default money results: $1,095 submitted, $610 known allowed, $520 known paid. Two outcomes remain pending; unknown is not zero. The denial rate is one denied claim among six finalized outcomes (16.7%), not one among all eight submissions. A coverage-date exception is a warning, not an adjudication decision made by this application.

For the main walkthrough, use **Publish Member 360 & Claims 360** to publish both together after reviewing their checks. For an optional dependency demonstration, publish Claims individually first and ask a member question; then use the combined action to complete publication of both. If either product has blocking checks, resolve them before using the combined action.

Optional detail: inspect product keys, contracts, allowlists, exact line/header reconciliation, privacy field transformations and Sarah’s actual domain-product example. Token mappings and source identities stay in internal evidence; an agent receives only published allowlisted rows and safe metadata.

## 6. Agent: knowledge retrieval and calculated facts

Ask “What are submitted, allowed and paid amounts?” Open the three visible stages under **How this answer was produced**: **Ontology retrieved**, **Context fetched from Graph RAG**, then **LLM synthesis & guardrails**. Point out concepts and their relationships, actual retrieved passages and versions, the aggregate tool, parameters, snapshot, and each passed or stopped check. Synthesis is explicitly simulated. Let the three stages play before the answer types in, or use **Skip animation**. Each completed response offers one clickable follow-up; reduced-motion preferences show the finished reply immediately. Try an ambiguous or private-identity question to show the same trace explaining why a response was limited or stopped.

Open **Expand graph** in the Graph RAG stage. Select a product, rule or context node to inspect its exact definition and relationships. Each selected passage has a recorded retrieval path. The graph is generated from the executed retrieval trace; it is not a fixed illustration.

Ask “What was paid for members with diabetes?” and point out the **4 diabetes members → Claims 360 → $370 known paid** evidence path. The graph query follows member condition edges and member-to-claim associations. Contrast it with payments on claims carrying a diabetes diagnosis; the paths are intentionally distinct. Individual member/claim IDs remain private. Before publication, the same preview shows knowledge paths with a publication requirement and no data facts.

Ask “How many members have active coverage?” and “What about diabetes?” Then ask “What was paid for members with diabetes?” This uses the member-condition path and a controlled member-token join, not an invented SQL query.

Contrast with “What is diabetes spend?” The agent asks whether the question means member conditions or claim diagnoses. Individual patient questions are blocked.

Say: “Retrieval and numerical calculations run locally. Answer generation is a labeled deterministic simulation. A production model gateway could replace that component without changing the model, product contracts or evidence boundary.”

## 7. Lineage: prove the dependency

Preview **Reverse Sarah’s merge**. Person masters change from eight to nine; member count stays eight; member-linked medication events fall from eight to seven. Changed values and exposed dependencies are different concepts.

Preview **Finalized claims only**. Upstream Silver is unchanged. Claims become six headers/eight lines with $840 submitted; known paid remains $520. Member 360’s complete summaries retain their original scope. Inspect rule CLM-003 and the affected measure definition.

If time permits, remove Membership & Eligibility in a preview. Product dependencies become unavailable rather than being replaced with zero. Ask “Why did the KPIs change?” and inspect the projection label. Published data is not modified.

## Closing and production questions

Use the separate [production reference](PRODUCTION_ARCHITECTURE.md) for implementation discussions. The app’s **Business guide** contains business rules, model & ontology and execution evidence; there is no Production design tab. Discuss durable source storage, orchestrated transformations, evaluated identity models, stewardship, governed product snapshots, authorized retrieval and the model gateway.

State the boundaries: synthetic fixtures, ephemeral browser state, no backend, real authorization, persistent token vault, actual claim adjudication, trained matching model or compliance certification. Use the production reference document for implementation discussions after the demo.
