/**
 * Adding a named thread to a space (a channel, in its words), as a command
 * palette step: its name, then "Add “…”" (`chat.open` with `channel`), and
 * it opens. A name one of the space's already has offers that one instead:
 * two channels called the same are one too many. Every way to add one comes
 * here: a space's list, its header, the sidebar, the palette.
 */
import { go, type PaletteStep } from "../../../../../hosts/web/mod.ts";
import { LONGEST_TITLE } from "../../shared/types.ts";
import { plain, shortened } from "./plain.ts";
import { say } from "./words.ts";

type Call = <R = unknown>(action: string, input?: unknown) => Promise<R>;

/** Where a thread opens, in its space. */
export const threadPath = (thread: string, space?: string): string =>
  `/thread/${encodeURIComponent(thread)}${space ? `?in=${encodeURIComponent(space)}` : ""}`;

/** The same name, as people mean it: any case, any accents, any spacing, a leading `#`. */
export const sameName = (a: string, b: string): boolean => {
  const key = (s: string) =>
    plain(s).replace(/^#\s*/, "").normalize("NFKD").replace(/\p{M}/gu, "")
      .toLowerCase().replace(/\s+/g, " ").trim();
  return key(a) === key(b);
};

export function addStep(
  { space, name, personal, existing, call }: {
    space: string;
    /** The space's name, as it shows. */
    name: string;
    personal: boolean;
    /** The ones it has: a name already taken opens that one. */
    existing: { _id: string; title?: string }[];
    call: Call;
  },
): PaletteStep {
  return {
    title: say("addNamedTitle", { space: name }),
    placeholder: say("addNamedPlaceholder"),
    note: personal ? say("addNamedNotePersonal") : say("addNamedNote", { space: name }),
    filter: false,
    items: (search) => {
      const title = search.replace(/^#\s*/, "").replace(/\s+/g, " ").trim();
      if (!title) return [];
      const taken = existing.find((t) => t.title && sameName(t.title, title));
      if (taken) {
        return [{
          title: "",
          items: [{
            key: `chat:open-named:${taken._id}`,
            label: say("openNamed", { title: shortened(taken.title!, 60) }),
            icon: "chat",
            href: threadPath(taken._id, space),
          }],
        }];
      }
      const long = title.length > LONGEST_TITLE;
      return [{
        title: "",
        items: [{
          key: "chat:add-named",
          label: say("addNamedTo", { title: shortened(title, 60) }),
          icon: "plus",
          disabled: long,
          ...(long ? { description: say("titleAtMost", { count: LONGEST_TITLE }) } : {}),
          run: async () => {
            const made = await call<{ thread: string }>("chat.open", {
              in: space,
              title,
              channel: true,
            });
            go(threadPath(made.thread, space));
          },
        }],
      }];
    },
  };
}

/** Named threads as listed: the space's starter first, then by name, as people read them. */
export const byName = <T extends { title?: string; starter?: boolean }>(threads: T[]): T[] =>
  [...threads].sort((a, b) =>
    Number(!!b.starter) - Number(!!a.starter) ||
    (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base", numeric: true })
  );

/** The thread last opened in each space, on this device: where landing goes back to. */
const LAST = "copilotz.chat.last";

export function lastIn(space: string): string | undefined {
  try {
    const all = JSON.parse(localStorage.getItem(LAST) ?? "{}") as Record<string, string>;
    return typeof all[space] === "string" ? all[space] : undefined;
  } catch {
    return undefined;
  }
}

export function rememberLast(space: string, thread: string): void {
  try {
    const all = JSON.parse(localStorage.getItem(LAST) ?? "{}") as Record<string, string>;
    if (all[space] === thread) return;
    localStorage.setItem(LAST, JSON.stringify({ ...all, [space]: thread }));
  } catch {
    // Private browsing, or full: landing falls back to the latest channel.
  }
}
