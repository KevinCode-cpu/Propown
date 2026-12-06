<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Propown architecture

- Keep this app on TanStack Start file-based routing; use un-nested leaf routes for full-page dynamic content so list pages cannot swallow their detail pages.
- Keep business transitions in typed frontend services, not page components, so the future independent REST backend can replace mock implementations.
- Persist only explicitly labeled demo state in browser storage; do not introduce a hosted backend or imply browser checks enforce production security.
- Load Leaflet dynamically behind ClientOnly; the library requires browser globals and must never enter SSR module evaluation.
- Keep public property data separate from authorized contacts and boundaries; private fields must only be returned by participant-checked service methods.
- Define marketplace visual roles in styles.css and use shared design-system controls to preserve consistent presentation across pages.

- Keep demo participant profiles and preferences keyed by account ID; remount account-local forms on participant switches to prevent stale private fields.
- Use Radix dialogs for marketplace confirmations so focus trapping, Escape dismissal and scroll locking stay consistent.
- Use one bundled state/district directory and shared dependent location fields; allow manually entered new districts so directory changes never block participation, and keep structured state/district filters separate from free-text search.
