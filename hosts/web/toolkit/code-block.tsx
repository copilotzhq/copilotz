/**
 * Code or output, in mono, on a quiet surface: a `title` row over it (a
 * command, a file's path) with `actions` at its end, the text, and a
 * `footer` under it (how a command ended). The text is a string, or parts
 * with a tone each: `error` (what went wrong, as stderr), `muted`, `accent`,
 * and `added` or `removed` (a change, line by line, marked + and −).
 *
 * Long text shows its first `lines` (or, `from: "end"`, its last, as a log
 * reads), with a toggle for the rest. Given `height` instead, it scrolls
 * within that many lines, and with `follow` it keeps to the end as the text
 * grows while you're there. `numbers` numbers the lines; `wrap={false}`
 * keeps long lines whole (they scroll sideways); `copy` copies the text (or,
 * given text, that), from the title row, or from a corner without one.
 * Nothing to show, it says `empty`, if given.
 *
 * ```tsx
 * <CodeBlock title="$ npm test" code={[{ text: out }, { text: err, tone: "error" }]}
 *   lines={8} from="end" footer="exit 1 · 2.4 s" copy />
 * ```
 */
import {
  type CSSProperties,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "./button.tsx";
import { CopyButton } from "./copy-button.tsx";
import { cx } from "./cx.ts";
import { type CodePart, linesOf } from "./code-lines.ts";
import { sheet } from "./sheet.tsx";
import { say } from "./words.ts";

export type { CodePart, CodeTone } from "./code-lines.ts";

const SHEET = sheet(
  "code-block",
  `
.pairz-code { --pairz-code-pad: 12px; position: relative; min-width: 0; border: 1px solid var(--border); border-radius: var(--radius-lg);
  background: color-mix(in oklab, var(--muted) 62%, var(--card)); color: var(--foreground); overflow: hidden; }
.pairz-code-head { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 3px 4px 3px var(--pairz-code-pad);
  border-bottom: 1px solid var(--border); background: var(--card); font: 600 12.5px/1.45 var(--font-mono);
  font-variant-ligatures: none; }
.pairz-code-title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; overflow-wrap: anywhere; }
.pairz-code-actions { flex: none; display: flex; align-items: center; gap: 2px; font-family: var(--font-sans); }
.pairz-code-body { display: block; margin: 0; padding: 8px var(--pairz-code-pad); overflow: auto;
  font: 12.5px/1.6 var(--font-mono); font-variant-ligatures: none; tab-size: 4; white-space: pre-wrap;
  overflow-wrap: anywhere; scrollbar-width: thin; scrollbar-color: var(--input) transparent; }
.pairz-code-nowrap .pairz-code-body { white-space: pre; overflow-wrap: normal; }
.pairz-code-scroll .pairz-code-body { max-height: calc(var(--lines) * 1.6em + 16px); overscroll-behavior: contain; }
.pairz-code-line { display: block; min-height: 1.6em; }
.pairz-code-numbered .pairz-code-line { display: grid; grid-template-columns: var(--gutter) minmax(0, 1fr); column-gap: 14px; }
.pairz-code-number { color: var(--muted-foreground); opacity: .7; text-align: right; user-select: none; }
.pairz-code [data-tone=error] { color: var(--destructive-text); }
.pairz-code [data-tone=muted] { color: var(--muted-foreground); }
.pairz-code [data-tone=accent] { color: var(--primary-text); }
.pairz-code-line[data-tone=added], .pairz-code-line[data-tone=removed] { position: relative;
  margin: 0 calc(var(--pairz-code-pad) * -1); padding: 0 var(--pairz-code-pad) 0 calc(var(--pairz-code-pad) + 14px); }
.pairz-code-line[data-tone=added] { background: var(--success-soft); }
.pairz-code-line[data-tone=removed] { background: var(--destructive-soft); }
.pairz-code-line[data-tone=added]::before, .pairz-code-line[data-tone=removed]::before { position: absolute;
  left: var(--pairz-code-pad); user-select: none; font-weight: 700; }
.pairz-code-line[data-tone=added]::before { content: "+"; color: var(--success-text); }
.pairz-code-line[data-tone=removed]::before { content: "−"; color: var(--destructive-text); }
.pairz-code-empty { color: var(--muted-foreground); font-style: italic; }
.pairz-code-corner { position: absolute; top: 5px; right: 5px; }
.pairz-code-cornered .pairz-code-body { padding-right: 44px; }
.pairz-code-more { display: flex; padding: 0 var(--pairz-code-pad); font-family: var(--font-sans); }
.pairz-code-more:first-child, .pairz-code-head + .pairz-code-more { padding-top: 6px; }
.pairz-code-more:last-child { padding-bottom: 7px; }
.pairz-code-more .pairz-button { font-size: 12.5px; }
.pairz-code-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px var(--pairz-code-pad);
  border-top: 1px solid var(--border); color: var(--muted-foreground); font: 12px/1.4 var(--font-sans); }
`,
);

/** Fewer hidden lines than this aren't worth a toggle: they show. */
const SLACK = 2;

export function CodeBlock(
  {
    code,
    title,
    actions,
    footer,
    lines: shown,
    from = "start",
    height,
    follow,
    numbers,
    wrap = true,
    copy,
    empty,
    label,
    className,
  }: {
    code: string | CodePart[];
    title?: ReactNode;
    actions?: ReactNode;
    footer?: ReactNode;
    /** How many lines show until it's opened. */
    lines?: number;
    /** Which end shows while it's folded. */
    from?: "start" | "end";
    /** Scrolls within this many lines, instead of folding. */
    height?: number;
    /** Scrolling, it keeps to the end as the text grows, while you're there. */
    follow?: boolean;
    numbers?: boolean;
    wrap?: boolean;
    /** A copy button: for the text, or for this. */
    copy?: boolean | string;
    empty?: ReactNode;
    /** What it is, said to screen readers, when the title doesn't say. */
    label?: string;
    className?: string;
  },
): ReactNode {
  const [open, setOpen] = useState(false);
  const body = useRef<HTMLPreElement>(null);
  const near = useRef(true);
  const id = useId();
  const all = linesOf(code);
  const text = typeof code === "string" ? code : code.map((p) => p.text).join("");
  const copied = typeof copy === "string" ? copy : copy ? text : "";
  const head = !!(title || actions);
  const folds = shown !== undefined && height === undefined && all.length > shown + SLACK;
  const hidden = folds && !open ? all.length - shown : 0;
  const visible = hidden ? (from === "end" ? all.slice(-shown!) : all.slice(0, shown)) : all;
  const first = hidden && from === "end" ? hidden : 0;

  useLayoutEffect(() => {
    const el = body.current;
    if (el && follow && near.current) el.scrollTop = el.scrollHeight;
  }, [text, follow]);

  const toggle = folds
    ? (
      <div className="pairz-code-more">
        <Button
          variant="link"
          size="sm"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {open
            ? say("showLess")
            : from === "end"
            ? say("showEarlierLines", { count: hidden })
            : say("showMoreLines", { count: hidden })}
        </Button>
      </div>
    )
    : null;
  const style = {
    ...(height ? { "--lines": height } : {}),
    ...(numbers ? { "--gutter": `${String(all.length).length}ch` } : {}),
  } as CSSProperties;

  return (
    <div
      className={cx(
        "pairz-code",
        !wrap && "pairz-code-nowrap",
        height !== undefined && "pairz-code-scroll",
        numbers && "pairz-code-numbered",
        copied && !head && "pairz-code-cornered",
        className,
      )}
      style={style}
    >
      {SHEET}
      {head
        ? (
          <div className="pairz-code-head">
            <div className="pairz-code-title">{title}</div>
            <div className="pairz-code-actions">
              {actions}
              {copied ? <CopyButton text={copied} /> : null}
            </div>
          </div>
        )
        : copied
        ? (
          <span className="pairz-code-corner">
            <CopyButton text={copied} />
          </span>
        )
        : null}
      {from === "end" ? toggle : null}
      <pre
        id={id}
        ref={body}
        className="pairz-code-body"
        aria-label={label}
        tabIndex={height !== undefined ? 0 : undefined}
        onScroll={follow
          ? (event) => {
            const el = event.currentTarget;
            near.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }
          : undefined}
      >
        <code>
          {visible.length
            ? visible.map((line, i) => (
              <span key={first + i} className="pairz-code-line" data-tone={line.tone}>
                {numbers ? <span className="pairz-code-number">{first + i + 1}</span> : null}
                <span>
                  {line.parts.map((part, j) => (
                    <span key={j} data-tone={part.tone === line.tone ? undefined : part.tone}>
                      {part.text}
                    </span>
                  ))}
                </span>
              </span>
            ))
            : empty
            ? <span className="pairz-code-empty">{empty}</span>
            : null}
        </code>
      </pre>
      {from === "start" ? toggle : null}
      {footer ? <div className="pairz-code-foot">{footer}</div> : null}
    </div>
  );
}
