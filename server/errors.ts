export class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
export function reconnect(): never {
  throw new Problem(401, "Your Swiggy session expired. Reconnect to continue.")
}
export function unavailable(): never {
  throw new Problem(
    502,
    "Swiggy could not complete the request. Check the app before trying again.",
  )
}
