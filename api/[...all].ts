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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getApp()
  app.server.emit("request", req, res)
}
