// «بتحب تضيف معها؟»: what the cart suggests from the same restaurant's menu.
// Drinks and fries only, the things people forget. A cola-type drink first, then
// a fries item, then the other drinks, mixed so the row is not all cans.

export interface UpsellMenuItem {
  id: string;
  nameAr: string;
  categoryAr?: string | null;
  subcategoryAr?: string | null;
  price: number;
  isAvailable?: boolean | null;
  isDeal?: boolean | null;
  dealPrice?: number | null;
}

const DRINK_CATEGORY = /مشروب|عصائر|عصير|ميلك|milk|كوكتيل|قهوة|coffee|drinks|موهيتو|فراب|كابتشينو|لاتيه|شاي|سيروب|العبوات/i;
const DRINK_NAME = /^(كولا|بيبسي|ببسي|بيسي|سفن|ميرندا|ميراندا|ماء|مياه|مي |عيران|لبن عيران|لبن|كينزا|كنزا|عصير|كوكا|فانتا|سبرايت|ليموناضة)/;
const SOFT_DRINK = /كولا|بيبسي|ببسي|بيسي|كينزا|كنزا|كوكا/;
const FRIES = /بطاطا|بطاطس|فرايز|fries/i;
// A fries line that is really a meal or a sandwich with something else in it.
const NOT_JUST_FRIES = /وجب|بروستد|فروج|برغر|شاورما|كريسبي|زنجر|تشكن|دجاج|شيش|طاووق|عرض|سندويش|ساندويش|تاكو/;

export type UpsellKind = "drink" | "fries";

export function upsellKind(item: UpsellMenuItem): UpsellKind | null {
  const name = (item.nameAr ?? "").trim();
  const cat = `${item.categoryAr ?? ""} ${item.subcategoryAr ?? ""}`;
  if (DRINK_CATEGORY.test(cat) || DRINK_NAME.test(name)) return "drink";
  if (FRIES.test(name) && !NOT_JUST_FRIES.test(name)) return "fries";
  return null;
}

/** The price the cart charges: the deal price while the item is on a deal. */
export function upsellPrice(item: UpsellMenuItem): number {
  return item.isDeal && item.dealPrice ? item.dealPrice : item.price;
}

/**
 * Up to `max` items to suggest: available, priced, not in the cart already.
 * Empty when the restaurant has no drinks or fries (the row then does not show).
 */
export function pickUpsell(menu: UpsellMenuItem[], inCart: Set<string>, max = 6): UpsellMenuItem[] {
  const usable = menu.filter((i) => i.isAvailable !== false && upsellPrice(i) > 0 && !inCart.has(i.id));
  const drinks = usable
    .filter((i) => upsellKind(i) === "drink")
    .sort((a, b) => Number(SOFT_DRINK.test(b.nameAr)) - Number(SOFT_DRINK.test(a.nameAr)) || upsellPrice(a) - upsellPrice(b));
  const fries = usable.filter((i) => upsellKind(i) === "fries").sort((a, b) => upsellPrice(a) - upsellPrice(b));
  const out: UpsellMenuItem[] = [];
  // cola, fries, drink, drink, fries, drink…
  const pattern: UpsellKind[] = ["drink", "fries", "drink", "drink", "fries", "drink"];
  let d = 0;
  let f = 0;
  for (let i = 0; out.length < max && (d < drinks.length || f < fries.length); i++) {
    const want = pattern[i % pattern.length];
    if (want === "drink" && d < drinks.length) out.push(drinks[d++]);
    else if (want === "fries" && f < fries.length) out.push(fries[f++]);
    else if (d < drinks.length) out.push(drinks[d++]);
    else out.push(fries[f++]);
  }
  return out;
}
