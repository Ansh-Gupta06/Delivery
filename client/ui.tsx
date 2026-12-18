import { useEffect, useRef, type ReactNode } from "react"
import { Clock3, Utensils, X } from "lucide-react"
import { hours, type MealOption, type MessMeal } from "../shared/model.js"
import { campusTime, type Occasion } from "../shared/planner.js"

export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close()
      }}
    >
      <div className="dialog-body">
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close} disabled={busy}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function ErrorText({ text }: { text?: string }) {
  return text ? (
    <p role="alert" className="error">
      {text}
    </p>
  ) : null
}

export function dayName(date: string, now: Date) {
  const today = campusTime(now).date
  if (today === date) return "Today"
  if (Date.parse(date) - Date.parse(today) === 86400000) return "Tomorrow"
  return formatDate(date, { day: "numeric", month: "short", weekday: "short" })
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Date(date + "T00:00:00Z").toLocaleDateString("en-IN", { ...options, timeZone: "UTC" })
}

export function mealTime(meal: MessMeal["meal"], before = 0) {
  const hour = hours[meal] - before
  return (hour % 12 || 12) + ":00 " + (hour >= 12 ? "PM" : "AM")
}

export function priority(o: Occasion) {
  return ["", "Low", "Medium", "High"][o.priority] + " priority"
}

export function Photo({ item }: { item: MealOption }) {
  return (
    <div className="photo">
      <Utensils size={36} />
      {item.image && (
        <img
          src={item.image}
          alt={item.name}
          onError={(e) => {
            e.currentTarget.hidden = true
          }}
        />
      )}
      {item.eta && (
        <span className="eta">
          <Clock3 size={14} />
          {item.eta} min
        </span>
      )}
    </div>
  )
}
export function Veg({ item }: { item: MealOption }) {
  if (item.veg === undefined) return null
  return (
    <span
      className={"veg" + (item.veg ? "" : " non")}
      aria-label={item.veg ? "Vegetarian" : "Non-vegetarian"}
      role="img"
    />
  )
}
