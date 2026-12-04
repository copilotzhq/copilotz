/**
 * The shell's layout: a sidebar and a main column, and beside the page, its
 * side panel, when it offers one; on a phone, the sidebar in a drawer (the
 * toolkit's) and a menu button over the page, and the panel a sheet. On a
 * wide screen, the sidebar folds to a rail of icons: its column slides to
 * the rail's width (the page's base stills it for less motion), the rail laid
 * out at its own width as it does, and the whole sidebar at its own as it
 * unfolds, so neither squeezes on the way. Only
 * layout, on the theme's variables (see `hosts/web/theme/`). On a phone, a
 * View's own header keeps clear of the menu button by `--pairz-inset` (the
 * toolkit's `Page` does); a page that offers the panel, and the panel open,
 * keep their header's end clear of its button by `--pairz-inset-end`.
 * Where a front end fills the `orgs` slot, the top of the sidebar makes room
 * for its switcher beside the app's mark; and the user menu, with the dialog
 * where the person names themselves. Printed, the page is alone, all of it.
 *
 * The page spans a phone's whole screen (`viewport-fit=cover`), so the shell
 * keeps clear of what covers its edges: the status bar, where an installed
 * app draws under it, and a notch on either side (the safe-area insets; 0
 * elsewhere). A page's bottom keeps clear of the home indicator on its own,
 * as chat's composer does, so what scrolls there runs to the screen's edge.
 */
export const STYLE = `
.pairz-shell { --pairz-sidebar-width: 280px; --pairz-rail-width: 60px; display: grid;
  grid-template-columns: var(--pairz-sidebar-width) minmax(0, 1fr); height: 100dvh; overflow: clip;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  background: var(--background); transition: grid-template-columns .2s ease; }
.pairz-shell[data-sidebar=rail] { grid-template-columns: var(--pairz-rail-width) minmax(0, 1fr); }
.pairz-sidebar { display: flex; flex-direction: column; min-height: 0; background: var(--sidebar);
  color: var(--sidebar-foreground); border-right: 1px solid var(--sidebar-border); }
.pairz-shell > .pairz-sidebar { min-width: 0; overflow: hidden; }
.pairz-shell > .pairz-sidebar:not([data-rail]) > * { min-width: calc(var(--pairz-sidebar-width) - 1px); }
.pairz-sidebar-links { display: contents; }
.pairz-sidebar-head { display: flex; align-items: center; justify-content: space-between;
  gap: 8px; padding: 14px 12px 10px 18px; }
.pairz-brand { display: inline-flex; align-items: center; margin: -6px -8px; padding: 6px 8px;
  border-radius: var(--radius-md); text-decoration: none; transition: background-color .15s; }
.pairz-brand:hover { background: var(--sidebar-accent); }
.pairz-sidebar-fold { margin: -2px -4px -2px 0; }
.pairz-find { padding: 0 10px 6px; }
.pairz-find .pairz-nav-icon { color: var(--muted-foreground); }
.pairz-find .pairz-kbd { font-size: 10.5px; }
.pairz-sections { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 4px 10px 20px; display: flex; flex-direction: column; gap: 6px; scrollbar-width: thin;
  scrollbar-color: var(--input) transparent; }
.pairz-section:empty { display: none; }
.pairz-section + .pairz-section-titled { margin-top: 14px; }
.pairz-section > h2 { margin: 0 0 4px; padding: 0 10px; font-family: var(--font-display); font-size: 11.5px;
  font-weight: 650; letter-spacing: .08em; text-transform: uppercase; color: var(--muted-foreground); }
.pairz-me { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 16px;
  border-top: 1px solid var(--sidebar-border); }
.pairz-me-who { flex: 1; min-width: 0; display: grid; line-height: 1.25; }
.pairz-me-name { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pairz-me-note { font-size: 12px; color: var(--muted-foreground); overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
.pairz-stage { position: relative; display: flex; min-width: 0; min-height: 0; }
.pairz-main { position: relative; flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0;
  overflow: clip; outline: none; }
.pairz-main > * { flex: 1; min-height: 0; }
.pairz-main > .pairz-failed { flex: none; align-self: center; width: min(560px, calc(100% - 32px));
  margin: max(64px, 12vh) 0 0; }
.pairz-skip { position: fixed; z-index: 60; top: calc(10px + env(safe-area-inset-top));
  left: calc(10px + env(safe-area-inset-left)); transform: translateY(-160%); transition: transform .15s; }
.pairz-skip:focus-visible { transform: none; }
.pairz-shell-empty { display: grid; place-content: center; padding: 32px; }

/* The side panel: its button over the page's top right, and the panel beside it */
.pairz-panel-toggle { position: absolute; z-index: 20; top: 11px; right: 12px; color: var(--secondary-foreground); }
.pairz-panel { flex: none; display: flex; flex-direction: column; min-height: 0;
  width: clamp(320px, var(--pairz-panel-width, 420px), 58%); overflow: hidden; background: var(--background);
  animation: pairz-panel-in .2s ease-out; }
.pairz-panel > * { flex: 1; min-height: 0; }
@keyframes pairz-panel-in { from { opacity: 0; transform: translateX(14px); } }
.pairz-drawer-bottom:has(> .pairz-panel-sheet) { height: 88dvh; max-height: 88dvh; }
.pairz-panel-sheet { position: relative; display: flex; flex-direction: column; overflow: hidden; }
.pairz-panel-sheet-head { position: absolute; z-index: 2; inset: 0 0 auto; height: 0; }
.pairz-panel-grab { position: absolute; top: 7px; left: 50%; width: 38px; height: 4px; margin-left: -19px;
  border-radius: var(--radius-full); background: var(--input); }
.pairz-panel-close { position: absolute; top: 17px; right: 10px; }
.pairz-panel-sheet-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
  padding-top: 8px; --pairz-inset-end: 52px; }
.pairz-panel-sheet-body > * { flex: 1; min-height: 0; }

@media (max-width: 760px) {
  .pairz-shell, .pairz-shell[data-sidebar=rail] { grid-template-columns: minmax(0, 1fr);
    --pairz-inset: 56px; }
  .pairz-sidebar { border-right: 0; }
  .pairz-shell-menu { position: absolute; z-index: 20; top: 10px; left: 10px; color: var(--secondary-foreground); }
  .pairz-panel-toggle { top: 10px; right: 10px; }
}

/* The sidebar folded: a rail of icons, each named beside it; sections' own, then the person */
.pairz-rail { display: flex; flex-direction: column; align-items: center; flex: 1; min-height: 0;
  width: calc(var(--pairz-rail-width) - 1px); }
.pairz-rail-head { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 0 8px; }
.pairz-rail-head::after { content: ""; width: 24px; height: 1px; margin-top: 4px; background: var(--sidebar-border); }
.pairz-rail-mark { color: var(--sidebar-foreground); }
.pairz-rail-org { display: contents; }
.pairz-rail-sections { flex: 1; min-height: 0; align-self: stretch; display: flex; flex-direction: column;
  align-items: center; gap: 10px; padding: 4px 0 12px; overflow-y: auto; overscroll-behavior: contain;
  scrollbar-width: none; }
.pairz-rail-section { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.pairz-rail-section:empty { display: none; }
.pairz-me-rail { justify-content: center; align-self: stretch; padding: 8px 0 10px; }

/* Where the app serves many orgs: the orgs slot's switcher, beside the app's mark */
.pairz-sidebar-head[data-orgs] { gap: 4px; padding: 12px 10px 8px 10px; }
.pairz-brand-mark { flex: none; margin: 0; padding: 8px; color: var(--sidebar-foreground); }

/* The user menu */
.pairz-me-menu { padding: 8px; }
.pairz-me-button { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 6px 8px;
  border: 0; border-radius: var(--radius-md); background: transparent; color: inherit; text-align: left;
  cursor: pointer; transition: background-color .12s; }
.pairz-me-button:hover, .pairz-me-button[aria-expanded=true] { background: var(--sidebar-accent); }
.pairz-me-chevron { flex: none; color: var(--muted-foreground); }
/* Their name, in a dialog: how they'll show, over the field */
.pairz-me-form { display: grid; gap: 16px; }
.pairz-me-preview { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 10px 12px;
  border: 1px solid var(--sidebar-border); border-radius: var(--radius-lg); background: var(--sidebar);
  color: var(--sidebar-foreground); }

/* Printed: the page alone, all of it, without the shell's frame */
@media print {
  .pairz-shell { display: block; height: auto; padding: 0; overflow: visible; }
  .pairz-shell > .pairz-sidebar, .pairz-shell-menu, .pairz-panel-toggle, .pairz-panel {
    display: none; }
  .pairz-stage, .pairz-main { display: block; overflow: visible; }
}
`;
