# @pairz/billing

What an org has to spend, and paying for it, for [Pairz](https://github.com/copilotzhq/copilotz):
plans, credits and budgets on Pairz's usage ledger, and Stripe as one way to pay.

```sh
npm install @pairz/billing pairz          # Node 24+, Bun
deno add jsr:@pairz/billing jsr:@pairz/pairz
```

It goes with Pairz at the same version (they're released together): `@pairz/billing@x.y.z` with
`pairz@x.y.z`.

```ts
import { usage } from "pairz/plugins/billing";
import { credits, stripe, stripeWebhook } from "@pairz/billing";

const runtime = await createRuntime({
  store,
  plugins: [models, chat, ...access, usage, credits, stripe, stripeWebhook, app],
});
```

```ts
// In the browser: the org page's Billing, and the note above where you type.
import { creditsWeb } from "@pairz/billing/web";
```

| Import                    | What it has                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `@pairz/billing`          | `credits`, `stripe`, `stripeWebhook`                                                 |
| `@pairz/billing/web`      | `creditsWeb`                                                                         |
| `@pairz/billing/contract` | what a way of paying tells `billing.apply` (`PaymentFact`…), a plan's terms, `unfit` |

- **`credits`**: the org pays. Its plan (`billingPlan`), credits (`credit`) and payments (`payment`)
  are its own rows; a plan's terms are data, so a contract is a record, not code. Its balance is its
  credits less what the ledger charged since its plan began, and the check (`billing.check`, named
  by the `spending` resource that whatever spends reads) stops it at its limit. Staff change plans,
  give credits, waive and record payments by hand; a provider's webhook calls `billing.apply`. The
  ledger itself, `usage`, stays Pairz's (`pairz/plugins/billing`): metering every use is.
- **`stripe`**: Checkout and the customer portal are Stripe's pages, so no card reaches the app;
  what was paid lands by a signed webhook (`stripeWebhook`, `POST /__stripe/<seller>`, in the
  runtime of the app's one address: the directory's, with many orgs).

Through 1.0.0-rc.32 these were `credits`, `stripe` and `stripeWebhook` in `pairz/plugins/billing`,
and `creditsWeb` in `pairz/plugins/billing/web`. Their names (collections, Actions, events, Views,
routes, resources) are the same, so an app's data stays as it is: only its imports change. See
[design/plugins.md](https://github.com/copilotzhq/copilotz/blob/main/design/plugins.md).
