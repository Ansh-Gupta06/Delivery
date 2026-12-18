import { useEffect, useRef, useState, type SubmitEvent } from "react"
import {
  Camera,
  Check,
  ChevronRight,
  ImageUp,
  LoaderCircle,
  MapPin,
  RotateCcw,
  Upload,
} from "lucide-react"
import {
  days,
  diets,
  imageLimit,
  meals,
  paise,
  profileSchema,
  type Address,
  type MessMeal,
  type Profile,
  type Status,
} from "../shared/model.js"
import { splitDishes } from "../shared/planner.js"
import { api, message } from "./api.js"
import type { Save } from "./store.js"
import { ErrorText, Modal } from "./ui.js"

interface SettingsProps {
  profile: Profile
  save: Save
  close: () => void
  reset: () => void
}

export function Preferences({ profile, save, close, reset }: SettingsProps) {
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState(false)
  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const field = (name: string) => String(form.get(name) ?? "")
    const parsed = profileSchema.safeParse({
      ...Object.fromEntries(form),
      pack: profile.pack,
      budget: paise(field("budget")),
      prior: paise(field("prior")),
      buffer: paise(field("buffer")),
      target: paise(field("target") || "0"),
      dislikes: splitDishes(field("dislikes")),
    })
    if (!parsed.success)
      return setError(
        "Fill in your name and location. Use non-negative amounts up to ₹10,00,000 with at most two decimals.",
      )
    try {
      await save({ type: "profile", profile: parsed.data })
      close()
    } catch (err) {
      setError(message(err))
    }
  }
  async function resetDemo() {
    try {
      await save({ type: "reset" })
      reset()
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <Modal title="Preferences" close={close}>
      <form onSubmit={submit} className="stack">
        <div className="fields">
          <label>
            First name
            <input required name="name" defaultValue={profile.name} maxLength={48} />
          </label>
          <label>
            Campus location
            <input name="location" defaultValue={profile.location} maxLength={120} required />
          </label>
          {(
            [
              ["budget", "Monthly budget"],
              ["prior", "Prior spending"],
              ["target", "Preferred meal price"],
              ["buffer", "Estimated fees per meal"],
            ] as const
          ).map(([id, label]) => (
            <label key={id}>
              {label} (₹)
              <input
                name={id}
                inputMode="decimal"
                defaultValue={profile[id] / 100}
                required={id !== "target"}
              />
            </label>
          ))}
        </div>
        <small>
          Prior spending excludes meals logged here. Set the preferred price to zero for no
          preference.
        </small>
        <label>
          Diet
          <select name="diet" defaultValue={profile.diet}>
            {diets.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          Disliked dishes
          <textarea name="dislikes" rows={2} defaultValue={profile.dislikes.join(", ")} />
          <small>Separate each dish with a comma.</small>
        </label>
        <ErrorText text={error} />
        <button className="primary">Save preferences</button>
        {confirm ? (
          <div className="notice stack">
            Restore the sample timetable and profile and erase this browser’s history? This cannot
            cancel any orders.
            <button type="button" className="danger" onClick={resetDemo}>
              Reset demo data
            </button>
          </div>
        ) : (
          <button type="button" className="plain" onClick={() => setConfirm(true)}>
            <RotateCcw size={16} />
            Reset demo
          </button>
        )}
      </form>
    </Modal>
  )
}

export function Addresses({ close, change }: { close: () => void; change: (s: Status) => void }) {
  const [result, setResult] = useState<{ addresses: Address[]; more: boolean }>()
  const [page, setPage] = useState(1)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    setError("")
    api<{ addresses: Address[]; more: boolean }>("swiggy/addresses", { page }, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult(value)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(message(err))
      })
    return () => controller.abort()
  }, [page, version])
  async function choose(id: string) {
    setBusy(true)
    try {
      change(await api<Status>("swiggy/address", { id }))
      close()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Choose a delivery address" close={close} busy={busy}>
      <div className="stack">
        <p>Confirm your saved Swiggy address to see nearby meals.</p>
        {!error && !result && <p role="status">Fetching addresses…</p>}
        {result?.addresses.map((a) => (
          <button disabled={busy} key={a.id} className="address" onClick={() => choose(a.id)}>
            <MapPin />
            <span>
              <strong>{a.addressCategory ?? "Saved address"}</strong>
              {a.addressLine}
            </span>
            <ChevronRight />
          </button>
        ))}
        {result && !result.addresses.length && (
          <p>Add a delivery address in Swiggy, then refresh.</p>
        )}
        <ErrorText text={error} />
        <div className="row">
          {page > 1 && <button onClick={() => setPage(page - 1)}>Previous</button>}
          {result?.more && <button onClick={() => setPage(page + 1)}>Next</button>}
          <button className="plain" onClick={() => setVersion(version + 1)}>
            Refresh
          </button>
        </div>
      </div>
    </Modal>
  )
}

const toRows = (entries: MessMeal[]) =>
  days.flatMap((day) =>
    meals.map((meal) => {
      const found = entries.find((m) => m.day === day && m.meal === meal)
      return {
        day,
        meal,
        text: found?.dishes.join(", ") ?? "",
        review: found?.needs_review ?? false,
      }
    }),
  )

export function Timetable({
  menu,
  save,
  done,
  vision,
}: {
  menu: MessMeal[]
  save: Save
  done: () => void
  vision: boolean
}) {
  const [rows, setRows] = useState(() => toRows(menu))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [extracted, setExtracted] = useState(false)
  const [preview, setPreview] = useState("")
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview],
  )

  async function upload(file: File) {
    setError("")
    if (!["image/jpeg", "image/png"].includes(file.type) || file.size > imageLimit || !file.size)
      return setError("Choose a JPG or PNG up to 8 MB.")
    setPreview(URL.createObjectURL(file))
    setExtracted(false)
    if (!vision)
      return setError(
        "Set GEMINI_API_KEY on the server for automatic extraction. Your entries are unchanged. Use the photo as a reference to edit them below.",
      )
    setBusy(true)
    controller.current = new AbortController()
    try {
      const data = await api<{ menu: MessMeal[] }>("menu/extract", file, controller.current.signal)
      setRows(toRows(data.menu))
      setExtracted(true)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  async function commit() {
    const next = rows.map((row) => ({
      day: row.day,
      meal: row.meal,
      dishes: splitDishes(row.text),
      needs_review: row.review,
    }))
    if (next.some((row) => row.needs_review))
      return setError("Check all highlighted entries and mark them reviewed.")
    if (!next.some((row) => row.dishes.length))
      return setError("Enter at least one meal to build a plan.")
    try {
      await save({ type: "menu", menu: next.filter((r) => r.dishes.length) })
      done()
    } catch (err) {
      setError(message(err))
    }
  }

  const flagged = rows.filter((r) => r.review).length
  return (
    <section className="stack menu-page">
      <div className="page-head between">
        <div>
          <h1>Mess menu</h1>
          <p>Review your weekly timetable. Separate dishes with commas.</p>
        </div>
        <button className="primary" disabled={busy || !!flagged} onClick={commit}>
          <Check size={18} />
          Save &amp; plan
        </button>
      </div>
      <div className="upload between">
        <div className="row">
          <span className="round">
            <Camera />
          </span>
          <div>
            <h3>Scan a timetable</h3>
            <p>
              {vision
                ? "Gemini reads the photo once. Review the result before saving."
                : "Add a Gemini API key on the server for scanning, or enter meals below."}
            </p>
            <small>JPG or PNG · Up to 8 MB</small>
          </div>
        </div>
        <label className="button">
          {busy ? <LoaderCircle className="spin" /> : <Upload size={18} />}{" "}
          {busy ? "Reading…" : "Upload timetable"}
          <input
            className="visually-hidden"
            type="file"
            aria-label="Upload timetable"
            accept="image/jpeg,image/png"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void upload(file)
            }}
          />
        </label>
      </div>
      <ErrorText text={error} />
      {preview && (
        <details open={!extracted}>
          <summary>
            <ImageUp size={18} /> Photo reference
          </summary>
          <img className="reference" src={preview} alt="Uploaded timetable" />
        </details>
      )}
      {extracted && (
        <p role="status" className="notice">
          {flagged
            ? flagged + " entries need review. Edit the text or confirm it with the checkmark."
            : "Review the extracted menu before saving."}
        </p>
      )}
      <div className="grid-menu panel">
        <strong>Day</strong>
        {meals.map((m) => (
          <strong key={m}>{m}</strong>
        ))}
        {days.map((day) => (
          <div className="menu-day" key={day}>
            <strong>{day}</strong>
            {rows.map(
              (r, i) =>
                r.day === day && (
                  <label key={r.meal} className={r.review ? "review" : ""}>
                    <span>{r.meal}</span>
                    <textarea
                      aria-label={day + " " + r.meal}
                      rows={2}
                      disabled={busy}
                      value={r.text}
                      onChange={(e) =>
                        setRows(rows.with(i, { ...r, text: e.target.value, review: false }))
                      }
                    />
                    {r.review && (
                      <button
                        title="Mark reviewed"
                        onClick={() => setRows(rows.with(i, { ...r, review: false }))}
                      >
                        <Check size={14} />
                        Review
                      </button>
                    )}
                  </label>
                ),
            )}
          </div>
        ))}
      </div>
      <div className="between">
        <p>Leave a meal blank if it isn’t served.</p>
        <button className="primary" disabled={busy || !!flagged} onClick={commit}>
          Save &amp; plan
        </button>
      </div>
    </section>
  )
}
