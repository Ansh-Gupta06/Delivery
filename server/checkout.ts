import { z } from "zod"
import {
  cartLimit,
  paise,
  shortText,
  type Cart,
  type CartRequest,
  type CartResponse,
} from "../shared/model.js"
import { randomId } from "./auth.js"
import { Problem, unavailable } from "./errors.js"
import type { Call } from "./mcp.js"
import type { Listing } from "./swiggy.js"

export class Basket {
  listings = new Map<string, Listing>()
  quote?: { key: string; expires: number; fingerprint: string }
  selected?: Listing
  coupons = new Set<string>()
  constructor(readonly submitted = new Set<string>()) {}
}

const currency = z
  .number()
  .nonnegative()
  .transform((v) => paise(String(v)))
  .pipe(z.int().nonnegative())
const choice = z.object({ name: z.string(), quantity: z.int().optional() })
const line = z.object({
  menu_item_id: shortText,
  name: shortText,
  quantity: z.int().positive(),
  in_stock: z.boolean().optional(),
  addons: z.array(choice).nullish(),
  variants: z.array(choice).nullish(),
})
const cartData = z.object({
  addressId: shortText,
  availablePaymentMethods: z.array(z.string()).nullish(),
  paymentOptions: z
    .object({
      allMethods: z.array(
        z.object({ groupName: z.string().optional(), enabled: z.boolean().optional() }),
      ),
    })
    .nullish(),
  data: z
    .object({
      cart_id: z.string().optional(),
      items: z.array(line).optional(),
      item_count: z.int().optional(),
      restaurant: z.object({ name: z.string().optional(), id: z.string().optional() }).nullish(),
      pricing: z
        .object({
          item_total: currency,
          taxes_and_charges: currency,
          delivery_charge: currency,
          to_pay: currency,
        })
        .optional(),
      offers: z
        .object({ coupon_discount: currency.optional(), coupon_applied: z.string().nullish() })
        .optional(),
    })
    .nullish(),
})

async function inspect(call: Call, basket: Basket, addressId: string) {
  const response = cartData.parse(await call("get_food_cart", { addressId }))
  if (response.addressId !== addressId) unavailable()
  const { data } = response
  const rows = data?.items ?? []
  if (!rows.length) {
    if (data?.item_count || data?.pricing?.to_pay) unavailable()
    return
  }
  const price = data?.pricing
  if (!price || !data) unavailable()
  const items = rows.map((row) => ({
    id: row.menu_item_id,
    name: row.name,
    quantity: row.quantity,
    details: [...(row.variants ?? []), ...(row.addons ?? [])].map(
      (v) => v.name + (v.quantity ? " × " + v.quantity : ""),
    ),
  }))
  const selection = basket.selected
  const cashMethod = response.paymentOptions?.allMethods.find((m) => m.groupName === "Cash")
  const cash = cashMethod?.enabled ?? response.availablePaymentMethods?.includes("Cash")
  const match =
    selection &&
    items.length === 1 &&
    items[0]?.id === selection.itemId &&
    items[0].quantity === 1 &&
    !items[0].details.length &&
    items[0].name === selection.name &&
    (!data.restaurant?.id || data.restaurant.id === selection.restaurantId)
  const cart: Cart = {
    items,
    restaurant: data.restaurant?.name ?? (match ? selection.restaurant : undefined),
    subtotal: price.item_total,
    delivery: price.delivery_charge,
    taxes: price.taxes_and_charges,
    discount: data.offers?.coupon_discount ?? 0,
    total: price.to_pay,
  }
  if (cart.total > cartLimit) cart.blocked = "This cart exceeds the ₹1,000 Builders Club limit."
  else if (!match)
    cart.blocked = "Only a single meal added through this planner can be ordered here."
  else if (!cart.total || rows.some((r) => r.in_stock === false))
    cart.blocked = "This cart is unavailable."
  else if (!cash) cart.blocked = "Cash on delivery is unavailable for this cart."
  const fingerprint = JSON.stringify([
    addressId,
    data.cart_id,
    data.restaurant?.id,
    data.offers?.coupon_applied,
    cart,
  ])
  return { cart, fingerprint }
}

const couponResponse = z.object({
  coupon_sections: z.array(
    z.object({
      coupons: z.array(z.object({ id: shortText.optional(), applicable: z.boolean().optional() })),
    }),
  ),
})
const placed = z.object({ normalizedStatus: z.literal("success"), orderId: shortText })
export async function checkout(
  call: Call,
  basket: Basket,
  addressId: string,
  req: CartRequest,
  verify: (listing: Listing) => Promise<boolean>,
): Promise<CartResponse> {
  const issueQuote = (view: Awaited<ReturnType<typeof inspect>>) => {
    basket.quote = undefined
    if (!view) return {}
    if (!view.cart.blocked) {
      const key = randomId()
      basket.quote = { key, fingerprint: view.fingerprint, expires: Date.now() + 120000 }
      view.cart.quote = key
    }
    return { cart: view.cart }
  }
  const show = async () => issueQuote(await inspect(call, basket, addressId))
  switch (req.action) {
    case "get":
      return show()
    case "clear": {
      basket.quote = undefined
      await call("flush_food_cart", {})
      basket.selected = undefined
      basket.coupons.clear()
      return show()
    }
    case "add": {
      const selected = basket.listings.get(req.id)
      if (!selected || !(await verify(selected)))
        throw new Problem(409, "The item changed or needs customisation. Refresh the menu.")
      const existing = await inspect(call, basket, addressId)
      if (existing) return issueQuote(existing)
      basket.quote = undefined
      basket.coupons.clear()
      basket.selected = selected
      await call("update_food_cart", {
        addressId,
        restaurantId: selected.restaurantId,
        restaurantName: selected.restaurant,
        cartItems: [{ menu_item_id: selected.itemId, quantity: 1 }],
      })
      return show()
    }
    case "coupons": {
      if (!basket.selected) throw new Problem(409, "Add a meal first.")
      const data = couponResponse.parse(
        await call("fetch_food_coupons", { addressId, restaurantId: basket.selected.restaurantId }),
      )
      basket.coupons = new Set(
        data.coupon_sections.flatMap((section) =>
          section.coupons.flatMap((c) => (c.applicable && c.id ? [c.id] : [])),
        ),
      )
      return { coupons: [...basket.coupons] }
    }
    case "apply": {
      if (!basket.coupons.has(req.code)) throw new Problem(409, "Refresh the available coupons.")
      basket.quote = undefined
      await call("apply_food_coupon", { addressId, couponCode: req.code })
      return show()
    }
    case "order": {
      const quote = basket.quote
      basket.quote = undefined
      if (
        req.confirmed !== true ||
        !quote ||
        quote.key !== req.quote ||
        quote.expires <= Date.now() ||
        basket.submitted.has(req.slot)
      ) {
        throw new Problem(409, "Confirmation expired or already used. Check your Swiggy orders.")
      }
      const view = await inspect(call, basket, addressId)
      if (
        !view ||
        view.cart.blocked ||
        view.cart.total > cartLimit ||
        view.cart.total !== req.total ||
        view.fingerprint !== quote.fingerprint ||
        quote.expires <= Date.now()
      )
        throw new Problem(409, "The cart changed. Refresh it and confirm the new total.")
      basket.submitted.add(req.slot)
      try {
        const result = placed.parse(
          await call("place_food_order", { addressId, paymentMethod: "Cash" }),
        )
        basket.selected = undefined
        return { orderId: result.orderId, total: view.cart.total }
      } catch {
        throw new Problem(
          502,
          "Order status uncertain. Check your orders in Swiggy before taking any further action.",
        )
      }
    }
  }
}
