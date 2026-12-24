# Adding a skin

1. Add the skin's components and assets under its directory in `web/src/theme/skins/<id>/`.
2. Keep visual rules under `:root[data-skin="<id>"]`; include `[data-theme="dark"]` variants where needed so the existing light/dark toggle works.
3. Implement `Mascot` with the shared `pose`, `size`, and `className` props, plus a `CardMascot`. Add `Background` only when the skin needs one; it mounts once as the first child of `.phone-canvas`.
4. Add a registry entry in `index.ts`, including a small `preview`. Put optional CSS, self-hosted font, and one-time texture setup in `load`. Add font packages through the existing package manager when needed; do not introduce remote font origins.
5. Add resolver and component tests for the new entry, check that `paper-butter` still renders the existing mascot markup, then run `pnpm typecheck`, `pnpm vitest run`, and `pnpm build` from `web/`.

The default `paper-butter` skin is the original UI. Keep its mascot components and their rendered markup unchanged.
