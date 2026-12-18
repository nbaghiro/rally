// The bots control server on 9511. Maestro flows and the e2e suites ask it for scripted opponents
// over HTTP, so one person can test matchmaking, live duels and rooms on one device. It lists the
// bots it is running; the live duel protocol adds the routes that start them.
import { createServer } from "node:http";

export const BOTS_PORT = 9511;

export type Bot = { id: string; rating: number; mode: string; state: string };

const bots: Bot[] = [];

if (import.meta.main) {
    const port = Number(process.env.BOTS_PORT ?? BOTS_PORT);
    const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", `http://localhost:${port}`);
        const send = (status: number, body: unknown) => {
            response.writeHead(status, { "content-type": "application/json" });
            response.end(JSON.stringify(body));
        };
        if (request.method === "GET" && url.pathname === "/health") return send(200, { ok: true });
        if (request.method === "GET" && url.pathname === "/bots") return send(200, { bots });
        return send(404, { error: "No such route." });
    });
    server.once("error", (error) => {
        process.stderr.write(`Bots control couldn't start on ${port}: ${error.message}\n`);
        process.exit(1);
    });
    server.listen(port, "127.0.0.1", () => {
        process.stdout.write(`Bots control on http://localhost:${port}\n`);
    });
}
