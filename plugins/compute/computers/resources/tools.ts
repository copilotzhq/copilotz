/**
 * What agents do on a computer of the conversation's space (its desk there:
 * the space's default, or the one a tool's `computer` names): the terminal
 * (their own shell), background jobs, files, the browser and web search, in
 * the space's folder. Running commands, starting jobs and writing files wait
 * for a yes, unless it's been given (see shared/ask.ts). Listed in an
 * agent's `tools` by name.
 *
 * Files cross between the chat and the computer both ways: `save_file` puts
 * a file sent in a chat (by the id its message shows the agent) in the
 * folder, a write like any other; `send_file` sends one from the folder into
 * the chat (`chat.say`), for its people to open, up to a chat file's size.
 *
 * A job an agent starts in a chat, for a person, is watched (`jobWatch`,
 * `computer.watch`): when it ends, the agent is told there and takes a turn,
 * so it needn't look at it again and again (its tools say so). One it stops
 * itself (`stop_job`) isn't told; `notify: false` starts one nobody's told of,
 * and so does `keep: true`, one the computer keeps running (started again
 * when it ends, and when the computer starts: a server to publish).
 *
 * What a job serves gets an address (`preview`: for the space's members, or
 * anyone with the link), and a name of its own, open to anyone and kept
 * running (`publish`); opening it to anyone asks the agent's person first,
 * every time (see shared/publish.ts).
 */
import { personOf, principalOf } from "../../../../runtime/mod.ts";
import type { File, Tool, ToolContext } from "../../../agents/chat/contract.ts";
import { FILE_DATA, tool } from "../../../agents/chat/contract.ts";
import { type JobWatch, watchOf, watchTimer } from "../collections/job-watch.ts";
import { makePreview } from "../actions/preview.ts";
import type { Desk } from "../collections/desk.ts";
import type { Preview } from "../collections/preview.ts";
import { allowed } from "../shared/ask.ts";
import { publishedUrls } from "../shared/hosts.ts";
import { jobOn } from "../shared/jobs.ts";
import { nameTaken, previewToChange, publish } from "../shared/publish.ts";
import { settingsOf } from "../shared/settings.ts";
import { answererOf, desksIn, named } from "../shared/where.ts";
import { jobEnv } from "../shared/env.ts";
import type { Asked } from "../shared/settings.ts";
import { touch, whereAwake } from "../shared/wake.ts";
import { browserActionSchema, browserDescription } from "../shared/browser.ts";
import type { Where } from "../shared/where.ts";
import { type FilesRead, type Job, WORK, type Written } from "../shared/workloads.ts";

/** Every tool's choice of computer, when the space has more than one. */
export const computerChoice = {
  type: "string",
  description: "Which of this space's computers to use (its name): the space's default " +
    "unless you say. Your context lists them.",
} as const;

/** What a write or an edit would do, shortly: what its person sees when they're asked. */
const preview = (text: string, lines = 12, chars = 1200) => {
  const kept = text.split("\n").slice(0, lines).join("\n").slice(0, chars);
  return kept.length < text.length ? `${kept}\n…` : kept;
};

/** What a tool does around its work: before it's sent, and with its answer. */
type Around = {
  before?: (where: Where) => Promise<void>;
  after?: (answer: unknown, where: Where) => Promise<unknown>;
};

/**
 * Does `work` on a computer of the conversation's space (the one `computer`
 * names, else the default): where it goes, whether it may (`asked`: what
 * kind, and what exactly), then the computer's answer (through `around`).
 */
async function on(
  ctx: ToolContext,
  work: string,
  given: Record<string, unknown>,
  asked?: { kind: Asked; detail: string; preview?: string },
  around: Around = {},
): Promise<unknown> {
  const { computer, ...input } = given;
  // A computer that sleeps (a cloud computer) is woken first.
  const where = await whereAwake(
    ctx,
    `agent:${ctx.agent}`,
    typeof computer === "string" && computer ? computer : undefined,
  );
  if ("missing" in where) return where.missing;
  if (asked) {
    const may = await allowed(ctx, {
      owner: where.answerer,
      for: where.person,
      desk: where.desk._id,
      computer: where.desk.computer,
      ...(where.desk.name ? { name: where.desk.name } : {}),
      ...(where.desk.approve ? { approve: where.desk.approve } : {}),
      agent: ctx.agent,
      thread: ctx.thread,
      in: where.scope.space,
      work: asked.kind,
      detail: asked.detail,
      ...(asked.preview ? { preview: asked.preview } : {}),
    });
    if (may !== true) return may;
  }
  // It was used: it stays awake a while (alongside the work, which doesn't wait on it).
  const touched = touch(ctx, where.desk.computer);
  try {
    // Jobs and shells run with the space's environment (its computers'), and what's given over it.
    const env = work === WORK.jobsStart || work === WORK.terminal
      ? await jobEnv(ctx, where.scope.space, input.env)
      : undefined;
    await around.before?.(where);
    const sent = await ctx.workers.call("computer", where.desk.computer, work, {
      ...input,
      ...(env ? { env } : {}),
      scope: where.scope,
    });
    const answer = around.after ? await around.after(sent, where) : sent;
    // Where the space has several, an answer says which computer it came from.
    return (where.computers ?? 1) > 1 && answer && typeof answer === "object" &&
        !Array.isArray(answer)
      ? { ...answer, computer: where.desk.name ?? where.desk.computer }
      : answer;
  } catch (error) {
    return `Error: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    await touched;
  }
}

const terminal = tool({
  description: "Runs a command in your own shell on your person's computer, in this space's " +
    "folder: bash on macOS and Linux, PowerShell on Windows (your context says which this " +
    "computer has). Give it in command. Your working directory and environment persist " +
    'between calls. It answers within about a second: if the command is still "running", ' +
    "call again with its commandId to see more, with its commandId and stdin to answer a " +
    "prompt, or with its commandId and operation interrupt to stop it. For servers and other " +
    "long-running commands (a long build, a test suite), use start_job instead: you're told in " +
    "the chat when it ends.",
  input: {
    type: "object",
    properties: {
      command: { type: "string", description: "The command to run." },
      commandId: {
        type: "string",
        description: "A running command's, to see more of it, answer it or stop it.",
      },
      stdin: { type: "string", description: "Input for the running command (with its commandId)." },
      operation: { enum: ["interrupt"] },
      computer: computerChoice,
    },
    additionalProperties: false,
  },
  run: (input, ctx) => {
    const wrong = misused(input);
    if (wrong) return `Error: nothing ran: ${wrong}`;
    // The computer's shell takes a new command as its input, as its program always has; seeing
    // more of a running one is typing nothing into it.
    const { command, ...rest } = input;
    if (command && rest.commandId === undefined) {
      return on(ctx, WORK.terminal, { ...rest, stdin: command }, {
        kind: "terminal",
        detail: command,
      });
    }
    return on(ctx, WORK.terminal, rest.operation ? rest : { stdin: "", ...rest });
  },
});

/**
 * Why a terminal call can't run as given, else undefined. A call it can't
 * read is refused with what to give instead, never answered with an empty
 * success: a model that sent the command under another name would think it
 * ran.
 */
function misused(input: Record<string, unknown>): string | undefined {
  const known = ["command", "commandId", "stdin", "operation", "computer"];
  const other = Object.keys(input).filter((key) => !known.includes(key));
  if (other.length) {
    return `terminal takes no ${other.join(" or ")}. Give a new command in command; for a ` +
      "running one, its commandId, with stdin to answer it or operation interrupt to stop it.";
  }
  // A running one's commandId with a blank command reads as looking at it.
  if (
    input.command !== undefined && input.commandId !== undefined && String(input.command).trim()
  ) {
    return "command starts a new command; for the running one, give only its commandId to see " +
      "more of it, with stdin to type into it, or with operation interrupt to stop it.";
  }
  if (input.commandId !== undefined) return undefined;
  if (input.command !== undefined) {
    return String(input.command).trim() ? undefined : "command is empty.";
  }
  return input.stdin !== undefined
    ? "stdin answers a running command, with its commandId. Give a new command in command."
    : "give the command to run in command.";
}

const startJob = tool({
  description:
    "Starts a command that keeps running in the background (a dev server, a watcher, a " +
    "long build), in this space's folder, in the terminal's shell (bash, or PowerShell on " +
    "Windows), with the space's environment (your context names it). Read its output with " +
    "job_logs; stop it with stop_job. When it ends (or someone else stops it), you're told in " +
    "this chat, with how it ended and the end of its output, and you take a turn then: don't " +
    "check on it with list_jobs or job_logs to see whether it's done. Say what you're waiting " +
    "for and end your turn. notify false: you aren't told (a server you'll stop yourself). " +
    "keep true: the computer keeps it running, started again if it ends and when the " +
    "computer starts (a server to publish); you aren't told when it ends.",
  input: {
    type: "object",
    properties: {
      command: { type: "string", minLength: 1 },
      name: { type: "string" },
      env: {
        type: "object",
        additionalProperties: { type: "string" },
        description: "Environment variables for this job, over the space's (names to values).",
      },
      notify: {
        type: "boolean",
        description: "False: you aren't told in this chat when it ends.",
      },
      keep: {
        type: "boolean",
        description: "True: kept running, started again when it ends and when the computer " +
          "starts.",
      },
      computer: computerChoice,
    },
    required: ["command"],
  },
  run: (input, ctx) => {
    const { notify, ...rest } = input;
    return on(ctx, WORK.jobsStart, rest, { kind: "jobs", detail: input.command }, {
      after: (answer, where) =>
        notify === false || input.keep ? Promise.resolve(answer) : watch(ctx, answer, where),
    });
  },
});

/**
 * A job an agent started (the computer's answer) is watched, when there's a
 * turn to tell it in (a chat, not a model outside) for a person: its answer
 * says it'll be told. Anything else (a refusal, a failure) answers as it is.
 */
async function watch(ctx: ToolContext, answer: unknown, where: Where): Promise<unknown> {
  const job = answer as Partial<Job> | null;
  const person = principalOf(ctx.actor);
  if (
    !ctx.ask || person?.kind !== "person" || !job || typeof job.id !== "string" || !job.running
  ) {
    return answer;
  }
  const computer = where.desk.computer;
  const id = watchOf(computer, job.id);
  const origin = person.origin && typeof person.origin === "object" ? person.origin : undefined;
  const system = ctx.as();
  const watch: Omit<JobWatch, "_id"> = {
    computer,
    job: job.id,
    name: (job.name && job.name !== job.id ? job.name : job.command ?? job.id).slice(0, 200),
    scope: where.scope,
    thread: ctx.thread,
    in: ctx.in ?? where.scope.space,
    agent: ctx.agent,
    person: person.id,
    ...(origin ? { origin: origin as Record<string, unknown> } : {}),
    at: new Date().toISOString(),
  };
  await system.db.collection("jobWatch").replaceOne({ _id: id }, watch, { upsert: true });
  await system.schedule("computer.watch", { id }, { at: Date.now(), id: watchTimer(id) });
  return {
    ...job,
    note: "You'll be told in this chat when it ends: end your turn rather than check on it.",
  };
}

const listJobs = tool({
  description: "Your background jobs in this space, on one of its computers: running and " +
    "finished. You're told in the chat when one you started ends: there's no need to look " +
    "here to see whether it's done.",
  input: { type: "object", properties: { computer: computerChoice } },
  run: (input, ctx) => on(ctx, WORK.jobsList, input),
});

const jobLogs = tool({
  description: "What one of your background jobs wrote (the end of it, with tail: characters). " +
    "You're told in the chat when one you started ends, with the end of its output.",
  input: {
    type: "object",
    properties: {
      id: { type: "string" },
      tail: { type: "integer", minimum: 1 },
      computer: computerChoice,
    },
    required: ["id"],
  },
  run: (input, ctx) => on(ctx, WORK.jobsLogs, input),
});

const stopJob = tool({
  description: "Stops one of your background jobs (you aren't told it ended: you stopped it).",
  input: {
    type: "object",
    properties: { id: { type: "string" }, computer: computerChoice },
    required: ["id"],
  },
  run: (input, ctx) =>
    on(ctx, WORK.jobsStop, input, undefined, {
      // Stopped by its agent, it isn't told: its watch goes first (only its own: another's job
      // isn't there to stop).
      before: async (where) => {
        const id = watchOf(where.desk.computer, String(input.id));
        const system = ctx.as();
        const gone = await system.db.collection("jobWatch").deleteOne({
          _id: id,
          agent: ctx.agent,
          "scope.who": where.scope.who,
        });
        if (gone.deletedCount) await system.unschedule(watchTimer(id));
      },
    }),
});

const listFiles = tool({
  description:
    "Lists a directory in this space's folder (path relative to it; default: the folder).",
  input: { type: "object", properties: { path: { type: "string" }, computer: computerChoice } },
  run: (input, ctx) => on(ctx, WORK.filesList, input),
});

const readFile = tool({
  description: "Reads a file in this space's folder (text; base64 when it isn't). Large files " +
    "come in parts: offset and length, in bytes.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1 },
      offset: { type: "integer", minimum: 0 },
      length: { type: "integer", minimum: 1 },
      computer: computerChoice,
    },
    required: ["path"],
  },
  run: (input, ctx) => on(ctx, WORK.filesRead, input),
});

const writeFile = tool({
  description: "Writes a whole file in this space's folder, making its directories.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1 },
      content: { type: "string" },
      encoding: { enum: ["utf8", "base64"] },
      computer: computerChoice,
    },
    required: ["path", "content"],
  },
  run: (input, ctx) =>
    on(ctx, WORK.filesWrite, input, {
      kind: "writes",
      detail: `write ${input.path}`,
      ...(input.encoding === "base64" ? {} : { preview: preview(input.content) }),
    }),
});

const editFile = tool({
  description: "Changes a file in this space's folder: replaces text that occurs exactly once in " +
    "it (old) with new text.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1 },
      old: { type: "string", minLength: 1 },
      new: { type: "string" },
      computer: computerChoice,
    },
    required: ["path", "old", "new"],
  },
  run: (input, ctx) =>
    on(ctx, WORK.filesEdit, input, {
      kind: "writes",
      detail: `edit ${input.path}`,
      preview: preview([
        ...input.old.split("\n").map((line) => `- ${line}`),
        ...input.new.split("\n").map((line) => `+ ${line}`),
      ].join("\n")),
    }),
});

const browser = tool({
  description: browserDescription,
  input: {
    type: "object",
    properties: {
      actions: { type: "array", minItems: 1, maxItems: 10, items: browserActionSchema },
      window: {
        enum: ["hidden", "shown"],
        description:
          "Shown: on your person's screen, for them to watch or use. Default: as it was.",
      },
      computer: computerChoice,
    },
    required: ["actions"],
  },
  run: (input, ctx) => on(ctx, WORK.browser, input),
});

const webSearch = tool({
  description: "Searches the web: the top results, each a title, link and snippet. Open one with " +
    "the browser to read it.",
  input: {
    type: "object",
    properties: {
      query: { type: "string", minLength: 1 },
      limit: { type: "integer", minimum: 1, maximum: 20 },
      computer: computerChoice,
    },
    required: ["query"],
  },
  run: (input, ctx) => on(ctx, WORK.search, input),
});

/** A file's name as a path in the folder: its last part, never a way out of it. */
const nameAsPath = (name: string) => {
  const last = name.split(/[\\/]/).pop()?.trim() ?? "";
  return last && last !== "." && last !== ".." ? last : "file";
};

const saveFile = tool({
  description: "Saves a file sent in this chat into this space's folder on a computer, where " +
    "commands and the other tools reach it (a zip to unpack, data to work on, an image to edit). " +
    "file: its id, as its message shows it ([file … id file-…]). path: where in the folder " +
    "(default: its name, at the top); a file there is replaced.",
  input: {
    type: "object",
    properties: {
      file: { type: "string", minLength: 1, description: "The file's id, from its message." },
      path: { type: "string", minLength: 1 },
      computer: computerChoice,
    },
    required: ["file"],
    additionalProperties: false,
  },
  run: async (input, ctx) => {
    // As the agent reads it: a file of a chat it reaches, sent (a draft is its sender's alone).
    const found = await ctx.db.collection<File>("file").findOne({ _id: input.file });
    if (!found) {
      return `Error: there's no file "${input.file}" here: give the id its message shows ` +
        "(file-…).";
    }
    const path = input.path ?? nameAsPath(found.name);
    const answer = await on(ctx, WORK.filesWrite, {
      path,
      content: found.data,
      encoding: "base64",
      ...(input.computer ? { computer: input.computer } : {}),
    }, { kind: "writes", detail: `save ${found.name} as ${path}` });
    return answer && typeof answer === "object" && "size" in answer
      ? { ...(answer as Written), file: found.name }
      : answer;
  },
});

/** Media types by extension, for a file sent into a chat; anything else is bytes. */
const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  ts: "text/typescript",
  py: "text/x-python",
  zip: "application/zip",
  gz: "application/gzip",
  tgz: "application/gzip",
  tar: "application/x-tar",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
const typeOf = (name: string) =>
  TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/** The most bytes a file sent into a chat holds: a chat file's limit, as base64. */
const SENDABLE = Math.floor(FILE_DATA / 4) * 3;
/** What `send_file` reads at a time. */
const PART = 4 * 1024 * 1024;

const decode = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const encode = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
};

const sendFile = tool({
  description: "Sends a file from this space's folder on a computer into this chat, for its " +
    "people to open or download (a report, a chart, a zip you made): up to about 10 MB. text: " +
    "what you say with it, if anything.",
  input: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1 },
      text: { type: "string" },
      computer: computerChoice,
    },
    required: ["path"],
    additionalProperties: false,
  },
  run: async (input, ctx) => {
    const { path, text, computer } = input;
    const parts: Uint8Array[] = [];
    let size = 0;
    for (let offset = 0;;) {
      const read = await on(ctx, WORK.filesRead, {
        path,
        offset,
        length: PART,
        ...(computer ? { computer } : {}),
      });
      // What it couldn't read (not there, a folder, offline) says why, as the agent reads it.
      if (!read || typeof read !== "object" || !("content" in read)) return read;
      const got = read as FilesRead;
      if (got.size > SENDABLE) {
        return `Error: ${path} is ${megabytes(got.size)}: a file sent in a chat may be about ` +
          `${megabytes(SENDABLE)} at most. Make it smaller (compress it, split it), or share it ` +
          "another way (a preview link, for what a job serves).";
      }
      const bytes = got.encoding === "base64"
        ? decode(got.content)
        : new TextEncoder().encode(got.content);
      parts.push(bytes);
      size += bytes.length;
      offset += bytes.length;
      if (!got.truncated || !bytes.length) break;
    }
    const whole = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      whole.set(part, at);
      at += part.length;
    }
    const name = nameAsPath(path);
    // Said once, whatever runs it again: its id is the call's.
    const said = await ctx.call<{ message: string }>("chat.say", {
      id: `send_file:${ctx.callId}`,
      thread: ctx.thread,
      from: ctx.agent,
      ...(text?.trim() ? { text } : {}),
      files: [{ name, type: typeOf(name), data: encode(whole) }],
    });
    return { sent: name, path, size, message: said.message };
  },
});

/** Bytes as a person reads them: "3.2 MB". */
const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** By the names agents list them under. */
export const tools: Record<string, Tool> = {
  terminal,
  start_job: startJob,
  list_jobs: listJobs,
  job_logs: jobLogs,
  stop_job: stopJob,
  list_files: listFiles,
  read_file: readFile,
  write_file: writeFile,
  edit_file: editFile,
  save_file: saveFile,
  send_file: sendFile,
  browser,
  web_search: webSearch,
};

/** Where a preview is from, as its person reads it: ` from job web on port 5173`. */
const fromOf = (given: { job?: string; port?: number }) =>
  `${given.job ? ` from job ${given.job}` : ""}${given.port ? ` on port ${given.port}` : ""}`;

/** The space's computer a preview of `given` is made on, as `computer.preview` picks it; or why none. */
async function previewDesk(
  ctx: ToolContext,
  space: string,
  given: { job?: string; computer?: string },
): Promise<Desk | string> {
  const desks = await desksIn(ctx, space);
  if (given.computer) {
    const chosen = named(desks, given.computer);
    return "missing" in chosen ? chosen.missing : chosen.desk;
  }
  const running = given.job
    ? (await jobOn(ctx, desks, space, given.job, `agent:${ctx.agent}`))?.desk
    : undefined;
  return running ?? desks.find((d) => d.online) ?? desks[0] ??
    "There's no computer in this space to preview.";
}

/**
 * Asks the agent's person (or the computer's owner) before opening what
 * `desk` serves to anyone, every time: true, or what the agent is told.
 */
async function mayOpen(
  ctx: ToolContext,
  desk: Desk,
  detail: string,
  address?: string,
): Promise<true | string> {
  const person = personOf(ctx.actor);
  if (!person) return "There's no person this work is for, so nothing to publish for.";
  return await allowed(ctx, {
    owner: answererOf(desk, person),
    for: person,
    desk: desk._id,
    computer: desk.computer,
    ...(desk.name ? { name: desk.name } : {}),
    agent: ctx.agent,
    thread: ctx.thread,
    ...(ctx.in ? { in: ctx.in } : {}),
    work: "publish",
    detail,
    ...(address ? { preview: address } : {}),
  });
}

const failure = (error: unknown) =>
  `Error: ${error instanceof Error ? error.message : String(error)}`;

/**
 * `preview`: an address for what one of the agent's jobs serves (a dev
 * server, a site), for the space's members to open, or anyone with the
 * link (asked first; see actions/preview.ts).
 */
tools.preview = tool({
  description: "Makes a link to what one of your background jobs serves (a dev server, a site), " +
    "for the people of this space to open in their browser: give the job (its id or name; " +
    "it's found on whichever computer runs it) or the port it serves (and the computer, when " +
    "not the default). Start the server with start_job first. visibility link: anyone with " +
    "the link opens it, not only the space's members; your person says yes first.",
  input: {
    type: "object",
    properties: {
      job: { type: "string" },
      port: { type: "integer", minimum: 1, maximum: 65535 },
      visibility: { enum: ["members", "link"] },
      computer: computerChoice,
    },
  },
  run: async (input, ctx) => {
    if (!ctx.in) return "This conversation isn't in a space, so there's no computer here.";
    const given = {
      in: ctx.in,
      ...(input.job ? { job: input.job } : {}),
      ...(input.port ? { port: input.port } : {}),
      ...(input.computer ? { computer: input.computer } : {}),
    };
    try {
      if (input.visibility !== "link") {
        const { url } = await ctx.call<{ url: string }>("computer.preview", given);
        return `${url}\nOnly this space's members can open it, signed in to the app.`;
      }
      const desk = await previewDesk(ctx, ctx.in, input);
      if (typeof desk === "string") return desk;
      const may = await mayOpen(ctx, desk, `publish a link anyone can open${fromOf(input)}`);
      if (may !== true) return may;
      const { url } = await makePreview(ctx, { ...given, visibility: "link" });
      return `${url}\nAnyone with the link can open it.`;
    } catch (error) {
      return failure(error);
    }
  },
});

/**
 * `publish`: what one of the agent's jobs serves (or a preview of the
 * space), under a name of its own, open to anyone and kept running; its
 * person says yes first, every time (see shared/publish.ts).
 */
tools.publish = tool({
  description: "Publishes what one of your background jobs serves under a name, for anyone to " +
    "open, at https://<name>.<domain>/ on each of the app's domains, kept running (started " +
    "again if it stops). Give the name (3 to 40 lowercase letters, digits and hyphens) and the " +
    "job (its id or name; start it with start_job first), a preview of this space (its " +
    "address), or the port. Your person says yes first. Publishing a preview again under " +
    "another name moves it.",
  input: {
    type: "object",
    properties: {
      name: { type: "string", minLength: 3, maxLength: 40 },
      job: { type: "string" },
      port: { type: "integer", minimum: 1, maximum: 65535 },
      preview: { type: "string", description: "A preview of this space: its address or label." },
      computer: computerChoice,
    },
    required: ["name"],
  },
  run: async (input, ctx) => {
    const space = ctx.in;
    if (!space) return "This conversation isn't in a space, so there's no computer here.";
    const domains = settingsOf(ctx).publish?.domains;
    if (!domains) return "This app doesn't publish what computers serve.";
    if (!input.job && !input.port && !input.preview) {
      return "What does it publish? Give its job, a preview of this space, or the port.";
    }
    const name = input.name.toLowerCase();
    try {
      // The preview given (one of this space's), else one made now for the job or port.
      const label = input.preview ? /[a-z0-9]{10}-preview/.exec(input.preview)?.[0] : undefined;
      const given = label
        ? await ctx.db.collection<Preview>("preview").findOne({ _id: label, space })
        : undefined;
      if (input.preview && !given) return `There's no preview ${input.preview} in this space.`;
      const taken = await nameTaken(ctx, name, given?._id);
      if (taken) return taken;
      const desk = given
        ? (await desksIn(ctx, space)).find((d) => d.computer === given.computer) ??
          "That preview's computer isn't in this space any more."
        : await previewDesk(ctx, space, input);
      if (typeof desk === "string") return desk;
      const address = publishedUrls(name, domains)[0];
      const from = fromOf(given ?? input);
      const may = await mayOpen(ctx, desk, `publish ${name} at ${address}${from}`, address);
      if (may !== true) return may;
      const made = given?._id ?? (await makePreview(ctx, {
        in: space,
        desk: desk._id,
        ...(input.job ? { job: input.job } : {}),
        ...(input.port ? { port: input.port } : {}),
      })).label;
      const published = await publish(ctx, await previewToChange(ctx, made), name);
      return `Published as ${name}, open to anyone: ${published.urls.join(" and ")}` +
        (published.note ? `\n${published.note}` : "");
    } catch (error) {
      return failure(error);
    }
  },
});
