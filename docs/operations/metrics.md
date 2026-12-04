---
title: "Metrics"
description: "What the runtime and its plugins measure, the OpenTelemetry way: the meter, OTLP and Prometheus, and every metric recorded, pairz.transaction.duration included."
section: Operations
order: 3
---

# Metrics

The runtime and its plugins measure what they do. There's no plugin to add: each plugin instruments
itself.

## The meter

Metrics follow OpenTelemetry's model: counters, histograms and gauges, aggregated in the process.
`createMetrics` makes the meter, with web standards only.

The host makes the meter and passes it to `createRuntime({ metrics })`, and to remote executors.
Plugin code records with `ctx.metrics`.

```ts
import { createRuntime } from "pairz";
import { createMetrics, otlp } from "pairz/exporters";

const meter = createMetrics({
  resource: { "service.name": "my-app" },
  exporters: [otlp({ url: "http://localhost:4318" })],
});
const runtime = await createRuntime({ store, plugins, metrics: meter });
```

## Where they go

Exporters come from `pairz/exporters`:

- `otlp({ url })` sends OTLP/HTTP JSON to a collector.
- `exposition(meter)` answers Prometheus text. Serve it at `/metrics` as a plugin's route:
  `routes: { "/metrics": exposition(meter) }`.

The meter exports every 60 seconds unless told otherwise (`interval`). A host without timers, such
as Workers, calls `flush` instead.

A collector that's down is logged and never fails the runtime.

## What's recorded

The runtime:

| Metric                       | What it measures                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `pairz.job.duration`         | jobs run on executors (Action calls, Processor deliveries, queries), by kind, name and outcome |
| `pairz.op.duration`          | executors' requests, as the owner served them, by kind                                         |
| `pairz.op.roundtrip`         | the same requests, as executors waited for them                                                |
| `pairz.commit.duration`      | commits to the store                                                                           |
| `pairz.transaction.duration` | how long each transaction held open kept the store's writer, by outcome                        |
| `pairz.events`               | events committed                                                                               |
| `pairz.processor.lag`        | events a Processor has yet to finish, by Processor                                             |
| `pairz.executors`            | executors connected                                                                            |
| `pairz.cache.reads`          | reads the owner's cache answered (hit) or passed to the store (miss)                           |
| `pairz.timer.lateness`       | how long after its time a timer's occurrence was called                                        |
| `pairz.elevated.ops`         | ops trusted code made as the system beyond the actor it acted for, or as a named grant         |

`pairz.transaction.duration` is new in 1.0.0-rc.31. A transaction's outcome is `commit`, `abort`,
`idle` or `error`. A transaction left waiting on its code for 5 seconds, from an answer to its next
op, rolls back as `idle`.

`pairz.elevated.ops` is new in 1.0.0-rc.32. It counts the ops code makes past whom it acts for:
`ctx.as()` counts as `grant: "system"`, and `ctx.as(grant("chat.hand-over"))` as
`grant: "chat.hand-over"`. A Processor that runs as its own grant (`as`) counts under that grant.
Pairz's own grants are `chat.hand-over`, `chat.hand-back` and `web.budget`. A grant you didn't
expect, or one growing fast, is worth a look.

Model calls, by OpenTelemetry's GenAI conventions:

| Metric                             | What it measures                                         |
| ---------------------------------- | -------------------------------------------------------- |
| `gen_ai.client.operation.duration` | how long model calls took                                |
| `gen_ai.client.token.usage`        | tokens a model call used                                 |
| `pairz.llm.time_to_first_token`    | time to the first text or tool call of a streamed answer |

Plugins:

| Metric                         | What it measures                                                               |
| ------------------------------ | ------------------------------------------------------------------------------ |
| `pairz.usage.cost`             | the cost of uses, in USD, from the usage ledger                                |
| `pairz.usage.price`            | the price of uses, in USD, from the usage ledger                               |
| `pairz.memory.recall_failures` | turns that went on without recalled memories because recall failed             |
| `pairz.engine.refused`         | tools of its own a plan's CLI asked to use, refused on a computer, by `engine` |

`pairz.engine.refused` is new in 1.0.0-rc.83. A plan's CLI has its own tools off and the agent's
allowed in its settings, so it never asks: a count above zero means a CLI's version asks anyway (see
[Agents on people's own plans](../guides/agents-on-peoples-plans.md#permissions-one-approval-system)).

## Metrics and the ledger

Metrics are for dashboards and alerts. The usage ledger stays the record for billing.

## In Build Compass

[Chapter 37](../build-compass/part-12-shipping/37-watching-it-run.md) gives Compass a meter, reads
the numbers at `/metrics` and in the terminal, and sends them to an OpenTelemetry collector.
