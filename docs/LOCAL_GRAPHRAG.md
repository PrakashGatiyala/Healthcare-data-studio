# Local healthcare GraphRAG

The application performs real browser-local graph indexing, bounded retrieval and healthcare graph queries on the bundled synthetic healthcare data. Response wording remains deterministic simulated LLM synthesis. This is a production-style demonstration of explicit contracts, provenance and privacy boundaries; it is not a production clinical system or the complete Microsoft GraphRAG extraction/community-report pipeline.

## Execution

1. Bronze → Silver → Gold still performs the existing validation, identity review, survivorship and privacy projection. Publication independently gates Member 360 and Claims 360; both can publish together.
2. A knowledge graph connects declared concepts, ontology relationships, business rules, measures, products and source passages. No patient records are needed for workflow explanations.
3. Questions resolve concepts/synonyms and the supported business measure. An adjacency index traverses the graph in either lookup direction, preserving the declared direction of every edge. Traversal is bounded at three hops and 100 visited nodes. Evidence documents are leaves after entering them.
4. Candidate passages must be reachable through the graph. They are ranked by question terms, seed-concept relevance, selected-measure relevance and path distance. Up to five passages enter the answer context. Every citation stores its actual node/edge path; unrelated questions have no invented graph.
5. Published, allowlisted synthetic records create an internal data graph. Its nodes represent members, claims, diagnoses, medication labels, dispensing events, practices, sources, outcomes and claim lines. Native source IDs and private token mappings are absent. Product tokens are internal join keys and never appear in the displayed graph.
6. Shared KPI queries use that index for counts, distinct values, dated medication combinations and claim amounts. The diabetes payment query follows Member → Diagnosis (E10–E14) → Member’s claims and sums only known supplied payments. Claim-diagnosis selection is a separate route. Golden-person totals remain declared published-snapshot metadata, distinct from membership counts.
7. Only safe aggregate query evidence is attached to the visible graph: selected population, result, product dependency and calculation explanation. The service records whether a query actually ran. Publication-required, ambiguous and restricted questions have no data facts. Isolated what-if responses read recorded aggregate projections and explicitly do not claim an instance graph for projected records.
8. The same immutable answer trace drives the compact preview, expanded graph, paths, source passages, guardrail checks and exported JSON. The user sees timed playback of recorded processing, not a claim of live model latency. Actual aggregate evidence appears after the answer finishes revealing.

## Walkthrough

Before asking a question, use **Preview sample healthcare graph** in the floating agent. This is a labeled knowledge example, not an executed patient query.

After publishing Gold, ask:

- “How many members have diabetes?” → 4 members from condition edges.
- “What was paid for members with diabetes?” → 5 selected claims, 2 pending/unknown payment outcomes, $370 known paid.
- “What are submitted, allowed and paid amounts?” → claim-header financial measures without multiplying them by service lines.
- “Explain source identity financial measures.” → inspect connected knowledge paths beyond the initially resolved concept.

Select **Expand graph**, click nodes, inspect edge labels and open retrieval paths. Reverse lookups are labeled; original relationship directions remain visible. Sources, ontology/rule versions and the product snapshot accompany the evidence. Pan/zoom and a keyboard-accessible list of paths support desktop and mobile inspection. Escape closes the explorer and restores focus to the chat.

## Boundaries and invalidation

The agent does not index unpublished candidate rows or read private Silver masters. Knowledge retrieval remains available before publication. For data questions, missing publication stops before building/reading the patient-data index. Direct-identity questions are refused; the graph query label is redacted and no instance evidence is attached.

Graph construction is deterministic and uses copied record values. No mutable global patient index survives a source change. Existing Context invalidation clears conversations and graph traces together on source changes, processing/review changes, privacy-option changes and reset. Navigation preserves the current trace; refresh clears browser memory.

The public preview/export contains concepts, rules, selected passages and aggregate evidence only. It contains no individual member, claim, patient or prescription tokens. Retained clinical labels are governed by the existing Gold allowlist; this is not a claim of regulatory de-identification.

A production service could persist versioned graph snapshots, enforce authenticated authorization, expand supported query plans, evaluate retrieval quality and replace simulated synthesis with a model gateway. Those services are not introduced by this browser-only change. The current graph does not perform unrestricted natural-language-to-Cypher/SQL generation or invent clinical relationships.

## Validation

Service tests cover reachable citation paths, edge endpoints, bounds, deterministic output, mutation isolation, published-only indexing, baseline KPI reconciliation, distinct cohort paths, private-key exclusion, missing publication, follow-ups and projected aggregate provenance. Browser checks cover the compact/expanded graph, node inspection, export, focus trapping/restoration, mobile layout, timed reveal, reset and the complete published-data workflow.
