import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer as createTcpServer, type Server } from "node:net";

/**
 * Where the gallery's mails and alert webhooks go: a plain SMTP server that accepts every mail
 * and drops it, and a webhook receiver that answers 204. They let the report and alerting
 * pictures show a set-up mail server and delivered notifications; nothing leaves the machine
 * and nothing is kept.
 */

export interface Inbox {
  smtpPort: number;
  webhookUrl: string;
  close(): Promise<void>;
}

function listen(server: Server | ReturnType<typeof createHttpServer>, port: number) {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/** Listens on `preferred` when it is free, else on any port. */
async function listenOn(server: Server | ReturnType<typeof createHttpServer>, preferred: number) {
  try {
    await listen(server, preferred);
  } catch {
    await listen(server, 0);
  }
  return (server.address() as AddressInfo).port;
}

/** A minimal SMTP dialogue (RFC 5321) without encryption or sign-in. */
function smtpServer(): Server {
  return createTcpServer((socket) => {
    socket.setEncoding("utf8");
    socket.write("220 mail.basalt.example ESMTP\r\n");
    let data = false;
    let buffer = "";
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let end = buffer.indexOf("\r\n");
      while (end >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === ".") {
            data = false;
            socket.write("250 2.0.0 queued\r\n");
          }
        } else {
          const verb = line.slice(0, 4).toUpperCase();
          if (verb === "EHLO") {
            socket.write("250-mail.basalt.example\r\n250-8BITMIME\r\n250 SMTPUTF8\r\n");
          } else if (verb === "HELO") {
            socket.write("250 mail.basalt.example\r\n");
          } else if (verb === "DATA") {
            data = true;
            socket.write("354 end with <CRLF>.<CRLF>\r\n");
          } else if (verb === "QUIT") {
            socket.end("221 2.0.0 bye\r\n");
          } else {
            socket.write("250 2.0.0 ok\r\n");
          }
        }
        end = buffer.indexOf("\r\n");
      }
    });
    socket.on("error", () => socket.destroy());
  });
}

export async function startInbox(): Promise<Inbox> {
  const smtp = smtpServer();
  const smtpPort = await listenOn(smtp, 2525);
  const hooks = createHttpServer((request, response) => {
    request.resume();
    request.on("end", () => {
      response.writeHead(request.method === "POST" ? 204 : 405);
      response.end();
    });
  });
  const hookPort = await listenOn(hooks, 18_525);
  return {
    smtpPort,
    webhookUrl: `http://127.0.0.1:${hookPort}/hooks/on-call`,
    close: async () => {
      await new Promise((resolve) => smtp.close(resolve));
      await new Promise((resolve) => hooks.close(resolve));
    },
  };
}
