/**
 * A local server for tests whose WebSockets say back what they're sent
 * (`echo: <text>`, bytes as they are). Its first message says how it was
 * asked (path, headers, the protocols offered); `close:<code>:<reason>`
 * closes it so. It speaks the first protocol offered, and keeps each close it
 * saw. Anything but a socket gets a 426.
 */
import { upgradeWebSocket } from "@oxian/oxian-js/http";
import { listen } from "../../../hosts/web/node/serve.ts";

export type Asked = {
  path: string;
  host: string | null;
  cookie: string | null;
  origin: string | null;
  custom: string | null;
  forwarded: string | null;
  protocols: string[];
  key: string | null;
};

export async function echoServer() {
  const closes: { code: number; reason: string }[] = [];
  const server = await listen((request) => {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("A socket only", { status: 426 });
    }
    const protocols = (request.headers.get("sec-websocket-protocol") ?? "").split(",")
      .map((name) => name.trim()).filter(Boolean);
    const { socket, response } = upgradeWebSocket(
      request,
      protocols[0] ? { protocol: protocols[0] } : {},
    );
    const url = new URL(request.url);
    const header = (name: string) => request.headers.get(name);
    socket.onopen = () =>
      socket.send(JSON.stringify(
        {
          path: url.pathname + url.search,
          host: header("host"),
          cookie: header("cookie"),
          origin: header("origin"),
          custom: header("x-custom"),
          forwarded: header("x-forwarded-host"),
          protocols,
          key: header("sec-websocket-key"),
        } satisfies Asked,
      ));
    socket.onmessage = (event) => {
      const data = event.data;
      if (typeof data === "string" && data.startsWith("close:")) {
        const [, code, reason] = data.split(":");
        return socket.close(Number(code), reason);
      }
      socket.send(typeof data === "string" ? `echo: ${data}` : data);
    };
    socket.onclose = (event) => closes.push({ code: event.code, reason: event.reason });
    return response;
  });
  return { port: server.port, closes, close: () => server.shutdown() };
}
