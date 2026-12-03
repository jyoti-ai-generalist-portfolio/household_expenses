# Copilot Workspace Instructions (Node.js & React)

## 1. Mandatory Pre-Check: Consult `CODEBASE_KNOWLEDGE.md` First
Before creating any new Node.js service, middleware, utility helper, API route, database model, React custom hook, UI component, context, or shared type/constant:
1. Read `./codebase-analysis-docs/CODEBASE_KNOWLEDGE.md` first (especially the **Mid-Level Technical Notes**, **Deep Reference Section**, and **"Things You Must Know Before Changing Code"**).
2. Reuse existing modules, helpers, hooks, and components instead of writing duplicate logic.
3. Adhere strictly to existing architectural patterns, cross-feature interaction contracts, error-handling conventions, and file placement rules documented in `CODEBASE_KNOWLEDGE.md`.

## 2. Automatic Documentation Synchronization
Whenever you add, modify, rename, refactor, or delete code in this repository, you must automatically update `./codebase-analysis-docs/CODEBASE_KNOWLEDGE.md` (and any affected Mermaid/schema files in `./codebase-analysis-docs/assets/`) as part of the same task—without waiting for the user to ask.

### What Must Be Updated
Update the relevant sections of `codebase-analysis-docs/CODEBASE_KNOWLEDGE.md` whenever changes affect:
- **High-Level Overview**: New features, changes to business purpose, or altered feature-to-feature interactions.
- **Mid-Level Technical Notes**: Updated data flows, new API endpoints, changed middleware/auth/caching behavior, or new third-party integrations.
- **Things You Must Know Before Changing Code**: New edge cases, performance constraints, hardcoded business rules, or subtle dependencies introduced or resolved.
- **Deep Reference Section & Glossary**:
  - New or modified Node.js functions, services, middleware, controllers, and shared helpers (include exact signatures, parameter types, return types/shapes, side effects, and relative file paths).
  - New or modified React components, custom hooks (`use*`), Contexts, and state stores (include props, return tuples/objects, and dependencies).
  - Database schema changes, validation schemas, API contracts, and domain glossary terms.

### Formatting & Integrity Rules
1. **Preserve Structure & Anchors**: Maintain the existing section hierarchy, terminology, Mermaid diagram conventions (<250 tokens per diagram), and `[[F:path#line-range#hash]]` file anchors used in `CODEBASE_KNOWLEDGE.md`.
2. **Keep Line Ranges & Paths Accurate**: If a file is edited, renamed, or moved, update its relative path and line-range references so no stale links remain.
3. **Prune Deleted Code**: Remove entries, glossary items, and diagram nodes for any deleted functions, hooks, components, or routes.
4. **No Drift**: Never finish a code-modifying task if `codebase-analysis-docs/CODEBASE_KNOWLEDGE.md` contradicts the updated codebase.
