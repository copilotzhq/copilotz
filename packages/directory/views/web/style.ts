/**
 * The directory's front end, its layout: the switcher and what it opens, making an org,
 * going between orgs, staff's line along the top, the org's page and staff's console. Only
 * layout, on the theme's variables.
 */
export const STYLE = `
/* The switcher, at the top of the sidebar beside the app's mark */
.pairz-org { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 48px;
  padding: 6px 8px 6px 7px; border: 1px solid transparent; border-radius: var(--radius-lg); background: transparent;
  color: var(--sidebar-foreground); text-align: left; cursor: pointer; transition: background-color .12s, border-color .12s; }
.pairz-org:hover, .pairz-org[aria-expanded=true] { background: var(--sidebar-accent); }
.pairz-org[aria-expanded=true] { border-color: var(--sidebar-border); }
.pairz-org-text { flex: 1; min-width: 0; display: grid; gap: 1px; line-height: 1.25; }
.pairz-org-name { overflow: hidden; font-family: var(--font-display); font-size: 14.5px; font-weight: 650;
  letter-spacing: -.01em; text-overflow: ellipsis; white-space: nowrap; }
.pairz-org-sub { display: flex; align-items: center; gap: 4px; min-width: 0; overflow: hidden;
  color: var(--muted-foreground); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.pairz-org[data-staff] .pairz-org-sub { color: var(--warning-text); font-weight: 620; }
.pairz-org[data-staff] > .pairz-avatar { outline: 2px solid var(--warning); outline-offset: 1px; }
.pairz-org-rail[data-staff] > .pairz-avatar { outline: 2px solid var(--warning); outline-offset: 1px; }
.pairz-org-chevron { flex: none; color: var(--muted-foreground); }
.pairz-org-dot { flex: none; display: inline-grid; place-items: center; min-width: 19px; height: 19px; padding: 0 6px;
  border-radius: var(--radius-full); background: var(--primary); color: var(--primary-foreground); font-size: 11px;
  font-weight: 700; font-variant-numeric: tabular-nums; }

/* What the switcher opens */
.pairz-orgs-box { display: grid; gap: 2px; }
.pairz-orgs-who { margin: 4px 8px 6px; overflow: hidden; color: var(--muted-foreground); font-size: 12.5px;
  text-overflow: ellipsis; white-space: nowrap; }
.pairz-orgs-who b { color: var(--foreground); font-weight: 600; }
.pairz-orgs-staff { display: flex; align-items: flex-start; gap: 8px; margin: 0 2px 6px; padding: 9px 10px;
  border: 1px solid var(--warning-border); border-radius: var(--radius-md); background: var(--warning-soft);
  color: var(--warning-text); font-size: 12.5px; line-height: 1.45; }
.pairz-orgs-staff > .pairz-icon { margin-top: 1px; }
.pairz-orgs-staff b { font-weight: 650; }
.pairz-orgs-staff-back { display: block; margin-top: 4px; padding: 0; border: 0; background: none; color: inherit;
  font: inherit; font-weight: 650; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.pairz-orgs-list, .pairz-orgs-invites ul { list-style: none; display: grid; gap: 1px; margin: 0; padding: 0; }
.pairz-orgs-row, .pairz-orgs-action { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px;
  padding: 6px 8px; border: 0; border-radius: var(--radius-md); background: transparent; color: inherit;
  font-size: 14px; text-align: left; text-decoration: none; cursor: pointer; outline: none; }
.pairz-orgs-row:hover, .pairz-orgs-row:focus-visible, .pairz-orgs-action:hover,
.pairz-orgs-action:focus-visible { background: var(--accent); color: var(--accent-foreground); }
.pairz-orgs-row:focus-visible, .pairz-orgs-action:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.pairz-orgs-row[aria-current] { background: color-mix(in oklab, var(--primary-soft) 60%, transparent); }
.pairz-orgs-row[aria-disabled] { opacity: .62; cursor: not-allowed; }
.pairz-orgs-row-text { flex: 1; min-width: 0; display: grid; line-height: 1.3; }
.pairz-orgs-row-name { overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.pairz-orgs-row-sub { color: var(--muted-foreground); font-size: 12px; }
.pairz-orgs-row-error { color: var(--destructive-text); font-size: 12px; white-space: normal; }
.pairz-orgs-check { flex: none; color: var(--primary-text); }
.pairz-orgs-invites { margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--border); }
.pairz-orgs-invites h3 { display: flex; align-items: center; gap: 6px; margin: 0 8px 8px; color: var(--muted-foreground);
  font-size: 11.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.pairz-orgs-invites ul { gap: 6px; }
.pairz-orgs-invite { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px; margin: 0 2px; padding: 10px;
  border: 1px solid var(--primary-border); border-radius: var(--radius-lg);
  background: color-mix(in oklab, var(--primary-soft) 45%, var(--popover)); }
.pairz-orgs-invite-text { display: grid; gap: 1px; min-width: 0; }
.pairz-orgs-invite-name { margin: 0; font-weight: 650; line-height: 1.35; overflow-wrap: anywhere; }
.pairz-orgs-invite-meta { margin: 0; color: var(--muted-foreground); font-size: 12.5px; line-height: 1.45; }
.pairz-orgs-invite-meta .pairz-time { font-size: 12.5px; }
.pairz-orgs-invite-answers { display: flex; gap: 6px; margin-top: 8px; }
.pairz-orgs-actions { display: grid; gap: 1px; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--border); }
.pairz-orgs-action { min-height: 38px; color: var(--secondary-foreground); }
.pairz-orgs-icon { flex: none; display: grid; place-items: center; width: 28px; height: 28px; color: var(--muted-foreground); }
.pairz-orgs-icon-new { border: 1px dashed var(--input); border-radius: var(--radius-sm); }

/* Making one */
.pairz-new-org { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 16px; }
.pairz-new-org-preview { padding-top: 25px; }

/* Going into another org: over everything, until it's there; and a word once it is */
.pairz-switching { inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0;
  border: 0; background: transparent; color: var(--foreground); outline: none; }
.pairz-switching::backdrop { background: color-mix(in oklab, var(--background) 84%, transparent);
  -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); animation: pairz-switching .22s ease-out; }
.pairz-switching[open] { display: grid; place-items: center; animation: pairz-switching .22s ease-out; }
.pairz-switching-box { display: grid; justify-items: center; text-align: center;
  animation: pairz-switching-in .36s cubic-bezier(.2, .8, .2, 1); }
.pairz-switching-box .pairz-avatar { box-shadow: var(--shadow-md); }
.pairz-switching-personal { display: grid; place-items: center; width: 56px; height: 56px; border-radius: var(--radius-full);
  background: var(--primary-soft); color: var(--primary-text); }
.pairz-switching-label { margin: 18px 0 2px; color: var(--muted-foreground); font-size: 13px; }
.pairz-switching-name { margin: 0 0 18px; max-width: min(520px, calc(100vw - 48px)); font-family: var(--font-display);
  font-size: 26px; font-weight: 680; letter-spacing: -.02em; line-height: 1.2; overflow-wrap: anywhere; }
.pairz-switching .pairz-spinner { color: var(--muted-foreground); }
@keyframes pairz-switching { from { opacity: 0; } }
@keyframes pairz-switching-in { from { opacity: 0; transform: translateY(8px) scale(.97); } }
.pairz-arrived { position: fixed; z-index: 70; left: 50%; bottom: max(24px, env(safe-area-inset-bottom));
  display: flex; align-items: center; gap: 9px; width: max-content; max-width: min(560px, calc(100vw - 32px));
  padding: 10px 16px;
  border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--popover);
  color: var(--popover-foreground); box-shadow: var(--shadow-lg); font-size: 13.5px; line-height: 1.4;
  pointer-events: none; animation: pairz-arrived 2.6s ease-in-out forwards; }
.pairz-arrived b { font-weight: 650; }
.pairz-arrived > .pairz-icon { color: var(--success-text); }
.pairz-arrived[data-long] { border-radius: var(--radius-xl); animation-duration: 5.2s; }
.pairz-arrived[data-long] > .pairz-icon { color: var(--info-text); }
.pairz-arrived[data-staff] { border-color: var(--warning-border); }
.pairz-arrived[data-staff] > .pairz-icon { color: var(--warning-text); }
@keyframes pairz-arrived {
  0% { opacity: 0; transform: translate(-50%, 10px); }
  10%, 88% { opacity: 1; transform: translate(-50%, 0); }
  100% { opacity: 0; transform: translate(-50%, 4px); }
}

/* Staff in someone's org: a line along the top, always */
.pairz-staff-line { position: fixed; z-index: 80; inset: 0 0 auto; height: 3px; background: var(--warning);
  pointer-events: none; }

/* The org's page */
.pairz-org-held { margin-bottom: 12px; }
.pairz-org-tabs { position: sticky; top: 0; z-index: 4; display: flex; width: 100%; margin-top: -2px;
  background: var(--background); }
.pairz-org-tabs .pairz-tab { padding: 0 10px; }
.pairz-org-section { padding-top: 22px; }
.pairz-org-loading { display: grid; gap: 14px; margin-top: 8px; }
.pairz-org-missing { display: grid; place-items: center; padding: 32px; }
.pairz-org-page .pairz-page-badges .pairz-badge { gap: 4px; }

/* Staff's console: dense, calm */
.console-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.console-stat { display: grid; gap: 2px; padding: 12px 16px; border: 1px solid var(--border); border-radius: var(--radius-lg);
  background: var(--card); }
.console-stat-label { color: var(--muted-foreground); font-size: 12px; font-weight: 600; }
.console-stat-value { font-family: var(--font-display); font-size: 24px; font-weight: 650; letter-spacing: -.02em;
  line-height: 1.2; font-variant-numeric: tabular-nums; }
.console-stat[data-tone=warning] .console-stat-value { color: var(--warning-text); }
.console-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
  margin: 22px 0 12px; }
.console-search { flex: 1 1 280px; max-width: 420px; }
.console-notice { margin-bottom: 12px; }
.console-loading { display: grid; gap: 6px; }
.console-table { container: console / inline-size; display: grid; border: 1px solid var(--border);
  border-radius: var(--radius-lg); background: var(--card); overflow: hidden; }
.console-row { display: grid; grid-template-columns: minmax(220px, 2.4fr) 64px 64px minmax(92px, .9fr) minmax(110px, 1fr) 92px 176px;
  align-items: center; gap: 12px; min-height: 56px; padding: 8px 10px 8px 14px; font-size: 13.5px; }
.console-row + .console-row { border-top: 1px solid var(--border); }
.console-row:not(.console-head):hover { background: color-mix(in oklab, var(--muted) 45%, var(--card)); }
.console-row[data-suspended] { background: color-mix(in oklab, var(--warning-soft) 35%, var(--card)); }
.console-head { min-height: 38px; background: color-mix(in oklab, var(--muted) 55%, var(--card)); color: var(--muted-foreground);
  font-size: 11.5px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; }
.console-num { text-align: right; font-variant-numeric: tabular-nums; }
.console-org { display: flex; align-items: center; gap: 11px; min-width: 0; }
.console-org-text { display: grid; gap: 1px; min-width: 0; }
.console-org-name { display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; font-weight: 620;
  text-overflow: ellipsis; white-space: nowrap; }
.console-org-meta { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--muted-foreground);
  font-size: 12px; }
.console-org-meta code { min-width: 0; overflow: hidden; font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.console-org-meta .pairz-copy { margin: -4px 0; }
.console-error { color: var(--destructive-text); font-size: 12px; }
.console-active { color: var(--secondary-foreground); }
.console-active .pairz-time { font-size: 13px; }
.console-placement { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--muted-foreground); }
.console-placement code { min-width: 0; overflow: hidden; color: var(--secondary-foreground); font-size: 12.5px;
  text-overflow: ellipsis; white-space: nowrap; }
.console-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.console-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.console-foot { margin: 12px 2px 0; color: var(--muted-foreground); font-size: 12.5px; }
.console-dialog-text { margin: 0 0 12px; color: var(--secondary-foreground); font-size: 14px; line-height: 1.55; }
.console-move { display: grid; gap: 4px; }
.console-move-from { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; color: var(--muted-foreground);
  font-size: 13px; }
.console-move-from code { padding: 2px 8px; border-radius: var(--radius-sm); background: var(--muted);
  color: var(--foreground); font-size: 12.5px; }
.console-mono input { font-family: var(--font-mono); }
.console-delete { display: grid; gap: 14px; }
.console-export { display: inline-flex; align-items: center; gap: 6px; justify-self: start; color: var(--primary-text);
  font-size: 13.5px; font-weight: 560; text-underline-offset: 3px; }
.console-name { font-family: var(--font-mono); font-weight: 650; }
@container console (max-width: 900px) {
  .console-row.console-head { display: none; }
  .console-row > [data-label=Placement] { display: none; }
  .console-row:not([data-suspended]) > [data-label=Status] { display: none; }
  .console-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; padding: 12px 10px 12px 14px; }
  .console-row::after { content: ""; order: 1; flex-basis: 100%; height: 0; }
  .console-org { flex: 1 1 0; }
  .console-row > [data-label] { order: 2; color: var(--muted-foreground); font-size: 12.5px; text-align: left; }
  .console-row > [data-label=People] { margin-left: 41px; }
  .console-row > [data-label=People]::before, .console-row > [data-label=Spaces]::before,
  .console-row > [data-label="Last active"]::before { content: attr(data-label) " "; }
  .console-row > [data-label=People]::before, .console-row > [data-label=Spaces]::before,
  .console-row > [data-label="Last active"]::before { color: var(--muted-foreground); }
  .console-row > [data-label] .pairz-time, .console-row > [data-label] code { color: var(--foreground); font-size: 12.5px; }
  .console-row > .console-num { color: var(--foreground); }
}
@container console (max-width: 520px) {
  .console-actions .pairz-button { padding: 0 9px; }
}
@media (max-width: 760px) {
  .console-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .console-search { max-width: none; }
  .pairz-org-tabs { position: static; }
}
`;
