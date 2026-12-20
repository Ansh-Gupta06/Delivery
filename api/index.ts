import type { IncomingMessage, ServerResponse } from "node:http"
import { createApp } from "../server/app.js"

type App = Awaited<ReturnType<typeof createApp>>
let ready: Promise<App> | undefined

function getApp() {
  if (!ready) {
    ready = createApp()
      .then(async (app) => {
        await app.ready()
        return app
      })
      .catch((error) => {
        ready = undefined
        throw error
      })
  }
  return ready
}

function restoreApiUrl(rawUrl: string | undefined): string {
  const url = new URL(rawUrl ?? "/api/index", "http://localhost")
  const paths = url.searchParams.getAll("__path")
  if (!paths.length) return rawUrl ?? "/api/index"
  url.searchParams.delete("__path")
  const qs = url.searchParams.toString()
  return "/api/" + paths.join("/") + (qs ? "?" + qs : "")
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  req.url = restoreApiUrl(req.url)
  const app = await getApp()
  app.server.emit("request", req, res)
}
