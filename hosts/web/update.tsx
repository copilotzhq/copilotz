/**
 * "A new version is ready": a quiet card at the foot of the page once the
 * service worker has a new version of the app (see `install.ts`), to
 * reload into now or later. Nothing moves on its own: what the person is
 * doing stays as it is until they choose.
 */
import type { ReactNode } from "react";
import { later, update, useUpdate } from "./install.ts";
import { Button } from "./toolkit/button.tsx";
import { say } from "./host-words.ts";
import { Icon } from "./toolkit/icon.tsx";
import { IconButton } from "./toolkit/icon-button.tsx";

/** Its layout, the host's own CSS, as a front end's is. */
const STYLE = `
.pairz-update { position: fixed; z-index: 75; right: 16px; bottom: max(16px, env(safe-area-inset-bottom));
  display: flex; align-items: center; gap: 12px; max-width: min(420px, calc(100vw - 32px)); padding: 10px 8px 10px 14px;
  border: 1px solid var(--border); border-radius: var(--radius-xl); background: var(--popover);
  color: var(--popover-foreground); box-shadow: var(--shadow-lg); font-size: 14px;
  animation: pairz-update .3s cubic-bezier(.2, .8, .2, 1); }
.pairz-update > .pairz-icon { flex: none; color: var(--primary-text); }
.pairz-update p { flex: 1; margin: 0; line-height: 1.4; }
.pairz-update p span { display: block; color: var(--muted-foreground); font-size: 12.5px; }
@keyframes pairz-update { from { opacity: 0; transform: translateY(10px); } }
@media (max-width: 760px) {
  .pairz-update { left: 12px; right: 12px; max-width: none; }
}
`;

/** The app's name: the title the page came with. */
const app = globalThis.document?.title || "Pairz";

export function UpdateReady(): ReactNode {
  const ready = useUpdate();
  if (!ready) return null;
  return (
    <div className="pairz-update" role="status">
      <style href="pairz-update" precedence="pairz">{STYLE}</style>
      <Icon name="sparkles" size={18} />
      <p>
        {say("newVersion", { app })}
        <span>{say("newVersionHint")}</span>
      </p>
      <Button size="sm" variant="primary" onClick={update}>{say("reload")}</Button>
      <IconButton icon="close" label={say("later")} size="sm" onClick={later} />
    </div>
  );
}
