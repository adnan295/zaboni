import React, { useMemo, useState } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { MaterialIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useTranslation } from "react-i18next";
import { useGetRestaurantMenu } from "@workspace/api-client-react";
import { default as Text } from "@/components/AppText";
import type { OptionGroup } from "@/components/ItemNoteModal";
import { useColors } from "@/hooks/useColors";
import { useCart } from "@/context/CartContext";
import { buildImageUrl } from "@/lib/apiConfig";
import { pickUpsell, upsellPrice, type UpsellMenuItem } from "@/utils/upsell";

const ADDED_GREEN = "#15803D";

export type UpsellItem = UpsellMenuItem & { image?: string | null; descriptionAr?: string | null; optionGroups?: OptionGroup[] };

interface Props {
  restaurantId: string;
  restaurantName: string;
  /** An item with choices (size, flavour…) opens the usual sheet instead of a blind add. */
  onNeedsOptions: (item: UpsellItem, price: number, originalPrice?: number) => void;
}

/**
 * «بتحب تضيف معها؟» on «راجع طلبك»: drinks and fries from the same restaurant,
 * one tap each. Shows nothing when the restaurant has none (utils/upsell.ts).
 */
export default function CartUpsell({ restaurantId, restaurantName, onNeedsOptions }: Props) {
  const colors = useColors();
  const { t } = useTranslation();
  const cart = useCart();
  const { data: menuData } = useGetRestaurantMenu(restaurantId);
  // Added from this row: they stay in it, marked, so the row does not jump under the finger.
  const [addedHere, setAddedHere] = useState<string[]>([]);

  const menu = (menuData ?? []) as UpsellItem[];
  const inCart = useMemo(() => new Set(cart.entries.map((e) => e.menuItemId)), [cart.entries]);
  const picks = useMemo(() => {
    const hidden = new Set([...inCart].filter((id) => !addedHere.includes(id)));
    return pickUpsell(menu, hidden) as UpsellItem[];
  }, [menu, inCart, addedHere]);

  if (picks.length === 0) return null;

  const add = (item: UpsellItem) => {
    const price = upsellPrice(item);
    const originalPrice = price !== item.price ? item.price : undefined;
    if ((item.optionGroups ?? []).some((g) => g.options.length > 0)) {
      onNeedsOptions(item, price, originalPrice);
      return;
    }
    cart.addItem(restaurantId, restaurantName, { menuItemId: item.id, nameAr: item.nameAr, price, originalPrice });
    setAddedHere((a) => (a.includes(item.id) ? a : [...a, item.id]));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card }]} accessibilityLabel={t("orderRequest.upsellTitle")}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.foreground }]}>{t("orderRequest.upsellTitle")}</Text>
        <Text style={[styles.from, { color: colors.mutedForeground }]} numberOfLines={1}>
          {t("orderRequest.upsellFrom", { restaurant: restaurantName })}
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {picks.map((item) => {
          const added = inCart.has(item.id);
          const image = buildImageUrl(item.image);
          return (
            <TouchableOpacity
              key={item.id}
              style={[styles.tile, { borderColor: added ? ADDED_GREEN : colors.border, borderWidth: added ? 2 : 1 }]}
              onPress={added ? undefined : () => add(item)}
              disabled={added}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={added ? `${item.nameAr}، ${t("orderRequest.upsellAdded")}` : t("orderRequest.upsellAdd", { item: item.nameAr })}
            >
              <View style={[styles.thumb, { backgroundColor: colors.secondary }]}>
                {image ? <Image source={{ uri: image }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
              </View>
              <View style={[styles.badge, { backgroundColor: added ? ADDED_GREEN : colors.primary }]}>
                <MaterialIcons name={added ? "check" : "add"} size={18} color="#fff" />
              </View>
              <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>{item.nameAr}</Text>
              {added ? (
                <Text style={[styles.price, { color: ADDED_GREEN, fontWeight: "700" }]}>{t("orderRequest.upsellAdded")}</Text>
              ) : (
                <Text style={[styles.price, { color: colors.mutedForeground }]}>{upsellPrice(item).toLocaleString()} ل.س</Text>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    paddingTop: 12,
    paddingBottom: 14,
    marginBottom: 12,
    gap: 10,
    shadowColor: "#111827",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 16, gap: 8 },
  title: { fontSize: 16, fontWeight: "700" },
  from: { fontSize: 12, flexShrink: 1 },
  row: { paddingHorizontal: 16, gap: 10 },
  tile: { width: 104, borderRadius: 14, padding: 8, gap: 6 },
  thumb: { height: 64, borderRadius: 10, overflow: "hidden" },
  badge: {
    position: "absolute",
    top: 46,
    left: 6,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  name: { fontSize: 13, fontWeight: "700", lineHeight: 17 },
  price: { fontSize: 13 },
});
