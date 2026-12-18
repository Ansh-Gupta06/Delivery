import { createServer } from "vite"
import { createApp, port } from "./app.js"

const api = await createApp()
const target = await api.listen({ host: "127.0.0.1", port: 0 })
const vite = await createServer({
  server: { host: "localhost", port, strictPort: true, proxy: { "/api": target } },
})
await vite.listen()
vite.printUrls()
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await Promise.all([vite.close(), api.close()])
  })
}
