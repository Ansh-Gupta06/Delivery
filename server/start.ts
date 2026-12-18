import { resolve } from "node:path"
import fastifyStatic from "@fastify/static"
import { createApp, origin, port } from "./app.js"

const app = await createApp()
await app.register(fastifyStatic, { root: resolve("dist/web") })
await app.listen({ host: process.env.HOST ?? "localhost", port })
process.stdout.write("MessSync running at " + origin + "\n")
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await app.close()
  })
}
