/**
 * A panel that slides in from a side (`left`, the default; `right`;
 * `bottom`, a sheet): the browser's own modal `<dialog>`, as `Dialog` is.
 * Escape, the backdrop or `onClose` end it. A `title` over what's in it, or
 * just a `label` for screen readers; `className` is its box's, which
 * fills it. On a phone it keeps clear of what covers the screen's edges (the
 * status bar, a notch, the home indicator: the safe-area insets) on the sides
 * it runs along; a sheet's foot keeps clear of the home indicator on its own.
 *
 * ```tsx
 * <Drawer open={open} onClose={() => setOpen(false)} label="Sidebar">{sidebar}</Drawer>
 * ```
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { IconButton } from "./icon-button.tsx";
import { useModal } from "./modal.ts";
import { sheet } from "./sheet.tsx";
import { say } from "./words.ts";

const SHEET = sheet(
  "drawer",
  `
.pairz-drawer { position: fixed; inset: 0 auto 0 0; width: min(86vw, var(--drawer-width, 320px)); max-width: none; height: 100dvh;
  max-height: none; margin: 0; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom) env(safe-area-inset-left);
  border: 0; background: var(--popover); color: var(--popover-foreground);
  box-shadow: var(--shadow-lg); transform: translateX(-102%);
  transition: transform .28s cubic-bezier(.2, .8, .2, 1), overlay .28s allow-discrete, display .28s allow-discrete; }
.pairz-drawer-right { inset: 0 0 0 auto; transform: translateX(102%);
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) 0; }
.pairz-drawer-bottom { inset: auto 0 0 0; width: 100%; height: auto; max-height: 85dvh;
  padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left);
  border-radius: var(--radius-2xl) var(--radius-2xl) 0 0; transform: translateY(102%); }
.pairz-drawer[open] { display: flex; transform: none; }
@starting-style {
  .pairz-drawer[open] { transform: translateX(-102%); }
  .pairz-drawer-right[open] { transform: translateX(102%); }
  .pairz-drawer-bottom[open] { transform: translateY(102%); }
}
.pairz-drawer::backdrop { background: rgb(8 8 14 / 0);
  transition: background-color .28s, overlay .28s allow-discrete, display .28s allow-discrete; }
.pairz-drawer[open]::backdrop { background: rgb(8 8 14 / .42); }
@starting-style { .pairz-drawer[open]::backdrop { background: rgb(8 8 14 / 0); } }
.pairz-drawer-box { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; overflow: auto; }
.pairz-drawer-head { display: flex; align-items: center; gap: 8px; padding: 14px 12px 8px 20px; }
.pairz-drawer-title { flex: 1; min-width: 0; margin: 0; font-family: var(--font-display); font-size: 16px;
  font-weight: 650; }
`,
);

export function Drawer(
  { open, onClose, side = "left", title, label, className, children }: {
    open: boolean;
    onClose(): void;
    side?: "left" | "right" | "bottom";
    title?: ReactNode;
    label?: string;
    className?: string;
    children?: ReactNode;
  },
): ReactNode {
  const { ref, events } = useModal(open, onClose);
  return (
    <dialog
      ref={ref}
      className={cx("pairz-drawer", side !== "left" && `pairz-drawer-${side}`)}
      aria-label={typeof title === "string" ? title : label}
      closedby="any"
      {...events}
    >
      {SHEET}
      <div className={cx("pairz-drawer-box", className)}>
        {title
          ? (
            <header className="pairz-drawer-head">
              <h2 className="pairz-drawer-title">{title}</h2>
              <IconButton icon="close" label={say("close")} onClick={() => ref.current?.close()} />
            </header>
          )
          : null}
        {children}
      </div>
    </dialog>
  );
}
