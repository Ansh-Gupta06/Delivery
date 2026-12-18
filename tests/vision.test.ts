import { randomUUID } from "node:crypto"
import assert from "node:assert/strict"
import { test } from "node:test"
import sharp from "sharp"
import { createApp } from "../server/app.js"

test("invalid files stay local and the Gemini request strips metadata, disables storage and returns only menu rows", async (t) => {
  const origin = "http://localhost:3000"
  const app = await createApp(origin)
  const previous = process.env.GEMINI_API_KEY
  const key = randomUUID()
  process.env.GEMINI_API_KEY = key
  t.after(async () => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previous
    await app.close()
  })
  const menu = [{ day: "Monday", meal: "Lunch", dishes: ["Rice"], needs_review: false }]
  const request = t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, init: RequestInit) => {
      assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions")
      assert.equal(new Headers(init.headers).get("x-goog-api-key"), key)
      const body = JSON.parse(String(init.body))
      assert.equal(body.store, false)
      assert.equal(body.response_format.mime_type, "application/json")
      const meta = await sharp(Buffer.from(body.input[1].data, "base64")).metadata()
      assert.equal(meta.format, "png")
      assert.equal(meta.exif, undefined)
      return Response.json({
        steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(menu) }] }],
      })
    },
  )
  const upload = (payload: Buffer, from = origin) =>
    app.inject({
      url: "/api/menu/extract",
      method: "POST",
      headers: { origin: from, "content-type": "image/jpeg" },
      payload,
    })
  assert.equal((await upload(Buffer.from("invalid"))).statusCode, 400)
  const image = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "white" },
  })
    .withMetadata()
    .jpeg()
    .toBuffer()
  assert.equal((await upload(image, "https://example.org")).statusCode, 403)
  assert.equal(request.mock.callCount(), 0)
  assert.deepEqual((await upload(image)).json(), { menu })
  assert.equal(request.mock.callCount(), 1)
})
