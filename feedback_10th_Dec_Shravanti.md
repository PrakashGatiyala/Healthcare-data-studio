# Feedback — 10 December 2026 — Shravanti

Improve the existing healthcare data application with explainable ingestion, simulated ML-assisted mastering, business rules, Silver and Gold ontologies, domain-specific Gold products, and an ontology-aware RAG agent.

Preserve the existing connector workflow, processing evidence, reference-patient examples, lineage impact previews and floating agent interface.

## 1. Bronze: ingestion and source-table previews

Organize Bronze into two sub-tabs:

- **Data ingestion:** connectors, connection status, pre-ingestion metrics and file-level inspection results.
- **Tables extracted:** column headers and representative raw rows from each connected source table.

Show previews for all three feeds: EHR, Claims and Pharmacy. Retain Sarah’s patient example, while allowing users to inspect broader source-table samples.

Identify each preview’s connector, feed and extract. Make corrupted-file, unsupported-format and retrieval-failure reasons accessible from the inspection results.

## 2. Silver: simulate ML-assisted matching across all three feeds

Demonstrate record matching across EHR, Claims and Pharmacy using a clearly labeled **simulated ML execution**.

Calculate recommendations from actual synthetic-record features, such as:

- Shared and differing patient identifiers.
- Name similarity.
- DOB agreement or conflict.
- Available contact information.
- Missing values and contradictory evidence.

Show feature values, their contributions to the simulated score, the recommendation and the explanation. Keep deterministic checks visible alongside the simulated ML approach.

Use Sarah Johnson / PAT-1001 and Sara Jonson / PAT-1099 throughout. Show how records from all three feeds contribute to a proposed identity cluster.

Retain stewardship approval, rejection and undo. Clearly distinguish suggested matches from approved merges. Simulated predictions must remain reproducible and must not be represented as output from a trained model.

### Survivorship: retain relevant records and explain field selection

Keep the contributing source records and their provenance accessible within the survivorship evidence. Show the competing values, selected value, winning source and business rule for each mastered attribute.

Retain all valid, distinct related claims, diagnoses, practice associations and medication events. Selecting a surviving demographic value must not discard unrelated transactions or flatten multiple events into one. Keep quarantined rows and eliminated duplicates visible in their respective evidence reports, without treating them as accepted output.

### Present the golden record in Silver

Explicitly display the resulting **MDM golden record** in Silver after identity resolution and survivorship. Show Sarah’s consolidated attributes, accepted identity aliases, related records, provenance and stewardship status. Keep the Sara candidate separate until a merge is approved; rejection must preserve a separate master.

Distinguish provisional results from the validated, published Silver golden record. Gold products consume the published Silver output rather than performing identity resolution again.

## 3. Define executable business rules

Create an explicit, inspectable business-rule catalog covering ingestion, Silver processing, Gold product construction and publication.

Each rule should have:

- A stable ID, description and applicable stage.
- Required inputs and execution condition.
- Expected action or outcome.
- Severity and publication impact.
- Recorded execution evidence.

Cover required fields, normalization, duplicate handling, demographic conflicts, identity-review thresholds, survivorship priorities, quarantine, privacy treatment and analytical measure definitions.

Use these definitions in processing and explanations so the displayed rules agree with actual application behavior.

## 4. Implement a Silver ontology

Provide a structured, machine-readable Silver ontology describing the standardized and mastered healthcare domain.

Include relevant concepts such as:

- Patient, source patient record and master patient.
- Claim, medication event and practice.
- Source system, provenance, identity candidate and stewardship decision.

Define attributes, relationships, identifiers, constraints and business meanings. Map source fields into canonical fields and ontology concepts.

Show how the ontology supports matching, consolidation and provenance. Include an inspectable UI view with Sarah’s records illustrating the relationships.

## 5. Implement both Gold products and a Gold ontology

Create two domain-oriented Gold data products:

- **Claims 360:** a claims-domain data product covering claims activity, financial measures, diagnoses, practice associations and related analytical questions.
- **Member 360:** a member-domain data product covering mastered member populations, demographic bands, cohorts, source coverage and medication-related summaries.

Define each product’s purpose, record grain, schema, measures, dimensions, validation rules and publication requirements. Clearly distinguish claim counts from distinct member counts.

Create a machine-readable Gold ontology describing product entities, analytical concepts, relationships and measure definitions. Map Gold concepts back to the Silver ontology, business rules and source provenance.

Preserve applicable privacy controls. Review the existing Gold allowlist explicitly when introducing new product fields.

## 6. Add knowledge-base retrieval and ontology-aware RAG

Extend the floating agent with retrieval over a curated knowledge base containing:

- Medallion architecture explanations.
- Silver and Gold ontology definitions and mappings.
- Business rules and their identifiers.
- Data-product documentation.
- KPI definitions, formulas and lineage.
- Appropriate processing and validation summaries.

Use ontology concepts and relationships to guide retrieval—for example, linking “member,” “patient master,” “claim” and their associated measures.

For each grounded answer:

- Retrieve relevant knowledge entries.
- Identify the ontology concepts used.
- Explain the answer using the retrieved evidence.
- Cite the supporting knowledge entries or rule IDs.
- State when the available knowledge cannot support an answer.

Combine retrieval with the existing calculation services: documentation explains a KPI; executed calculations supply its numeric value. Clearly distinguish published values from what-if projections.

Keep raw patient records and internal identity/token mappings outside the agent’s retrieval context. Maintain the floating chat with expandable mode; do not reintroduce an Agent Studio tab.

Retrieval must operate over actual knowledge entries. Clearly identify any simulated answer-generation component rather than presenting canned keyword responses as complete RAG.

## 7. Extend lineage and verify the complete experience

Connect lineage across:

**Source fields → Bronze extracts → Silver concepts and rules → mastered records → Gold products and ontology → KPIs → agent answers**

Show how changes to source data, matching decisions or business rules affect downstream products and KPIs.

Verify that:

- Both Gold products work with their declared grains and measures.
- Simulated matching uses evidence across all three feeds.
- Survivorship preserves relevant contributing records and distinct related events, with field-selection evidence.
- Silver explicitly presents the MDM golden record and its provisional/published status.
- Gold presents Member 360 and Claims 360 as distinct domain-based data products derived from Silver.
- Business-rule execution matches its documented definition.
- Ontology mappings are inspectable and used by retrieval.
- Agent answers cite relevant knowledge and use calculated metrics.
- Unsupported questions receive an explicit insufficient-evidence response.
- Existing navigation, publication gates, reset behavior and privacy boundaries remain functional.

Update the README to explain the architecture, simulation boundaries, ontologies, knowledge base and agent behavior.

**Technical decision to resolve before RAG integration:** whether answer generation will use a live LLM or a clearly labeled local demonstration. Actual knowledge retrieval and ontology integration are required in either case.

## 8. Architecture clarification and personal preparation

**Golden record placement:** for this application, create and publish the MDM golden record in **Silver**. This is an architectural choice consistent with Databricks’ description of Silver as the place for cross-source matching, merging and enterprise master entities. The term “golden record” does not require storage in the Gold layer. Medallion architecture does not mandate a universal MDM deployment location. [Databricks: medallion architecture](https://www.databricks.com/blog/what-is-medallion-architecture)

**Gold’s responsibility:** build consumption-ready, domain-specific data products—here, **Member 360** and **Claims 360**—from the validated Silver foundation. Gold serves business semantics, measures and analytical use cases; it is not simply another name for a mastered patient record. [Azure Databricks: medallion lakehouse architecture](https://learn.microsoft.com/en-us/azure/databricks/lakehouse/medallion)

**MDM nuance:** identity resolution determines which records represent the same entity; survivorship determines which contributing values populate that entity’s golden record. Attribute and relationship selection need explicit rules. [Stibo Systems: golden-record survivorship rules](https://doc.stibosystems.com/doc/version/10.0/web/content/matching__linking__and_merging/golden_records_survivorship_rules.html)

Before further implementation, read about medallion architecture and MDM nuances, then prepare a short explanation covering:

- Bronze raw-data preservation, Silver standardization/mastering and Gold domain-product responsibilities.
- Identity resolution versus survivorship versus golden-record creation.
- Retaining source cross-references, relevant related records and provenance.
- Stewardship decisions, duplicate handling and conflicting values.
- How the Silver and Gold ontologies connect Member 360, Claims 360, business rules and the RAG agent.

Use the explanation to confirm architectural alignment with Shravanti before changing the application’s layer responsibilities.
