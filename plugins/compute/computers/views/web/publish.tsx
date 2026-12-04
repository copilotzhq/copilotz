/**
 * Publishing a preview, on the web: the dialog that publishes it under a
 * name (its field checks the name as it's typed, `computer.publish.check`,
 * and shows the addresses it'll have on each of the app's domains), and,
 * once it's published, its addresses and its custom domains (adding one
 * says the DNS records to make; checking them, `domain.verify`, makes it
 * live; each can be taken away).
 */
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  Badge,
  Button,
  CopyButton,
  Dialog,
  Field,
  IconButton,
  Input,
  message,
} from "../../../../../hosts/web/mod.ts";
import type { Domain } from "../../collections/domain.ts";
import type { Preview } from "../../collections/preview.ts";
import { shown } from "./previews.ts";
import { say } from "./words.ts";

type Call = <R = unknown>(action: string, input?: unknown) => Promise<R>;

/** A name as it's typed: lowercase, only what a name may have. */
export const typedName = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);

/** The addresses a name would have, one on each of the app's publish domains. */
export const addressesOf = (name: string, domains: string[]): string[] =>
  domains.map((d) => `${/^(.+\.)?localhost(:\d+)?$/.test(d) ? "http" : "https"}://${name}.${d}/`);

/** What the check says of a name: free, or why not; nothing while it's asked. */
type Checked = { name: string; free: boolean; why?: string };

/** Publishes a preview under a name: the name, where it'll be, and what publishing means. */
export function PublishDialog(
  { preview, call, onClose }: { preview: Preview; call: Call; onClose: () => void },
): ReactNode {
  const id = useId();
  const [name, setName] = useState(preview.name ?? "");
  const [checked, setChecked] = useState<Checked>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The name, checked once typing pauses.
  useEffect(() => {
    if (name.length < 3) return;
    let current = true;
    const timer = setTimeout(() => {
      call<{ free: boolean; why?: string }>("computer.publish.check", {
        name,
        label: preview._id,
      }).then(
        (said) => current && setChecked({ name, ...said }),
        (e) => current && setChecked({ name, free: false, why: message(e) }),
      );
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [name, preview._id]);
  const known = checked?.name === name ? checked : undefined;
  const short = name.length < 3 ? say("publishNameHint") : undefined;
  const submit = async () => {
    if (short || known?.free === false || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await call("computer.publish", { label: preview._id, name });
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const addresses = addressesOf(name || "name", preview.publishing?.domains ?? []);
  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title={say("publishTitle")}
      description={say("publishAbout")}
      footer={
        <>
          <Button onClick={onClose}>{say("publishCancel")}</Button>
          <Button
            type="submit"
            form={`${id}-form`}
            variant="primary"
            icon="globe"
            loading={busy}
            disabled={!!short || known?.free === false}
          >
            {say("publishButton")}
          </Button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        className="publish-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field
          label={say("publishName")}
          error={known?.free === false ? known.why : error}
          hint={known?.free ? say("publishFree", { name }) : say("publishNameHint")}
        >
          {(control) => (
            <Input
              {...control}
              value={name}
              placeholder="my-app"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={40}
              onChange={(event) => setName(typedName(event.target.value))}
            />
          )}
        </Field>
        <div className="publish-at">
          <p>{say("publishAt")}</p>
          <ul>
            {addresses.map((a) => <li key={a}>{shown(a)}</li>)}
          </ul>
        </div>
      </form>
    </Dialog>
  );
}

/** A published preview's addresses, and its custom domains. */
export function Published({ preview, call }: { preview: Preview; call: Call }): ReactNode {
  return (
    <div className="published">
      <ul className="published-urls" aria-label={say("publishedAt", { name: preview.name! })}>
        {(preview.urls ?? []).map((url) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer">{shown(url)}</a>
            <CopyButton text={url} label={say("publishedCopy", { address: shown(url) })} />
          </li>
        ))}
      </ul>
      <Domains preview={preview} call={call} />
    </div>
  );
}

/** Its custom domains: each live or waiting for its DNS records, and adding one. */
function Domains({ preview, call }: { preview: Preview; call: Call }): ReactNode {
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [notYet, setNotYet] = useState<Record<string, string>>({});
  const act = async (key: string, doing: () => Promise<unknown>) => {
    setBusy(key);
    setError(undefined);
    try {
      await doing();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(undefined);
    }
  };
  const add = () =>
    act("add", async () => {
      await call("domain.claim", { host: host.trim(), name: preview.name });
      setHost("");
    });
  const verify = (domain: Domain) =>
    act(domain._id, async () => {
      const said = await call<{ found: boolean; why?: string }>("domain.verify", {
        host: domain._id,
      });
      setNotYet((was) => ({ ...was, [domain._id]: said.found ? "" : said.why ?? "" }));
    });
  const remove = (domain: Domain) =>
    act(domain._id, () => call("domain.remove", { host: domain._id }));
  const domains = preview.domains ?? [];
  return (
    <section className="published-domains" aria-label={say("domainsTitle")}>
      <h4>{say("domainsTitle")}</h4>
      {domains.length ? null : <p className="published-hint">{say("domainsAbout")}</p>}
      <ul>
        {domains.map((d) => (
          <li key={d._id} className="published-domain" aria-busy={busy === d._id || undefined}>
            <div className="published-domain-head">
              {d.verified
                ? (
                  <a href={`https://${d._id}/`} target="_blank" rel="noopener noreferrer">
                    {d._id}
                  </a>
                )
                : <span>{d._id}</span>}
              <Badge tone={d.verified ? "success" : "warning"}>
                {d.verified ? say("domainLive") : say("domainWaiting")}
              </Badge>
              {d.verified ? null : (
                <Button
                  size="xs"
                  variant="outline"
                  icon="refresh"
                  loading={busy === d._id}
                  onClick={() => void verify(d)}
                >
                  {say("domainVerify")}
                </Button>
              )}
              <IconButton
                icon="trash"
                size="sm"
                variant="ghost"
                label={say("domainRemove", { host: d._id })}
                onClick={() =>
                  void remove(d)}
              />
            </div>
            {d.verified ? null : <Records domain={d} cname={preview.publishing?.cname} />}
            {notYet[d._id] ? <p role="status" className="published-hint">{notYet[d._id]}</p> : null}
          </li>
        ))}
      </ul>
      <form
        className="published-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (host.trim()) void add();
        }}
      >
        <Input
          size="sm"
          value={host}
          placeholder="shop.example.com"
          aria-label={say("domainHost")}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => setHost(event.target.value.toLowerCase().trim())}
        />
        <Button size="sm" type="submit" icon="plus" loading={busy === "add"} disabled={!host}>
          {say("domainAdd")}
        </Button>
      </form>
      {error ? <p role="alert" className="jobs-error">{error}</p> : null}
    </section>
  );
}

/** The DNS records a waiting domain needs: where it points, and the TXT record that proves it's yours. */
function Records({ domain, cname }: { domain: Domain; cname?: string }): ReactNode {
  const records = [
    ...(cname ? [{ type: "CNAME", name: domain._id, value: cname }] : []),
    { type: "TXT", name: `_pairz.${domain._id}`, value: domain.token },
  ];
  return (
    <div className="published-records">
      <p>{say("domainRecords")}</p>
      <table>
        <thead>
          <tr>
            <th>{say("domainType")}</th>
            <th>{say("domainName")}</th>
            <th>{say("domainValue")}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.type}>
              <td>{r.type}</td>
              <td>
                <code>{r.name}</code>
              </td>
              <td>
                <code>{r.value}</code>
                <CopyButton text={r.value} label={say("domainCopy", { type: r.type })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
