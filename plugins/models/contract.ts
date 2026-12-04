/**
 * The models plugin's contract: what other plugins may import from it (types,
 * and a few helpers they share), and the Actions they call it by, unrecorded
 * but for `image.generate` (inline in a job; read-only from queries, Views
 * and startup checks).
 *
 * - `llm.stream` { model, instructions?, messages, tools?, tags? } → AsyncIterable<LlmChunk>,
 *   from a job in the same process; `llm.generate` (the same, plus `stream`, a channel) →
 *   Completion
 * - `embeddings.embed` { model, input, tags? } → Embedding
 * - `transcription.transcribe` { model, audio (base64), type, filename?, tags? } → Transcript
 * - `image.generate` { model, prompt, references?, count?, aspectRatio?, size?, tags? } → Images:
 *   recorded (a job run again finds it done); each reference `{ id, collection? }` (a document
 *   the caller may read, holding `type` and `data`; an image made here by default) or
 *   `{ data, type? }` (base64, or a data URL)
 * - the `image` collection: the images made (Image), read by id
 * - `models.check` { model, port: "llm" | "embeddings" | "transcription" | "image" }: throws what's
 *   wrong; for `llm`, answers the `"provider/model"`s it would try, in order
 * - `models.efforts` { model } → string[] | null: the efforts the catalog says it takes
 * - `models.price` { catalog } → Price
 * - `models.offered` { provider?, search?, model?, plans? }: what an agent can be given; with
 *   `plans`, as a tier's model: each with the plans that run it and the asker's that does
 * - `models.keyable` { provider } → boolean: whether a key can be brought for it
 * - the `modelKeys` resource: where orgs' own keys are kept (ModelKeys)
 * - the `modelUse` resource: UseListener entries, told each call's use in the job that made it
 * - the `connectedPlans` resource: which of a person's plans they've connected (ConnectedPlans),
 *   and the models those that said so run (PlansConnected)
 */
import type { Cost } from "./shared/choice.ts";

export type {
  Cost,
  Harness,
  Media,
  ModelKeys,
  ModelRef,
  ModelSettings,
  Prices,
  Provider,
  Resolved,
} from "./shared/choice.ts";
export type { Caller } from "./shared/provider.ts";
export type { OfferedModel, OfferedProvider } from "./actions/offered.ts";
export type { Completion, Generate } from "./shared/generate.ts";
export type { Embedding } from "./shared/embed.ts";
export type { Transcript } from "./shared/transcribe.ts";
export type { ImageMade, ImageReference, Images } from "./shared/image.ts";
export type { Image } from "./collections/image.ts";
export type {
  Effort,
  LlmAdapter,
  LlmChunk,
  LlmFile,
  LlmMessage,
  LlmRequest,
  LlmState,
  LlmTool,
  ToolCall,
} from "./shared/types.ts";
export type { ModelCall, ModelUse, UseContext, UseListener } from "./shared/use.ts";
/** Metered uses outside models (a web search) ask and tell the same listeners a model call does. */
export { mayUse, used } from "./shared/use.ts";
export type { ConnectedPlans, PlansConnected } from "./shared/plans.ts";
/**
 * Which plans the person a call is for has connected now (`connectedOf`, each
 * `connectedPlans` source asked as them), and the app's plans in their order
 * (`plansInOrder`): what a model list goes with, wherever it's put together.
 */
export { connectedOf, plansInOrder } from "./shared/plans.ts";

/** What `models.price` answers: the catalog's cost for a model, and which catalog said it. */
export type Price = { cost?: Cost; source: string };
