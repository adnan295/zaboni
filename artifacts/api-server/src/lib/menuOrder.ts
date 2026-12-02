// The order a restaurant's menu reaches the app in. The app shows the sections
// in the order their first item arrives, so drinks go last: people pick the
// food first. Everything else keeps the order it has today.

const DRINK_SECTION = /مشروب|عصائر|عصير|ميلك|milk|كوكتيل|قهوة|coffee|drinks|موهيتو|فراب|كابتشينو|لاتيه|شاي|سيروب|العبوات/i;

export function isDrinkSection(categoryAr: string | null | undefined): boolean {
  return DRINK_SECTION.test(categoryAr ?? "");
}

/** Same items, drink sections moved to the end; the rest in their current order. */
export function drinksLast<T extends { categoryAr?: string | null }>(items: T[]): T[] {
  return [...items.filter((i) => !isDrinkSection(i.categoryAr)), ...items.filter((i) => isDrinkSection(i.categoryAr))];
}
