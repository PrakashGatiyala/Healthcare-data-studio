# Production reference architecture

This document describes how the demonstrated responsibilities would be deployed in production. These services are **not implemented or connected** by the React demo. The application executes a local synthetic-data workflow and exposes evidence of those local operations.

## Separation of responsibilities

```mermaid
flowchart LR
  S[Clinical and payer source systems] --> I[Batch / CDC ingestion]
  I --> B[Immutable raw storage]
  B --> T[Canonical transformations and quality]
  T --> M[Identity / MDM service]
  M <--> H[Stewardship and audit]
  M --> V[Validated Silver entities]
  V --> P[Versioned domain product builders]
  P --> G[Governed Member 360 and Claims 360]
  G --> A[Authorized analytics tools]
  K[Model, ontology, rules and product documentation] --> R[Permission-filtered retrieval]
  R --> E[Evidence bundle]
  A --> E
  E --> L[Model gateway and grounded composition]
  L --> C[React client]
  O[Orchestration, catalog, security and observability] -.-> I
  O -.-> M
  O -.-> G
  O -.-> R
  O -.-> L
```

Bronze preserves original source evidence; Silver establishes validated entities and an MDM golden person; Gold prepares domain-specific consumption products. “Golden record” is an MDM term and is not synonymous with the Gold medallion layer. This placement is a chosen architecture, not a universal mandate.

## Canonical models and identity

| Entity                      | Key/grain                              | Relationships and ownership                                                                |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------ |
| Person                      | Persistent enterprise identity         | Golden attributes, source identities and reference crosswalks                              |
| Source Identity             | Source namespace + native patient ID   | Links source evidence to Person; equal ID text alone is insufficient                       |
| Member                      | Payer + member ID                      | Payer-specific role of a person; member, subscriber and policyholder must not be conflated |
| Coverage                    | Coverage ID + effective interval       | Separate periods associated with payer/member; supports renewals                           |
| Claim                       | Source + native claim ID/version       | Submitted transaction; links member, provider and service dates                            |
| Claim Line                  | Claim + line number/version            | Services and charges reconciled to header grain                                            |
| Adjudication                | Claim + outcome/version/effective time | Supplied processing/payment facts, not inferred from a coverage check                      |
| Medication Event            | Source + native event ID               | Distinct event retained through identity mastering                                         |
| Provenance / Rule Execution | Run + source locator / rule version    | Explains transformations, selection and publication                                        |

Production adapters would map FHIR, HL7, claims exchanges or proprietary schemas into these contracts. The demo is only conceptually inspired by healthcare models; it does not implement those protocols or certify conformance.

Use persistent opaque identity keys and source crosswalks in a production MDM service. Matching usually includes candidate blocking, identifier normalization, multiple evidence features and a calibrated/evaluated model. Set auto-link/review/separate thresholds using labeled evaluation and the cost of false merges, not demonstration scores. Conflicting demographics require explicit handling. Manual decisions require actor, reason, timestamps, history and reversible merge/unmerge semantics.

Survivorship is attribute-specific and considers source trust, validity and, only when available, meaningful effective timestamps. It does not discard distinct claims or dispense events. Production needs temporal history, changing source authority and reproducible rebuilds. The demo executes a conservative field-update policy: compare reliable attribute times only when every competing valid candidate has one; otherwise, or on ties, prefer EHR → Claims → Member → Pharmacy. It never substitutes ingestion or event dates. It exposes current decisions and before/after evidence in memory; it has no persistent stewardship audit.

## Ingestion, transformation and publication

- **Ingestion:** authenticated managed connectors, source contracts, durable offsets/checkpoints, schema evolution, idempotent keys and raw object retention. Quarantine parser failures without losing their diagnostics. Retries must not duplicate accepted records.
- **Transformation:** orchestrated jobs materialize canonical tables, retain at least one validated representation of accepted records, classify invalid data, and reconcile inputs/duplicates/quarantine. Reference joins use scoped keys, not display names.
- **Rule management:** version contracts and executable definitions together. Test rule changes against representative data, review their impact and promote them through controlled environments. Record the applied version per run.
- **Products:** publish versioned snapshots transactionally. A failed refresh should not overwrite a known valid published version. Production retention, rollback and consumer compatibility require durable storage/catalog support; the demo only retains the current in-memory version.
- **Observability:** track freshness, row reconciliation, missing references, quarantine rate, duplicate rate, match/review populations, model drift, failed jobs and product contract violations. Set operational objectives with the client; no production SLO is implied by the demo.

## Gold products and analytical semantics

Member 360 has one payer-member per analytical snapshot. Coverage and clinical enrichment have their own populations and availability. An unlinked clinical person cannot become a payer member solely because of a fuzzy match. A member may have several coverage periods or payer roles; avoid multiplying member measures through those relationships.

Claims 360 separates headers from lines and retains explicit supplied adjudication outcomes. Submitted, allowed and paid amounts have different meanings. Header totals must not be repeated through line joins. Pending is unknown, distinct from a finalized zero. Choose denominators explicitly: the demo denial rate uses finalized outcomes only. Coverage-period exceptions are not a replacement for benefit adjudication.

Publish measures through an owned semantic contract that declares grain, dimensions, filters, analytical cutoff, currency, exclusions and missing-data handling. The demo uses synthetic USD and a fixed 2026-12-01 analytical date. Its finalized-only scenario affects the Claims reporting product; Member 360’s full-population summaries retain their original scope.

## Privacy, access and agent services

Production needs authenticated users/services, least privilege, role/attribute policies, authorized joins, consent/purpose controls where applicable, encryption and persistent audit. Metadata and knowledge retrieval must use the same access principles as structured queries. Regulatory requirements and de-identification methods must be assessed for the actual deployment and intended use; the demo makes no certification claim.

The demo's sequential tokens are illustrative join labels. A real token service would require a defined cryptographic/pseudonymization design, managed secrets, controlled mappings, rotation/re-identification procedures and retention policies. Generalizing dates and excluding direct identifiers is not sufficient proof of anonymity, especially with small cohorts and retained free text.

The production agent boundary should:

1. Resolve the question against governed semantic concepts and available products.
2. Retrieve only authorized knowledge entries with source/version metadata.
3. Execute permitted, typed analytics tools against approved product snapshots.
4. Assemble a minimal evidence bundle; do not put an identity vault or raw clinical records into the context by default.
5. Use a model gateway to compose a grounded response with citations and traceability.
6. Reject unsupported questions, ambiguous measure meanings or unavailable data rather than fabricate an answer.
7. Evaluate retrieval coverage, citation faithfulness, tool correctness, unsafe tool requests and information leakage. Observe latency and failures without logging unnecessary sensitive content.

The demo now executes bounded local GraphRAG over concepts, rules and documents, plus indexed graph queries over published synthetic healthcare records. Each answer stores selected paths, citations and safe aggregate evidence. This is not vector retrieval, the full Microsoft GraphRAG extraction pipeline or a live LLM. The service interfaces separate retrieval, calculations and composition so production services can replace them independently. An ontology graph need not contain patient instances; conceptual relationships and product/rule definitions already help retrieval and tool routing.

## Browser demo boundaries

Implemented locally: fixture parsing and checks, normalization, clinical deduplication/quarantine, verified-key links, simulated candidate scores, stewardship recomputation, normalized reference tables, product joins and validations, privacy projections, actual knowledge retrieval, typed aggregate calculations, scoped impact previews and response evidence.

Explained only: real APIs/CDC, persistent lakehouse/warehouse, authentication, durable MDM identity management/audit, trained matching models, external terminology, production tokenization, orchestration, permission-aware distributed search/vector infrastructure, actual model generation, compliance assessment and operational monitoring.

## Reference concepts

- [Databricks medallion architecture](https://www.databricks.com/blog/what-is-medallion-architecture)
- [HL7 FHIR R4 Coverage](https://hl7.org/fhir/R4/coverage.html)
- [HL7 FHIR R4 Claim](https://hl7.org/fhir/R4/claim.html)
- [HL7 FHIR R4 ExplanationOfBenefit](https://hl7.org/fhir/R4/explanationofbenefit.html)
- [W3C JSON-LD 1.1](https://www.w3.org/TR/json-ld11/)
- [Microsoft retrieval-augmented generation overview](https://learn.microsoft.com/en-us/azure/search/retrieval-augmented-generation-overview)
