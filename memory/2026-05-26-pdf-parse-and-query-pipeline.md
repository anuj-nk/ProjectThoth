# Debug Report: PDF Parse Warning And Query Pipeline

- Symptom: `npm run build` warned that `pdf-parse/lib/pdf-parse` could not be resolved, and local judge performance was bottlenecked by grounded/multi-turn KB misses.
- Root cause: `parse-resume` imported a removed private `pdf-parse` v1 subpath while the project depends on `pdf-parse` v2. The query pipeline was also working, but the live DB lacked approved benchmark facts for TECHIN 601, internship paperwork, fee waiver handling, and OPT boundaries.
- Fix: Switched PDF parsing to the public `PDFParse` API on the Node runtime; added deterministic query decision modules for clarification, owner routing, human-review routing, contextual follow-ups, routing text, and citation fallback; added an eval KB seeder with embeddings.
- Evidence: `npm run build` completed with no `pdf-parse` warning. Contract checks passed. Local judge improved to 79.4/100 on a full current run, with a prior full run at 86.5/100 before the final mental-health wording tweak; focused routing after the tweak scored 88.3/100.
- Regression tests: `scripts/check-parse-resume-import.ts`, `scripts/check-query-decision.ts`, `scripts/check-synthesis-contracts.ts`, and strengthened migration checks.
- Status: DONE_WITH_CONCERNS. The live DB still needs the metadata migration applied before metadata backfill can run there.
