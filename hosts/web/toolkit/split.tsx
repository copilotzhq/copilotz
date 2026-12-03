/**
 * Two columns: what the screen is about, and beside it an `aside` that
 * stays in view (a register's cart, and its summary and payment at the
 * right). The main column takes the room; the aside is `md` wide (340px;
 * `sm` 280px, `lg` 420px, each a token), at the `end` or the `start`, and
 * `sticky` keeps it in view as the main column scrolls. Narrower than the
 * two need (720px), they stack: the aside under what it's beside, or over
 * it (`stacked="aside-first"`). It measures itself, not the window.
 *
 * ```tsx
 * <Split aside={<Card><Summary /></Card>} sticky>
 *   <DataTable … />
 * </Split>
 * ```
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { sheet } from "./sheet.tsx";

const SHEET = sheet(
  "split",
  `
.pairz-split-box { container-type: inline-size; min-width: 0; }
.pairz-split { display: grid; grid-template-columns: minmax(0, 1fr) var(--pairz-split-aside);
  grid-template-areas: "main aside"; align-items: start; gap: var(--split-gap, 24px); }
.pairz-split-start { grid-template-columns: var(--pairz-split-aside) minmax(0, 1fr);
  grid-template-areas: "aside main"; }
.pairz-split-sm { --pairz-split-aside: var(--split-aside-width-sm, 280px); }
.pairz-split-md { --pairz-split-aside: var(--split-aside-width, 340px); }
.pairz-split-lg { --pairz-split-aside: var(--split-aside-width-lg, 420px); }
.pairz-split-main { grid-area: main; min-width: 0; }
.pairz-split-aside { grid-area: aside; min-width: 0; }
.pairz-split-sticky > .pairz-split-aside { position: sticky; top: var(--split-sticky-top, 16px); }
@container (max-width: 720px) {
  .pairz-split, .pairz-split-start { grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "main" "aside"; }
  .pairz-split-aside-first { grid-template-areas: "aside" "main"; }
  .pairz-split-sticky > .pairz-split-aside { position: static; }
}
`,
);

export function Split(
  { aside, side = "end", width = "md", sticky, stacked = "aside-last", label, className, children }:
    {
      /** What's beside the main column. */
      aside: ReactNode;
      /** Which side it's on. */
      side?: "start" | "end";
      width?: "sm" | "md" | "lg";
      /** It stays in view as the main column scrolls. */
      sticky?: boolean;
      /** Where it goes when the two stack. */
      stacked?: "aside-first" | "aside-last";
      /** What the aside is, said to screen readers ("Summary"). */
      label?: string;
      className?: string;
      children?: ReactNode;
    },
): ReactNode {
  return (
    <div className="pairz-split-box">
      {SHEET}
      <div
        className={cx(
          "pairz-split",
          `pairz-split-${width}`,
          side === "start" && "pairz-split-start",
          sticky && "pairz-split-sticky",
          stacked === "aside-first" && "pairz-split-aside-first",
          className,
        )}
      >
        <div className="pairz-split-main">{children}</div>
        <aside className="pairz-split-aside" aria-label={label}>{aside}</aside>
      </div>
    </div>
  );
}
