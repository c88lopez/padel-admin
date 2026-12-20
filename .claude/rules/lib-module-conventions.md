# Module naming conventions

_Applies to: `src/lib/**/*.ts`_

The `src/lib/` layer uses file suffixes to encode the trust/runtime boundary. They keep server-only code (and the `pg` driver) out of the client bundle and keep logic unit-testable.

- **`*.functions.ts`** — TanStack server functions (`createServerFn`). The public data API the UI calls. Validate input with `zod` (`.validator`) and enforce auth/permissions via `auth.server.ts` (`requireClubId`, `currentClubId`, `requirePermission`). Example: `customers.functions.ts`.
- **`*.server.ts`** — server-only modules (touch `db`/`pg` or Node-only deps) that are **not** themselves server functions: pure data-access helpers, metrics, AI tools. Shared by server functions and REST routes without leaking to the client. Example: `clubs.server.ts`.
- **Plain `*.ts`** — pure, dependency-free domain logic safe to import anywhere and easy to unit-test. Example: `reservation-overlap.ts`, `permissions.ts`.

When adding behavior: pure logic → plain module; server-only data access → `*.server.ts`; expose to the UI via a thin `*.functions.ts` wrapper that adds validation + auth.

## Where types go

- A type lives in the module that produces or owns it: a function's return record next to that function (`ConversationListItem` in `conversations.server.ts`), a union next to the const it's derived from (`Channel` in `conversations.ts`). Don't create `*.types.ts` files. Types are erased at build (`verbatimModuleSyntax`, `import type`), so moving them out saves nothing at runtime, and it separates a function from its contract.
- The UI gets a `*.server.ts` record type through its `*.functions.ts` wrapper (`export type { … } from "@/lib/<x>.server"`), so components never name a server module.
- A type that several modules share and none owns goes in a pure module named for the concept, not a generic types file.
- When a module grows too large, split it by concern (e.g. `conversation-inbound.server.ts`, `conversation-replies.server.ts`), and its types move with their functions.
