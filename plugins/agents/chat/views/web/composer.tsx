/**
 * Where you type. Enter sends, Shift+Enter starts a new line, Escape stops
 * the agents working; on a touch screen, Enter starts a new line and the
 * Send button sends (`sends`). It grows with what you write, and takes files from the
 * clip, a paste or a drop, and a voice message from the microphone: recorded
 * here, listened back, then sent, with words or without. Audio is
 * transcribed as it's sent, which says so; if that fails, nothing went, and
 * it offers to retry or to send the audio alone. While agents work, it says
 * who, with Stop. After sending, you type on.
 *
 * Typing `@` lists the agents here (`agents`: each with its emoji, name and
 * what it does), narrowed as you type; ↑ ↓ move, Enter or Tab puts the one
 * chosen in (`@maya `), Escape closes it. A message refused for a reason
 * another front end can help with (`refusals`, by its code: `not_here`, it
 * named agents that don't answer here) shows that front end's View over the
 * box, with what was typed and a way to send it again: nothing went, and
 * what was typed stays. What other front ends want known before sending
 * (`notes`, the `composerNotes` resource: the org is out of credits) shows
 * over the box too, each its own View, taking no room until it has something
 * to say. What's typed that names agents here (`@maya`, written out) may
 * show a word of its own over the box (`mentionNote`: where they'd answer,
 * in a chat someone outside reads), with a way to take what's typed out.
 * Text handed to its conversation from elsewhere on the page (`handDraft`:
 * a question moved to a chat's staff notes; an app's own front end, through
 * chat's contract) is typed in, after what's there. Before anything goes,
 * what other front ends want done first is asked (`before`: the
 * `conversation` resource's `beforeSend`): held, nothing goes and what's
 * typed stays; failing, its words show as a send's would.
 */
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Autocomplete,
  Avatar,
  Button,
  Chip,
  Icon,
  IconButton,
  Kbd,
  LazyView,
  message,
  optionId,
  Spinner,
  Textarea,
  Tooltip,
} from "../../../../../hosts/web/mod.ts";
import type { ComposerControl, ComposerNote, RefusalView } from "../../shared/types.ts";
import {
  addressed,
  marked,
  matching,
  mention,
  type Mentionable,
  mentions,
  typingAt,
  unanswered,
  unmention,
} from "./agents.ts";
import { type Attached, chosen, FILES, read, size } from "./attach.ts";
import { handedTo, onHanded, takeDraft } from "./handed.ts";
import { record, type Recorder as Recording, type Take } from "./record.ts";
import { Recorder } from "./recorder.tsx";
import { VoiceFailed } from "./voice-failed.tsx";
import { names } from "./who.ts";
import { say } from "./words.ts";

/** A file to upload (`chat.attach`); a voice message's says how long it runs, and its peaks. */
export type Upload = {
  name: string;
  type: string;
  data: string;
  voice?: { duration: number; peaks?: number[] };
};

/** A file as `chat.send` takes it: one uploaded, by id. */
export type Sent = { id: string };

/** How it's sent: `transcribe: false` sends audio without a transcript. */
export type SendOptions = { transcribe?: boolean };

/** How many agents `@` lists at most. */
const LISTED = 8;

/** A send refused for a reason another front end's View helps with: that View, and what for. */
type Refused = { view: string; names: string[]; text: string; message: string };

/** What's typed that names agents here: the text, those agents, and a way to take the text out. */
export type Mentioned = { text: string; agents: Mentionable[]; clear(): void };

const silent = () => () => {};
const none = () => undefined;
const audio = (type: string) => type.startsWith("audio/");
/** Why transcribing failed, without what the notice already says. */
const reason = (error: unknown) => message(error).replace(/^Couldn't transcribe [^:]*:\s*/, "");

/** A mouse or a trackpad: a computer, whose keyboard sends with Enter. */
const FINE = "(pointer: fine)";
const pointer = {
  subscribe(changed: () => void) {
    const query = matchMedia(FINE);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  },
  fine: () => matchMedia(FINE).matches,
};

/**
 * Whether a key sends what's typed. On a computer (`fine`), Enter does, and
 * Shift+Enter starts a new line. On a touch screen, Enter starts a new line,
 * as its keyboard's return key says, and the Send button sends; so does
 * Enter with ⌘ or Ctrl, from a keyboard attached to it.
 */
export const sends = (
  key: { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean },
  fine: boolean,
): boolean => key.key === "Enter" && !key.shiftKey && (fine || key.metaKey || key.ctrlKey);

export function Composer(props: {
  /**
   * Uploads a file to send (`chat.attach`), on its own: each as it's chosen,
   * so sending is instant and a file that can't go says so alone.
   */
  attach(file: Upload): Promise<{ id: string }>;
  send(text: string, files: Sent[], options: SendOptions): Promise<void>;
  /** Agents writing right now. */
  working?: string[];
  stop?(): Promise<unknown>;
  placeholder?: string;
  /** What to start with, offered under it while it's empty. */
  suggestions?: string[];
  /** A line under it: where what you send goes. */
  note?: ReactNode;
  /** What's typed already when it opens (`@maya `, asked from an agent's page). */
  initial?: string;
  /**
   * Whether it's ready to type in once shown, where there's a keyboard (by
   * default it is). Asked as it's shown, for one beside another that is: a
   * chat's notes take it only when someone just opened them.
   */
  autoFocus?: boolean | (() => boolean);
  /** The agents here, for `@` to list: who answers new chats first. */
  agents?: Mentionable[];
  /**
   * Who a message goes to when it mentions none: the chat's agents (a new
   * chat's, who answers new chats). With `agents`, the box says who what's
   * typed goes to, and a tap there starts an `@name`.
   */
  usual?: string[];
  /** The agent waiting on an answer from you here: what you send without a mention answers it. */
  asking?: string;
  /** Where they work, as the list's heading says it ("Launch"). */
  where?: string;
  /** By the code a send is refused with, the View to show over the box (`refusals`). */
  refusals?: Record<string, RefusalView | null>;
  /** What to know before sending, each a View over the box (`composerNotes`), with `place`. */
  notes?: Record<string, ComposerNote | null>;
  /** Small controls beside the send button, each a View (`composerControls`), with `place`. */
  controls?: Record<string, ComposerControl | null>;
  /** Where it sends, for those Views: the chat (none from home) and its space. */
  place?: { thread?: string; in?: string };
  /**
   * Over the box while what's typed names agents here (once written out, the
   * list closed): what to know before it goes to them (in a chat someone
   * outside reads, that they'd answer there).
   */
  mentionNote?(typed: Mentioned): ReactNode;
  /**
   * Asked as it sends, before anything goes (uploading a voice message
   * included), with the words and the files going: whether it goes. False
   * holds it, and what's typed stays; thrown, its words show.
   */
  before?(sending: { text: string; files: { name: string; type: string }[] }): Promise<boolean>;
}): ReactNode {
  const [text, setText] = useState(props.initial ?? "");
  const [files, setFiles] = useState<Attached[]>([]);
  const [recorder, setRecorder] = useState<Recording>();
  const recording = useSyncExternalStore(
    recorder?.subscribe ?? silent,
    recorder?.get ?? none,
    recorder?.get ?? none,
  );
  const [sending, setSending] = useState<false | "sending" | "transcribing">(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string>();
  /** Why the audio couldn't be transcribed: nothing was sent. */
  const [failed, setFailed] = useState<string>();
  /** A refusal another front end's View helps with: nothing was sent. */
  const [refused, setRefused] = useState<Refused>();
  /** Where the caret is, for the `@name` being typed. */
  const [caret, setCaret] = useState(props.initial?.length ?? 0);
  /** The agent the list's keys are on, and the `@name` Escape closed it for (where it starts). */
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState<number>();
  const [over, setOver] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const mic = useRef<HTMLDivElement>(null);
  const previews = useRef(new Set<string>());
  /** Each recording's upload, once: sending it again (without a transcript) sends the same one. */
  const voices = useRef(new WeakMap<Blob, Promise<string>>());
  const id = useId();
  const working = props.working ?? [];
  const phase = recording?.phase;
  const live = phase === "starting" || phase === "recording" || phase === "stopping";
  const take = phase === "review" ? recording?.take : undefined;
  const notes = Object.values(props.notes ?? {})
    .filter((note): note is ComposerNote => !!note?.view)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const controls = Object.values(props.controls ?? {})
    .filter((control): control is ComposerControl => !!control?.view)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const fine = useSyncExternalStore(pointer.subscribe, pointer.fine, () => true);

  // Ready to type after what's there, where there's a keyboard (on a phone, it waits for a tap).
  useEffect(() => {
    const take = typeof props.autoFocus === "function"
      ? props.autoFocus()
      : props.autoFocus ?? true;
    if (fine && take) {
      area.current?.focus();
      area.current?.setSelectionRange(text.length, text.length);
    }
    const made = previews.current;
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  useEffect(() => {
    if (!working.length) setStopping(false);
  }, [working.length]);
  // Text handed over from elsewhere on the page goes after what's typed, ready to send.
  const thread = props.place?.thread;
  const handed = useSyncExternalStore(onHanded, () => handedTo(thread), () => handedTo(thread));
  useEffect(() => {
    const given = handed && thread ? takeDraft(thread) : undefined;
    if (!given) return;
    const next = text.trim() ? `${text.trimEnd()}\n\n${given}` : given;
    setText(next);
    setCaret(next.length);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(next.length, next.length);
    });
  }, [handed, thread]);
  // A recording replaced, sent or left behind lets the microphone go.
  useEffect(() => () => recorder?.cancel(), [recorder]);
  // Stopped, it waits to be sent: words may go with it.
  useEffect(() => {
    if (phase === "review") typeOn();
  }, [phase]);

  const add = (list: Iterable<File>) => {
    const picked = [...list].slice(0, Math.max(0, FILES - files.length - (take ? 1 : 0)));
    const fresh = picked.map(chosen);
    for (const f of fresh) if (f.preview) previews.current.add(f.preview);
    setFiles((now) => [...now, ...fresh]);
    const change = (id: string, to: Partial<Attached>) =>
      setFiles((now) => now.map((x) => x.id === id ? { ...x, ...to } : x));
    fresh.forEach((f, i) => {
      if (f.error) return;
      // Read, then uploaded at once: what's sent later is its id.
      read(picked[i]).then(
        async (data) => {
          change(f.id, { read: true });
          try {
            const { id } = await props.attach({ name: f.name, type: f.type, data });
            change(f.id, { uploaded: id });
          } catch (e) {
            change(f.id, { error: message(e) || say("couldntUpload") });
          }
        },
        () => change(f.id, { error: say("couldntRead") }),
      );
    });
  };
  /** A recording, uploaded once (see `voices`). */
  const upload = (voice: Take) => {
    let uploaded = voices.current.get(voice.blob);
    if (!uploaded) {
      uploaded = read(voice.blob).then((data) =>
        props.attach({
          name: voice.name,
          type: voice.type,
          data,
          voice: {
            duration: voice.duration,
            ...(voice.peaks.length ? { peaks: voice.peaks } : {}),
          },
        })
      ).then(({ id }) => id);
      voices.current.set(voice.blob, uploaded);
      // One that failed is tried again next time.
      uploaded.catch(() => voices.current.delete(voice.blob));
    }
    return uploaded;
  };
  const typeOn = () => requestAnimationFrame(() => fine && area.current?.focus());
  const remove = (gone: Attached) => {
    if (gone.preview) URL.revokeObjectURL(gone.preview);
    setFiles((now) => now.filter((x) => x.id !== gone.id));
    setFailed(undefined);
    area.current?.focus();
  };

  // Recording starts inside the click: the microphone is asked for then, and only then.
  const startRecording = () => {
    setFailed(undefined);
    setError(undefined);
    setRecorder(record());
  };
  const dropRecording = () => {
    setRecorder(undefined);
    setFailed(undefined);
    requestAnimationFrame(() =>
      fine ? area.current?.focus() : mic.current?.querySelector("button")?.focus()
    );
  };

  const uploading = files.some((f) => !f.uploaded && !f.error);
  const blocked = !!sending || uploading || files.some((f) => f.error);
  const ready = !blocked && !live && (!!text.trim() || files.length > 0 || !!take);

  // The `@name` being typed, and the agents it could be.
  const typing = props.agents?.length && !live && !sending ? typingAt(text, caret) : undefined;
  const found = typing ? matching(props.agents ?? [], typing.query).slice(0, LISTED) : [];
  const listing = !!typing && typing.start !== closed && found.length > 0;
  const list = `${id}-agents`;
  useEffect(() => setActive(0), [typing?.query, typing?.start]);
  // Out of the `@name` Escape closed the list for, it opens again for the next.
  useEffect(() => {
    if (!typing) setClosed(undefined);
  }, [!!typing]);
  // The agents here what's typed names, once written out: what `mentionNote` speaks of.
  const named = props.mentionNote && !listing && !live
    ? mentions(text).flatMap((id) => props.agents?.find((a) => a.id === id) ?? [])
    : [];
  // Who what's typed goes to, as sending reads it: shown beside the clip.
  const here = (props.agents ?? []).map((a) => a.id);
  const goes = props.agents?.length && props.usual
    ? addressed(text, {
      here,
      usual: props.usual,
      ...(props.asking ? { asking: props.asking } : {}),
    })
    : undefined;
  const going = (goes?.to ?? []).map((name) =>
    props.agents?.find((a) => a.id === name) ?? { id: name, name }
  );
  const pieces = props.agents?.length ? marked(text, here) : [];
  const mirror = useRef<HTMLDivElement>(null);
  const clear = () => {
    setText("");
    setCaret(0);
    setRefused(undefined);
  };
  const pick = (agent: string) => {
    if (!typing) return;
    const next = mention(text, typing, agent);
    setText(next.text);
    setCaret(next.caret);
    setRefused(undefined);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  // A tap on who it goes to starts an `@name` where the caret is: the list opens.
  const address = () => {
    const at = area.current?.selectionStart ?? text.length;
    const gap = at > 0 && !/\s$/.test(text.slice(0, at)) ? " " : "";
    const next = text.slice(0, at) + gap + "@" + text.slice(at);
    const caretAt = at + gap.length + 1;
    setText(next);
    setCaret(caretAt);
    setClosed(undefined);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(caretAt, caretAt);
    });
  };

  const submit = async (options: SendOptions = {}) => {
    let voice = take;
    // Send while recording: it stops, and goes as it is.
    if (phase === "recording" && recorder && !blocked) {
      voice = await recorder.stop();
      if (!voice) return;
    } else if (!ready) return;
    const transcribing = options.transcribe !== false &&
      (!!voice || files.some((f) => audio(f.type)));
    setSending("sending");
    setError(undefined);
    setFailed(undefined);
    setRefused(undefined);
    try {
      // What other front ends do first: held, nothing goes and what's typed stays.
      const going = [...(voice ? [voice] : []), ...files].map(({ name, type }) => ({ name, type }));
      if (props.before && !(await props.before({ text: text.trim(), files: going }))) return;
      if (transcribing) setSending("transcribing");
      const sent: Sent[] = files.map((f) => ({ id: f.uploaded! }));
      if (voice) sent.unshift({ id: await upload(voice) });
      await props.send(text.trim(), sent, options);
      for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview);
      setText("");
      setFiles([]);
      setRecorder(undefined);
    } catch (e) {
      const code = (e as { code?: string })?.code ?? "";
      const view = props.refusals?.[code]?.view;
      if (code === "transcription_failed") setFailed(reason(e));
      else if (view) {
        // The names it mentioned that don't answer here (as the refusal says, if it does).
        const named = (e as { agents?: string[] }).agents ??
          unanswered(text, (props.agents ?? []).map((a) => a.id));
        setRefused({ view, names: named, text: text.trim(), message: message(e) });
      } else setError(message(e));
    } finally {
      setSending(false);
      typeOn();
    }
  };
  // What a refusal's View may do: send what's typed again, as it is, or go away.
  const latest = useRef(submit);
  latest.current = submit;
  const again = useRef({
    resend: async () => {
      setRefused(undefined);
      await latest.current();
    },
    dismiss: () => {
      setRefused(undefined);
      typeOn();
    },
  }).current;

  const stop = async () => {
    if (stopping || !props.stop) return;
    setStopping(true);
    try {
      await props.stop();
    } catch (e) {
      setError(message(e));
      setStopping(false);
    }
  };

  // Escape stops them from anywhere that isn't a field (after a click in the conversation).
  const latestStop = useRef(stop);
  latestStop.current = stop;
  useEffect(() => {
    if (!working.length) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && event.target === document.body) {
        void latestStop.current();
      }
    };
    addEventListener("keydown", escape);
    return () => removeEventListener("keydown", escape);
  }, [working.length > 0]);
  // While recording, Escape cancels it, before it would stop the agents.
  const latestDrop = useRef(dropRecording);
  latestDrop.current = dropRecording;
  useEffect(() => {
    if (!live) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      latestDrop.current();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [live]);

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While `@` lists agents, its keys are the list's.
    if (listing && !event.nativeEvent.isComposing) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key as "ArrowDown" | "ArrowUp"];
      if (move) {
        event.preventDefault();
        return setActive((at) => (at + move + found.length) % found.length);
      }
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
        event.preventDefault();
        return pick(found[Math.min(active, found.length - 1)].id);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        return setClosed(typing!.start);
      }
    }
    // Backspace right after a mention takes it whole.
    if (event.key === "Backspace" && !event.nativeEvent.isComposing && here.length) {
      const el = event.currentTarget;
      const gone = el.selectionStart === el.selectionEnd
        ? unmention(text, el.selectionStart, here)
        : undefined;
      if (gone) {
        event.preventDefault();
        setText(gone.text);
        setCaret(gone.caret);
        requestAnimationFrame(() => el.setSelectionRange(gone.caret, gone.caret));
        return;
      }
    }
    if (sends(event, fine) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && working.length) {
      event.preventDefault();
      void stop();
    }
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.files;
    if (pasted.length && !event.clipboardData.getData("text/plain")) {
      event.preventDefault();
      add(pasted);
    }
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (event.dataTransfer.files.length) add(event.dataTransfer.files);
  };

  const status = sending === "transcribing"
    ? (
      <div className="chat-status" role="status">
        <Spinner size={13} className="chat-status-spin" />
        <span className="chat-status-text">
          {take || phase === "stopping" ? say("transcribingRecording") : say("transcribingAudio")}
        </span>
      </div>
    )
    : working.length
    ? (
      <div className="chat-status" role="status">
        <Spinner variant="dots" className="chat-status-dots" />
        <span className="chat-status-text">
          {say.nodes("areWorking", { names: <b>{names(working)}</b>, count: working.length })}
        </span>
        <Button
          size="sm"
          className="chat-stop"
          onClick={() => void stop()}
          disabled={stopping}
        >
          <Icon name="stop" size={11} filled />
          {stopping ? say("stopping") : say("stop")}
          <Kbd>{say("keyEsc")}</Kbd>
        </Button>
      </div>
    )
    : null;

  return (
    <form
      className="chat-composer"
      aria-label={say("sendMessage")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="chat-composer-inner">
        {status}
        {refused
          ? (
            <div className="chat-refusal">
              <LazyView
                kind={refused.view}
                item={{}}
                hints={{
                  ...props.place,
                  names: refused.names,
                  text: refused.text,
                  message: refused.message,
                  ...again,
                }}
                fallback={null}
              />
            </div>
          )
          : null}
        {failed
          ? (
            <VoiceFailed
              why={failed}
              recorded={!!take}
              busy={!!sending}
              onRetry={() => void submit()}
              onAudioOnly={() => void submit({ transcribe: false })}
            />
          )
          : null}
        {named.length && !sending
          ? (
            <div className="chat-mentioned">
              {props.mentionNote?.({ text: text.trim(), agents: named, clear })}
            </div>
          )
          : null}
        {notes.length
          ? (
            <div className="chat-notes">
              {notes.map((note) => (
                <LazyView
                  key={note.view}
                  kind={note.view}
                  item={{}}
                  hints={{ ...props.place, working: working.length > 0 }}
                  fallback={null}
                />
              ))}
            </div>
          )
          : null}
        <div
          ref={box}
          className={`chat-box${over ? " chat-box-over" : ""}${live ? " chat-box-live" : ""}`}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={drop}
        >
          {files.length
            ? (
              <ul className="chat-attached" aria-label={say("filesToSend")}>
                {files.map((f) => (
                  <li
                    key={f.id}
                    className={`chat-attached-file${f.error ? " chat-attached-bad" : ""}`}
                  >
                    {f.preview
                      ? <img src={f.preview} alt="" />
                      : (
                        <span className="chat-attached-icon">
                          <Icon name={audio(f.type) ? "waveform" : "file"} size={16} />
                        </span>
                      )}
                    <span className="chat-attached-name">
                      <span>{f.name}</span>
                      <small>
                        {f.error ??
                          (f.uploaded ? size(f.size) : f.read ? say("uploading") : say("reading"))}
                      </small>
                    </span>
                    <IconButton
                      icon="close"
                      size="sm"
                      label={say("remove", { name: f.name })}
                      onClick={() => remove(f)}
                      disabled={!!sending}
                    />
                  </li>
                ))}
              </ul>
            )
            : null}
          {recording
            ? (
              <Recorder
                state={recording}
                busy={!!sending}
                focus
                onStop={() => void recorder?.stop()}
                onSend={() => void submit()}
                onDelete={dropRecording}
                onRestart={startRecording}
              />
            )
            : null}
          <div className="chat-box-text" hidden={live}>
            <label className="copilotz-sr" htmlFor={id}>{say("message")}</label>
            <div className="chat-input-wrap">
              {pieces.some((p) => p.mention)
                ? (
                  <div className="chat-input chat-input-marks" aria-hidden="true" ref={mirror}>
                    {pieces.map((p, i) =>
                      p.mention ? <mark key={i} className="chat-mark">{p.text}</mark> : p.text
                    )}
                    {"\u200b"}
                  </div>
                )
                : null}
              <Textarea
                id={id}
                ref={area}
                rows={1}
                bare
                autoGrow
                className="chat-input"
                value={text}
                placeholder={take ? say("addMessage") : props.placeholder ?? say("message")}
                enterKeyHint={fine ? "send" : "enter"}
                readOnly={!!sending}
                aria-autocomplete={props.agents?.length ? "list" : undefined}
                aria-controls={props.agents?.length ? list : undefined}
                aria-activedescendant={listing ? optionId(list, active) : undefined}
                onChange={(event) => {
                  setText(event.target.value);
                  setCaret(event.target.selectionStart);
                  setRefused(undefined);
                }}
                onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
                onKeyDown={keys}
                onPaste={paste}
                onScroll={(event) => {
                  if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;
                }}
              />
            </div>
            {props.agents?.length
              ? (
                <Autocomplete
                  id={list}
                  target={box}
                  open={listing}
                  label={props.where ? say("agentsIn", { space: props.where }) : say("agentsHere")}
                  title={props.where ? say("agentsIn", { space: props.where }) : say("agentsHere")}
                  active={active}
                  onActive={setActive}
                  onPick={(option) => pick(option.key)}
                  options={found.map((a) => ({
                    key: a.id,
                    leading: <Avatar name={a.name} kind="agent" icon={a.icon} size={28} />,
                    label: (
                      <>
                        {a.name} <span className="chat-mention-handle">@{a.id}</span>
                      </>
                    ),
                    ...(a.description ? { description: a.description } : {}),
                  }))}
                />
              )
              : null}
            <div className="chat-box-row">
              <IconButton
                icon="attach"
                label={say("attachFiles")}
                disabled={files.length + (take ? 1 : 0) >= FILES || !!sending}
                onClick={() => picker.current?.click()}
              />
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  if (event.target.files) add(event.target.files);
                  event.target.value = "";
                }}
              />
              {going.length
                ? (
                  <Tooltip
                    text={goes!.why === "asked"
                      ? say("toAsked", { name: going[0].name })
                      : say("toWho", { names: names(going.map((a) => a.name)) })}
                  >
                    <button
                      type="button"
                      className={`chat-to chat-to-${goes!.why}`}
                      aria-label={goes!.why === "asked"
                        ? say("toAsked", { name: going[0].name })
                        : say("toWho", { names: names(going.map((a) => a.name)) })}
                      disabled={!!sending}
                      onClick={address}
                    >
                      <span className="chat-to-faces">
                        {going.slice(0, 3).map((a) => (
                          <Avatar key={a.id} name={a.name} kind="agent" icon={a.icon} size={20} />
                        ))}
                      </span>
                      {goes!.why === "asked"
                        ? <span className="chat-to-reply" aria-hidden="true">↩</span>
                        : null}
                      <span className="chat-to-name">
                        {going.length === 1
                          ? going[0].name
                          : say("toMany", { name: going[0].name, count: going.length - 1 })}
                      </span>
                    </button>
                  </Tooltip>
                )
                : null}
              <div className="chat-box-end" ref={mic}>
                {controls.map((control) => (
                  <LazyView
                    key={control.view}
                    kind={control.view}
                    item={{}}
                    hints={{ ...props.place }}
                    fallback={null}
                  />
                ))}
                {recording ? null : (
                  <IconButton
                    icon="mic"
                    label={say("recordVoice")}
                    onClick={startRecording}
                    disabled={!!sending || files.length >= FILES}
                  />
                )}
                <IconButton
                  type="submit"
                  icon="send"
                  label={say("send")}
                  variant="primary"
                  className="chat-send"
                  loading={!!sending}
                  disabled={!ready}
                />
              </div>
            </div>
          </div>
        </div>
        {error ? <p role="alert" className="chat-error">{error}</p> : null}
        {props.suggestions?.length && !text && !files.length && !recording
          ? (
            <ul className="chat-suggestions" aria-label={say("suggestions")}>
              {props.suggestions.map((s) => (
                <li key={s}>
                  <Chip
                    variant="outline"
                    size="lg"
                    onClick={() => {
                      setText(s);
                      requestAnimationFrame(() => {
                        area.current?.focus();
                        area.current?.setSelectionRange(s.length, s.length);
                      });
                    }}
                  >
                    {s}
                  </Chip>
                </li>
              ))}
            </ul>
          )
          : null}
        <p className="chat-hint">
          {props.note}
          {fine
            ? (
              <span className="chat-keys">
                {say.nodes("keysHint", {
                  enter: <Kbd>{say("keyEnter")}</Kbd>,
                  shift: <Kbd>{say("keyShift")}</Kbd>,
                })}
              </span>
            )
            : null}
        </p>
      </div>
    </form>
  );
}
