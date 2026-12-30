# client — `@devdigest/web`

## Map

| Path | What |
|------|------|
| `src/app/**/page.tsx` | App Router pages — thin; feature logic lives in colocated `_components/<Name>/` |
| `src/components/` | cross-page components (app-shell, diff-viewer, page-shell, mermaid-diagram, …) |
| `src/lib/api.ts` | `apiFetch` + `ApiError` — the only HTTP client |
| `src/lib/hooks/` | TanStack Query hooks per domain (`core`, `agents`, `skills`, `reviews`, `repo-intel`, `trace`, `evals`, `ci`) |
| `src/lib/` | providers, repo context, theme, toast, shared types |
| `src/vendor/ui/` | `@devdigest/ui` design system |
| `src/vendor/shared/` | copy of `@devdigest/shared` contracts |
| `messages/<locale>/*.json`, `src/i18n/` | next-intl messages and config |

## Stack (client-only)

Next.js 15.5 (App Router) · React 19 · TanStack Query 5 · Tailwind 4 · next-intl 3 · recharts · mermaid · react-markdown · vitest + jsdom + React Testing Library.

## Conventions

- A component is a folder: `Name.tsx`, `index.ts`, and as needed `constants.ts`, `helpers.ts`, `styles.ts`, `Name.test.tsx`. Nested children go in its own `_components/`.
- `styles.ts` exports an object `s` of `CSSProperties` built on CSS variables (`var(--bg-elevated)`, …).
- Import UI from the `@devdigest/ui` barrel only.
- Imports across `app`/`components`/`lib`/`test` use the `@/` alias; relative `./` only inside one component folder.
- Fetch data through hooks in `src/lib/hooks/*`, which wrap `apiFetch`.
- User-facing strings go in `messages/<locale>/*.json`.

## Gotchas

- `apiFetch` sets `content-type: application/json` only when a body is sent — Fastify rejects an empty JSON body on body-less POST/PUT.

## Pointers

- Read when creating, moving or renaming a file in `client/` (where it goes, how it is named): skill [client-layout](../.claude/skills/client-layout/SKILL.md)
- Read when adding or changing a design-system component: [src/vendor/ui/README.md](src/vendor/ui/README.md)
- Read when writing or running tests: [../TESTING.md](../TESTING.md)
- Read when you need Server vs Client Component boundaries, the providers tree, data flow, query keys/invalidation, SSE live runs, i18n or the component-folder rationale: [docs/ui-architecture.md](docs/ui-architecture.md)
- Read when adding or changing a route, or you need a page's hooks, endpoints, URL state or loading/empty/error states: [specs/pages.md](specs/pages.md)
- Read when touching `apiFetch`/`ApiError`, request headers or how HTTP errors reach toasts and inline states: [specs/api-client.md](specs/api-client.md)
- Read before starting work here and update at the end of the task, via the `engineering-insights` skill: [INSIGHTS.md](INSIGHTS.md)
