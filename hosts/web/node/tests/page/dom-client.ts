// The DOM client as a split bundle gives it: what `domClient` finds there.
import { domClient } from "../../../dom-client.ts";

export const createRoot = typeof (await domClient()).createRoot;
