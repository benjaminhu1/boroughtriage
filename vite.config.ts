import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from "vite";
import { isLoopback } from "./server/classifyHandler";

/**
 * Serves /api/classify from the same handler the Vercel function uses, so the
 * optional live mode can be tried locally with `npm run dev`.
 *
 * Server-only variables are read with loadEnv(mode, cwd, "") inside this Node
 * process. They are NOT VITE_-prefixed, so Vite never inlines them into the
 * browser bundle.
 */
function localApi(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), "");
  let devServer: ViteDevServer | undefined;

  async function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    if (!req.url?.startsWith("/api/classify")) return next();
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks);
      const request = new Request(`http://localhost${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      // Dev: load through Vite's SSR loader so edits apply without a restart.
      // Preview: there is no dev server, so use the copy bundled into this config file.
      const mod = devServer
        ? ((await devServer.ssrLoadModule("/server/classifyHandler.ts")) as typeof import("./server/classifyHandler"))
        : await import("./server/classifyHandler");
      // The access-token exemption applies only to requests from this machine.
      // `vite --host` or `vite preview --host` exposes the server to the network,
      // and those requests must present the token like a deployment would.
      const response = await mod.handleClassify(request, env, { isLocalDev: isLoopback(req.socket.remoteAddress) });
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      // Log locally; never echo internal error text to the client.
      console.error("[classify] local API error:", error instanceof Error ? error.name : "unknown");
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: "server_error", message: "The classification server hit an internal error." }));
    }
  }

  return {
    name: "boroughtriage-local-api",
    configureServer(server) {
      devServer = server;
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), localApi(mode)],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
}));
