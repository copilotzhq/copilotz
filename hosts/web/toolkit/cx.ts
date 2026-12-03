/** Class names, those given: `cx("pairz-chip", soft && "pairz-chip-soft", className)`. */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(" ");
