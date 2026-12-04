/**
 * Signing in, before anyone is connected, the ways the app's routes offer:
 * with Google (`google`: its button, for the client id `GET /google` gives;
 * the button posts its token to `/signin/google`), with an email and a
 * password (`email`: `/signin/email…`, its screens in signin-email.tsx:
 * making an account, its code, a new password, an invitation's link; a code
 * instead of a password, when the app offers it), with a username and a
 * password (`password`: `/signin/password`, signin-password.tsx), or by
 * name on this machine (`dev`: `/signin/dev`). Each sets the session cookie;
 * the page then starts over, connected, where the server lands them (with
 * many orgs, the one they were in last; their own the first time), with a
 * word on where they're going while it does. Beside the form, what the app
 * is, in its own words: its logo (the theme's), its name (the page's title),
 * and the panel its `signInPage` resource gives (`about`: a headline and a
 * few points; Pairz's when it says nothing; none, the form alone). Every
 * word the page shows is the app's too (`signInPage.words`: see
 * signin-words.ts), and its terms and privacy policy, when it names them
 * (`signInPage.legal`), are linked under the ways in. Drawn with the
 * toolkit, in the app's theme; on a phone, one column.
 */
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "./toolkit/button.tsx";
import { Card } from "./toolkit/card.tsx";
import { Field } from "./toolkit/field.tsx";
import { Icon } from "./toolkit/icon.tsx";
import { Input } from "./toolkit/input.tsx";
import { Logo } from "./toolkit/logo.tsx";
import { Notice } from "./toolkit/notice.tsx";
import { Spinner } from "./toolkit/spinner.tsx";
import { EmailSignIn, post, say, type SignedIn } from "./signin-email.tsx";
import { PasswordSignIn } from "./signin-password.tsx";
import { signInPageOf, type SignInSaid } from "./signin-words.ts";

/** The ways to sign in the app's routes offer, each with what its button needs. */
export type Ways = {
  google?: { clientId: string };
  email?: { signUp: boolean; code?: boolean };
  password?: true;
  dev?: true;
};

declare const google: {
  accounts: {
    id: {
      initialize(options: { client_id: string; callback(r: { credential: string }): void }): void;
      renderButton(element: HTMLElement, options: Record<string, unknown>): void;
    };
  };
};

/**
 * The sign-in page's layout: its own CSS, as a front end's is. Behind it, a
 * fine grid that fades out from the middle, under a glow of the focus
 * colour: Pairz's, in any theme's colours. What the app is sits beside
 * the form, and over it on a phone.
 */
const STYLE = `
.pairz-signin { position: relative; isolation: isolate; flex: 1 0 auto; display: grid; width: 100%;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; align-content: center; gap: 48px;
  max-width: 1080px; margin: 0 auto; padding: 48px 32px; }
.pairz-signin-page { height: 100%; overflow: auto; display: flex; flex-direction: column;
  background:
    radial-gradient(900px 520px at 72% -10%, color-mix(in oklab, var(--ring) 15%, transparent), transparent 70%),
    radial-gradient(700px 480px at 0% 110%, color-mix(in oklab, var(--primary) 7%, transparent), transparent 70%),
    var(--background); }
.pairz-signin-page::before { content: ""; position: fixed; inset: 0; z-index: 0; pointer-events: none;
  background-image:
    linear-gradient(to right, color-mix(in oklab, var(--foreground) 6%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 6%, transparent) 1px, transparent 1px);
  background-size: 34px 34px; background-position: 50% 0;
  mask-image: radial-gradient(ellipse 70% 62% at 60% 40%, var(--foreground) 25%, transparent 78%); }
.pairz-signin > * { position: relative; z-index: 1; }
.pairz-signin-about { display: grid; gap: 26px; align-content: center; }
.pairz-signin-brand { display: flex; color: var(--foreground); }
.pairz-signin-about h1 { margin: 0; max-width: 460px; font-family: var(--font-display); font-size: 40px;
  font-weight: 700; line-height: 1.1; letter-spacing: -.035em; }
.pairz-signin-about h1 span { color: var(--muted-foreground); }
.pairz-signin-points { list-style: none; display: grid; gap: 18px; margin: 4px 0 0; padding: 0; max-width: 440px; }
.pairz-signin-points li { display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 14px; align-items: start; }
.pairz-signin-point-icon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: var(--radius-lg);
  border: 1px solid var(--border); background: var(--card); color: var(--primary-text); box-shadow: var(--shadow-sm); }
.pairz-signin-points b { display: block; margin: 1px 0 2px; font-size: 14.5px; font-weight: 650; }
.pairz-signin-points p { margin: 0; color: var(--muted-foreground); font-size: 13.5px; line-height: 1.5; }
.pairz-signin-card { justify-self: end; width: 100%; max-width: 420px; padding: 34px 32px 26px;
  border-radius: var(--radius-3xl); box-shadow: var(--shadow-lg); }
.pairz-signin-card h2 { margin: 0 0 6px; font-family: var(--font-display); font-size: 24px; font-weight: 700;
  line-height: 1.2; letter-spacing: -.025em; }
.pairz-signin-lede { margin: 0 0 24px; color: var(--muted-foreground); }
.pairz-signin-google { display: flex; justify-content: center; min-height: 44px; }
.pairz-signin-or { display: flex; align-items: center; gap: 12px; margin: 20px 0; color: var(--muted-foreground);
  font-size: 12px; text-transform: uppercase; letter-spacing: .08em; }
.pairz-signin-or::before, .pairz-signin-or::after { content: ""; flex: 1; border-top: 1px solid var(--border); }
.pairz-signin form { display: grid; gap: 16px; }
.pairz-signin form .pairz-button { width: 100%; }
.pairz-signin-error { margin-top: 16px; }
.pairz-signin form .pairz-signin-error { margin-top: 0; }
.pairz-signin-card h2:focus { outline: none; }
.pairz-signin-badge { display: grid; place-items: center; width: 44px; height: 44px; margin: 2px 0 16px;
  border-radius: var(--radius-xl); background: var(--primary-soft); color: var(--primary-text);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--primary) 18%, transparent); }
.pairz-signin .pairz-signin-back { margin: -6px 0 18px; font-size: 13.5px; color: var(--muted-foreground); }
.pairz-signin .pairz-signin-back:hover:not(:disabled) { color: var(--foreground); }
.pairz-signin-stack { display: grid; gap: 8px; }
.pairz-signin form .pairz-signin-aside { width: auto; justify-self: end; font-size: 13px; }
.pairz-signin-switch { margin: 20px 0 0; text-align: center; font-size: 13.5px; color: var(--muted-foreground); }
.pairz-signin-switch .pairz-button { font-size: 13.5px; vertical-align: baseline; }
.pairz-signin-hint { display: inline-flex; align-items: center; gap: 5px; }
.pairz-signin-ok { color: var(--success-text); }
.pairz-signin-caps { color: var(--warning-text); }
.pairz-signin-code > input { font-family: var(--font-mono); font-size: 24px; font-weight: 600;
  letter-spacing: .42em; text-align: center; font-variant-numeric: tabular-nums; padding-left: .42em; }
.pairz-signin-code > input::placeholder { color: var(--muted-foreground); opacity: .35; }
.pairz-signin-actions { display: grid; margin-top: 16px; }
.pairz-signin-lede b { color: var(--foreground); font-weight: 600; overflow-wrap: anywhere; }
.pairz-signin-dev { display: grid; gap: 14px; justify-items: center; margin-top: 18px; padding-top: 18px;
  border-top: 1px solid var(--border); }
.pairz-signin-dev form { width: 100%; }
.pairz-signin-dev .pairz-signin-note { margin: 0; padding: 0; border: 0; justify-self: stretch; }
.pairz-signin-dev > .pairz-button { font-size: 13.5px; }
.pairz-signin-note { display: flex; gap: 8px; align-items: flex-start; margin: 22px 0 0; padding-top: 16px;
  border-top: 1px solid var(--border); font-size: 12.5px; color: var(--muted-foreground); }
.pairz-signin-legal { margin: 20px 0 0; text-align: center; font-size: 12.5px; line-height: 1.5;
  color: var(--muted-foreground); text-wrap: pretty; }
.pairz-signin-legal a { color: var(--foreground); text-decoration: underline; text-underline-offset: 2px;
  text-decoration-color: color-mix(in oklab, var(--foreground) 35%, transparent); border-radius: var(--radius-sm); }
.pairz-signin-legal a:hover { text-decoration-color: currentColor; }
.pairz-signin-legal a:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.pairz-signin-going { display: grid; justify-items: center; gap: 10px; padding: 26px 0 10px; text-align: center; }
.pairz-signin-going p { margin: 0; color: var(--muted-foreground); }
.pairz-signin-going b { display: block; color: var(--foreground); font-family: var(--font-display); font-size: 20px;
  font-weight: 680; letter-spacing: -.02em; }
.pairz-signin-alone { grid-template-columns: minmax(0, 1fr); justify-items: center; max-width: 520px; gap: 28px; }
.pairz-signin-alone .pairz-signin-card { justify-self: stretch; }
@media (max-width: 880px) {
  .pairz-signin { grid-template-columns: minmax(0, 1fr); gap: 28px; max-width: 460px; padding: 32px 16px 40px;
    align-content: start; }
  .pairz-signin-about { gap: 18px; }
  .pairz-signin-about h1 { font-size: 30px; }
  .pairz-signin-points { gap: 12px; }
  .pairz-signin-points p { display: none; }
  .pairz-signin-points li { grid-template-columns: 30px minmax(0, 1fr); align-items: center; gap: 12px; }
  .pairz-signin-point-icon { width: 30px; height: 30px; border-radius: var(--radius-md); }
  .pairz-signin-points b { margin: 0; font-size: 14px; font-weight: 600; }
  .pairz-signin-card { justify-self: stretch; max-width: none; padding: 26px 20px 20px; border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-md); }
}
`;

/** A name the server takes for signing in by name, or an email (a person with that email). */
const NAME = /^[a-z0-9._-]{1,40}$|^[a-z0-9._+-]{1,64}@[a-z0-9.-]{1,64}$/;

/** The app's name: the title the page came with. */
const app = globalThis.document?.title || "Pairz";

/** Pairz's words and pitch: what a page shows when its app says nothing. */
const PAIRZ = signInPageOf([]);

export function SignIn(
  { signIn, invite, page = PAIRZ }: {
    signIn: Ways;
    invite?: string;
    /** What the page says: the app's words, and its panel (`signInPageOf(plugins)`). */
    page?: SignInSaid;
  },
): ReactNode {
  const { words, about, legal } = page;
  const config = {
    google: signIn.google ?? null,
    email: signIn.email ?? null,
    password: !!signIn.password,
    dev: !!signIn.dev,
  };
  const [name, setName] = useState("");
  // What went wrong with Google's button, or signing in by name: said beside it.
  const [error, setError] = useState<{ text: string; from: "google" | "dev" }>();
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState<SignedIn["org"] | null>();
  // With email sign-in, signing in by name, or by a username, is one click away, under it.
  const [byName, setByName] = useState(!config.email);
  const [byUsername, setByUsername] = useState(false);
  const button = useRef<HTMLDivElement>(null);
  const typed = name.trim().toLowerCase();
  const invalid = typed !== "" && !NAME.test(typed);

  /** Signed in: where they land, said a moment, then the page starts over there. */
  const landed = (signed: SignedIn) => {
    setGoing(signed.org ?? null);
    setTimeout(() => location.reload(), signed.org ? 450 : 0);
  };

  useEffect(() => {
    if (!config.google || !button.current) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () => {
      google.accounts.id.initialize({
        client_id: config.google!.clientId,
        callback: ({ credential }) =>
          void post<SignedIn>("/signin/google", { idToken: credential }).then(
            landed,
            () => setError({ text: words.googleFailed, from: "google" }),
          ),
      });
      const dark = matchMedia("(prefers-color-scheme: dark)").matches;
      google.accounts.id.renderButton(button.current!, {
        theme: dark ? "filled_black" : "outline",
        size: "large",
        shape: "pill",
        width: 336,
        // Its words in the page's language (`page.lang`), as the rest of it.
        locale: document.documentElement.lang || "en",
      });
    };
    document.head.append(script);
  }, []);

  const dev = async (event: FormEvent) => {
    event.preventDefault();
    if (!typed || invalid || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      landed(await post<SignedIn>("/signin/dev", { name: typed }));
    } catch (e) {
      const offline = (e as { code?: string }).code === "offline";
      setError({ text: offline ? words.offline : words.failed, from: "dev" });
      setBusy(false);
    }
  };

  const lede = config.email
    ? config.google ? words.ledeGoogleEmail : words.ledeEmail
    : config.password && !config.google
    ? words.ledePassword
    : config.google && config.dev
    ? words.ledeGoogleDev
    : config.google
    ? words.ledeGoogle
    : words.ledeDev;

  const googleButton = config.google
    ? (
      <>
        <div ref={button} className="pairz-signin-google" />
        {config.email || config.password || config.dev
          ? <div className="pairz-signin-or">{words.or}</div>
          : null}
      </>
    )
    : null;

  const devForm = config.dev
    ? (
      <form onSubmit={dev} noValidate>
        <Field
          label={words.devLabel}
          hint={words.devHint}
          error={invalid ? words.devInvalid : undefined}
        >
          {(control) => (
            <Input
              {...control}
              size="lg"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={words.devPlaceholder}
              autoComplete={config.email ? "off" : "username"}
              autoCapitalize="none"
              spellCheck={false}
              maxLength={129}
              autoFocus
            />
          )}
        </Field>
        <Button
          type="submit"
          variant={config.email ? "outline" : "primary"}
          size="lg"
          loading={busy}
          disabled={!typed || invalid}
        >
          {busy ? words.signingInBusy : config.email ? words.devSubmitBeside : words.devSubmit}
        </Button>
      </form>
    )
    : null;

  const errorNotice = (from?: "google" | "dev") =>
    error && (!from || error.from === from)
      ? (
        <Notice tone="destructive" role="alert" className="pairz-signin-error">
          {error.text}
        </Notice>
      )
      : null;

  const devNote = config.dev
    ? (
      <p className="pairz-signin-note">
        <Icon name="lock" size={15} />
        {words.devNote}
      </p>
    )
    : null;

  /** The app's terms and privacy policy, linked under the ways in (in a tab of their own). */
  const link = (href: string, said: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer">{said}</a>
  );
  const legalLine = legal && (legal.terms || legal.privacy)
    ? (
      <p className="pairz-signin-legal">
        {say(
          legal.terms && legal.privacy
            ? words.legal
            : legal.terms
            ? words.legalTerms
            : words.legalPrivacy,
          {
            ...(legal.terms ? { terms: link(legal.terms, words.terms) } : {}),
            ...(legal.privacy ? { privacy: link(legal.privacy, words.privacy) } : {}),
          },
        )}
      </p>
    )
    : null;

  return (
    <div className="pairz-signin-page">
      <main className={about ? "pairz-signin" : "pairz-signin pairz-signin-alone"}>
        <style href="pairz-signin" precedence="pairz">{STYLE}</style>
        {about
          ? (
            <section className="pairz-signin-about" aria-labelledby="pairz-signin-title">
              <div className="pairz-signin-brand">
                <Logo variant="full" name={app} size={40} />
              </div>
              <h1 id="pairz-signin-title">
                {about.headline}
                {about.quiet
                  ? (
                    <>
                      {" "}
                      <span>{about.quiet}</span>
                    </>
                  )
                  : null}
              </h1>
              {about.points?.length
                ? (
                  <ul className="pairz-signin-points">
                    {about.points.map((point, i) => (
                      <li key={i}>
                        <span className="pairz-signin-point-icon">
                          <Icon name={point.icon ?? "check"} size={17} />
                        </span>
                        <span>
                          <b>{point.title}</b>
                          {point.text ? <p>{point.text}</p> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
                : null}
            </section>
          )
          : (
            <div className="pairz-signin-brand">
              <Logo variant="full" name={app} size={40} />
            </div>
          )}
        <Card className="pairz-signin-card" padding="none">
          {going !== undefined
            ? (
              <div className="pairz-signin-going" role="status">
                <Spinner variant="dots" size={7} />
                <p>
                  {going
                    ? say(words.opening, {
                      org: <b>{going.kind === "personal" ? words.personalOrg : going.name}</b>,
                    })
                    : words.signingIn}
                </p>
              </div>
            )
            : config.email
            ? (
              <EmailSignIn
                words={words}
                signUp={config.email.signUp}
                code={config.email.code}
                invite={invite}
                lede={lede}
                above={
                  <>
                    {googleButton}
                    {errorNotice("google")}
                  </>
                }
                below={config.password || config.dev
                  ? (
                    <div className="pairz-signin-dev">
                      {config.password
                        ? byUsername
                          ? <PasswordSignIn words={words} primary={false} focus landed={landed} />
                          : (
                            <Button
                              variant="link"
                              icon="person"
                              onClick={() => setByUsername(true)}
                            >
                              {words.identifierInstead}
                            </Button>
                          )
                        : null}
                      {!config.dev ? null : byName ? devForm : (
                        <Button
                          variant="link"
                          icon="terminal"
                          onClick={() => setByName(true)}
                        >
                          {words.devInstead}
                        </Button>
                      )}
                      {errorNotice("dev")}
                      {devNote}
                    </div>
                  )
                  : null}
                landed={landed}
              />
            )
            : (
              <>
                <h2>{words.signIn}</h2>
                <p className="pairz-signin-lede">{lede}</p>
                {googleButton}
                {config.password
                  ? (
                    <PasswordSignIn
                      words={words}
                      primary
                      focus={!config.google}
                      landed={landed}
                    />
                  )
                  : null}
                {config.password && config.dev
                  ? <div className="pairz-signin-or">{words.or}</div>
                  : null}
                {devForm}
                {!config.google && !config.dev && !config.password
                  ? <p className="pairz-signin-lede">{words.noWay}</p>
                  : null}
                {errorNotice()}
                {devNote}
              </>
            )}
          {going === undefined ? legalLine : null}
        </Card>
      </main>
    </div>
  );
}
