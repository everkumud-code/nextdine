# Open-Source Reuse Register

Candidate projects are not automatically approved for code import. Pin exact revisions and review repository/file licences, notices, dependencies, security and compatibility first.

## Candidates

### Nodedr OrderRestro
https://github.com/Raktim94/nodedr-restaurant-pos
README reports AGPL-3.0; NestJS, Next.js, PostgreSQL and TypeScript. Candidate areas: restaurant POS, KOT/KDS, inventory, recipes, procurement, reports, printing and offline operations. **Preferred stack-aligned audit candidate; no code imported yet.**

### Satisfecho POS2
https://github.com/satisfecho/pos
README reports AGPL-3.0; FastAPI, Angular and PostgreSQL. Candidate areas: multi-tenant patterns, QR ordering, tables, reservations, WebSockets. Likely reference/selective port rather than wholesale merge due to stack differences.

### URY ERP
https://github.com/ury-erp/ury
README reports AGPL-3.0; built on ERPNext/Frappe. Candidate areas: restaurant ERP, menu/BOM, outlet operations, kitchen and P&L. Assess framework coupling before import.

### Posnic POS
https://github.com/Posnic/POS
Licence and current maintenance status not yet independently verified. Research only; do not import until licence is confirmed.

## Required reuse procedure
1. Pin exact commit SHA/tag.
2. Verify repo and file-level licences plus bundled dependencies/assets.
3. Preserve copyright, LICENSE, NOTICE and attribution.
4. Record modifications and source paths.
5. Review AGPL obligations and compatibility with the chosen distribution.
6. Run secret/dependency scanning and static analysis.
7. Review malware, telemetry, insecure defaults and supply-chain risks.
8. Add THIRD_PARTY_NOTICES entry.
9. Add tests for imported behaviour.
10. Document copied, adapted or reference-only status.

Never remove upstream attribution or disguise copied code. Prefer one coherent primary stack. Other projects may supply design references or isolated compatible modules.
