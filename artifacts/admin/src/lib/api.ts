const API_BASE = "/api";

export function getAdminToken(): string | null {
  return localStorage.getItem("marsool_admin_token");
}

export function setAdminToken(token: string): void {
  localStorage.setItem("marsool_admin_token", token);
}

export function clearAdminToken(): void {
  localStorage.removeItem("marsool_admin_token");
}

export type PaymentInfo = {
  accountImage: string | null;
  qrImage: string | null;
};

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getAdminToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error ?? res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export type Stats = {
  restaurants: number;
  orders: number;
  todayOrders: number;
  yesterdayOrders: number;
  users: number;
  couriers: number;
  menuItems: number;
  ordersByStatus: Array<{ status: string; count: number }>;
  recentOrders: (Order & { customerName: string | null })[];
};

export type DailyChart = { date: string; count: number };
export type HourlyChart = { hour: number; count: number };

export type Restaurant = {
  id: string;
  name: string;
  nameAr: string;
  category: string;
  categoryAr: string;
  rating: number;
  reviewCount: number;
  deliveryTime: string;
  deliveryFee: number;
  minOrder: number;
  image: string;
  tags: string[];
  isOpen: boolean;
  isLogo: boolean;
  offersEnabled?: boolean;
  discount: string | null;
  lat?: number | null;
  lon?: number | null;
  phone?: string | null;
  ordersCount?: number;
  avgCourierRating?: number | null;
  sortOrder?: number | null;
  zoneId?: string | null;
};

export type MenuItem = {
  id: string;
  restaurantId: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  price: number;
  image: string;
  category: string;
  categoryAr: string;
  subcategory?: string | null;
  subcategoryAr?: string | null;
  isPopular: boolean;
  isDeal?: boolean;
  dealPrice?: number | null;
  dealDiscountPercent?: number | null;
  dealExpiresAt?: string | null;
};

export type Order = {
  id: string;
  userId: string;
  orderText: string;
  restaurantName: string;
  status: string;
  courierName: string;
  courierPhone: string;
  courierRating: number;
  courierId: string;
  address: string;
  paymentMethod: string;
  estimatedMinutes: number;
  createdAt: string;
  updatedAt: string;
  customerName?: string | null;
  customerPhone?: string | null;
  orderType?: string | null;
  placeName?: string | null;
  /** The customer's note on the order («ملاحظة للمطعم»). */
  restaurantNote?: string | null;
  timing?: OrderTiming | null;
};

export type OrderTiming = {
  acceptedAt: string | null; pickedUpAt: string | null; deliveredAt: string | null;
  /** Placed → accepted. */
  waitMinutes: number | null;
  /** Accepted → collected. */
  pickupMinutes: number | null;
  /** Accepted → delivered. */
  deliveryMinutes: number | null;
  /** Placed → delivered. */
  totalMinutes: number | null;
};

export type SpeedVerdict = "fast" | "normal" | "slow" | "few_orders";
export type RestaurantSpeedRow = {
  name: string; orders: number; avgPickupMinutes: number | null; avgTotalMinutes: number | null;
  slowestPickupMinutes: number | null; verdict: SpeedVerdict;
};
export type CourierSpeedRow = {
  id: string; name: string; phone: string; deliveries: number; avgRideMinutes: number | null;
  avgPickupMinutes: number | null; avgDeliveryMinutes: number | null; slowestDeliveryMinutes: number | null;
  avgKm: number | null; minutesPerKm: number | null; judgedBy: "pace" | "ride_time"; verdict: SpeedVerdict;
};
export type SpeedReport = {
  days: number; orders: number;
  overall: { avgWaitMinutes: number | null; avgPickupMinutes: number | null; avgRideMinutes: number | null; avgDeliveryMinutes: number | null; avgTotalMinutes: number | null; avgKm: number | null; minutesPerKm: number | null;
    /** Older servers omit these three. */
    onTimePercent?: number | null; promisedOrders?: number; avgLateMinutes?: number | null };
  restaurants: RestaurantSpeedRow[]; couriers: CourierSpeedRow[];
};

export type OrdersPage = {
  data: Order[];
  total: number;
  page: number;
  limit: number;
};

export type User = {
  id: string;
  phone: string;
  name: string;
  role: "customer" | "courier";
  avatarUrl?: string | null;
  createdAt: string;
  orderCount: number;
  loyaltyPoints: number;
  isSubscribed: boolean;
  lastOrderAt: string | null;
  isBlocked: boolean;
};

export type UserDetailOrder = {
  id: string;
  restaurantName: string;
  status: string;
  createdAt: string;
  totalPrice: number | null;
  deliveryFee: number | null;
  orderText: string;
};

export type UserDetailTransaction = {
  id: string;
  type: string;
  points: number;
  description: string;
  createdAt: string;
};

export type UserDetailAchievement = {
  achievementKey: string;
  earnedAt: string;
  titleAr: string | null;
  icon: string | null;
};

export type UserDetail = {
  currentPoints: number;
  orders: UserDetailOrder[];
  loyaltyTransactions: UserDetailTransaction[];
  achievements: UserDetailAchievement[];
  subscription: {
    id: string;
    startsAt: string;
    endsAt: string;
    isActive: boolean;
    pricePaid: number;
  } | null;
};

export type Courier = {
  id: string;
  name: string;
  phone: string;
  avatarUrl?: string | null;
  zoneId?: string | null;
  createdAt: string;
  deliveredCount: number;
  totalAssigned: number;
  avgRating: number | null;
  lastDelivery: string | null;
};

export type SupportMessage = {
  id: string;
  userId: string;
  ticketId: string | null;
  text: string;
  senderRole: "customer" | "support";
  isRead: boolean;
  createdAt: string;
};

export type SupportConversation = {
  userId: string;
  userName: string | null;
  userPhone: string | null;
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
  totalCount: number;
};

export type SupportThread = {
  user: { name: string | null; phone: string | null };
  messages: SupportMessage[];
};

export type SupportTicketCategory = "order_delayed" | "wrong_items" | "damaged" | "payment" | "other";
export type SupportTicketStatus = "open" | "resolved";

export type AdminTicket = {
  id: string;
  userId: string;
  userName: string | null;
  userPhone: string | null;
  orderId: string | null;
  orderRef: string | null;
  category: SupportTicketCategory;
  status: SupportTicketStatus;
  createdAt: string;
  resolvedAt: string | null;
  unreadCount: number;
  lastMessage: string | null;
  lastMessageAt: string | null;
};

export type AdminTicketOrder = {
  id: string;
  restaurantName: string;
  status: string;
  totalPrice: number | null;
  deliveryFee: number;
  createdAt: string;
  estimatedMinutes: number;
};

export type AdminTicketDetail = {
  ticket: AdminTicket & { order: AdminTicketOrder | null };
  messages: SupportMessage[];
};

export type ChatSummary = {
  orderId: string;
  orderText: string;
  status: string;
  orderCreatedAt: string;
  customerName: string | null;
  customerPhone: string | null;
  courierName: string | null;
  courierPhone: string | null;
  messageCount: number;
  lastMessageAt: string;
  lastMessageText: string | null;
};

export type ChatMessage = {
  id: string;
  senderId: string;
  senderRole: "customer" | "courier";
  text: string;
  createdAt: string;
};

export type ChatThread = {
  order: {
    id: string;
    orderText: string;
    status: string;
    createdAt: string;
  };
  messages: ChatMessage[];
};

export type ActiveOrderLocation = {
  id: string;
  status: string;
  orderText: string;
  restaurantName: string;
  address: string;
  destinationLat: number | null;
  destinationLon: number | null;
  updatedAt: string;
  customerName: string | null;
  customerPhone: string | null;
  courierName: string | null;
  courierPhone: string | null;
  restaurantLat: number | null;
  restaurantLon: number | null;
};

export type CourierLocation = {
  id: string;
  name: string;
  phone: string;
  isOnline: boolean;
  lat: number;
  lon: number;
  locationUpdatedAt: string | null;
  todayDeliveries: number;
  currentOrder: {
    id: string;
    status: string;
    orderText: string;
    restaurantName: string;
    address: string;
    customerName: string | null;
  } | null;
};

export type Rating = {
  id: string;
  orderId: string;
  userId: string;
  courierId: string;
  restaurantId: string | null;
  restaurantStars: number;
  courierStars: number;
  comment: string;
  restaurantName: string;
  createdAt: string;
  userName: string | null;
  userPhone: string | null;
  courierName: string | null;
  courierPhone: string | null;
};

export type RatingsPage = {
  ratings: Rating[];
  total: number;
  avgRestaurantStars: number | null;
  avgCourierStars: number | null;
};

export type RestaurantPerformance = {
  id: string;
  nameAr: string;
  name: string;
  image: string;
  totalOrders: number;
  cancelledOrders: number;
  cancellationRate: number;
  avgDeliveryMinutes: number | null;
  avgRating: number | null;
  ratingCount: number;
};

export type RestaurantHour = {
  id: string;
  restaurantId: string;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
};

export type NotificationLog = {
  id: string;
  title: string;
  body: string;
  target: "all" | "customers" | "couriers" | "targeted";
  sentCount: number;
  failedCount: number;
  createdAt: string;
};

export type SendToUserResult = {
  success: boolean;
  sentCount: number;
  failedCount: number;
  userId: string;
  userName: string;
};

export type UserLookupResult = {
  id: string;
  name: string;
  phone: string;
  role: "customer" | "courier";
  hasPushToken: boolean;
}[];

export type BroadcastResult = {
  success: boolean;
  sentCount: number;
  failedCount: number;
  total: number;
};

export type FinancialReport = {
  summary: {
    totalOrders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    totalDeliveryFees: number;
    subscriptionRevenue: number;
    paidSubscriptions: number;
    waivedSubscriptions: number;
    pendingSubscriptions: number;
  };
  byRestaurant: {
    restaurantName: string;
    totalOrders: number;
    deliveredOrders: number;
    revenue: number;
  }[];
  revenueSeries: {
    date: string;
    revenue: number;
    orders: number;
  }[];
  groupBy: "day" | "week";
  days: number;
};

export type DeliveryZone = {
  id: string;
  label: string | null;
  fromKm: number;
  toKm: number;
  fee: number;
  isActive: boolean;
  createdAt: string;
};

export type WorkZone = {
  id: string;
  name: string;
  nameAr: string;
  city: string;
  isActive: boolean;
  createdAt: string;
};

export type CoverageArea = {
  id: string;
  name: string;
  points: [number, number][];
  isActive: boolean;
  createdAt: string;
};

export type PromoBanner = {
  id: string;
  image: string;
  restaurantId: string | null;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  iconName: string;
  bgColor: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type RestaurantCategory = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  iconName: string;
  imageUrl?: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PromoCode = {
  id: string;
  code: string;
  type: "percent" | "fixed";
  value: number;
  maxUses: number | null;
  maxUsesPerUser: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  usesCount?: number;
  // discount engine
  appliesTo: "delivery" | "food" | "order";
  maxDiscount: number | null;
  minOrderValue: number | null;
  startsAt: string | null;
  firstOrderOnly: boolean;
  audience: "all" | "specific" | "new" | "inactive";
  inactiveDays: number | null;
  autoApply: boolean;
  titleAr: string;
  targetPhones?: string[];
};

export type PromoUse = {
  userId: string;
  orderId: string;
  discountAmount: number;
  usedAt: string;
  userName: string | null;
  userPhone: string | null;
};

export const ORDER_STATUSES = [
  "searching",
  "accepted",
  "picked_up",
  "on_way",
  "delivered",
  "cancelled",
] as const;

export type SubscriptionPeriod = "weekly" | "monthly" | "yearly";

export type CourierSubRow = {
  courierId: string;
  name: string;
  phone: string;
  vehicleType: "bicycle" | "motorcycle" | "car";
  subscriptionId: string | null;
  isActive: boolean;
  status: "paid" | "waived" | "pending";
  planName: string | null;
  planPeriod: SubscriptionPeriod | null;
  amount: number;
  gifted: boolean;
  startsAt: string | null;
  endsAt: string | null;
  daysLeft: number | null;
  note: string | null;
};

export type CourierSubRecord = {
  id: string;
  courierId: string;
  planId: string;
  planName: string;
  planPeriod: SubscriptionPeriod;
  startsAt: string;
  endsAt: string;
  amount: number;
  status: "paid" | "waived" | "pending";
  isActive: boolean;
  gifted: boolean;
  createdByAdmin: boolean;
  note: string | null;
  createdAt: string;
};

export type CourierSubPlan = {
  id: string;
  name: string;
  period: SubscriptionPeriod;
  price: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type SystemSettings = Record<string, string>;

export type CourierApplicationItem = {
  id: string;
  userId: string;
  status: "pending" | "approved" | "rejected";
  fullName: string;
  vehicleType: "motorcycle" | "car" | "bicycle";
  vehiclePlate: string;
  idNumber: string;
  notes: string;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  phone: string | null;
  userName: string | null;
  zoneId: string | null;
};

export interface StampProgram {
  restaurantId: string; enabled: boolean; goal: number; minOrder: number; rewardType: "amount" | "item";
  rewardAmount: number; rewardItemId: string | null; rewardItemName: string | null; couponDays: number; monthlyCap: number | null;
}
export type StampProgramInput = Omit<StampProgram, "restaurantId" | "rewardItemName">;
export interface StampRestaurantRow {
  restaurantId: string; restaurantName: string; program: StampProgram | null;
  stats: { collecting: number; couponsIssued: number; couponsUsed: number; discountGiven: number; couponsThisMonth: number; stampedOrders: number };
}
export interface CallLine { id: string; label: string; phone: string; enabled: boolean; lastSeenAt: string | null; online: boolean }
export interface CallLogRow {
  id: string; lineId: string; orderId: string | null; callerRole: string | null; callerName: string | null;
  targetName: string | null; status: string; reason: string | null; createdAt: string; talkSeconds: number | null;
}
export interface CallBridgeState { enabled: boolean; masking: boolean; lines: CallLine[]; calls: CallLogRow[] }


// «التشغيل المباشر» (api-server lib/opsLive).
export type LiveOrder = {
  id: string; orderText: string; restaurantName: string; restaurantNote: string | null; restaurantPhone: string | null;
  address: string; orderType: string; placeName: string | null; total: number | null; createdAt: string; ageMinutes: number;
  prepStartedAt: string | null; adminOrderedAt: string | null; customerName: string | null; customerPhone: string | null;
  status: string; courierId: string | null; courierName: string | null; courierPhone: string | null; statusSince: string;
};
export type LiveCourier = {
  id: string; name: string; phone: string; activeOrders: number; todayDeliveries: number;
  /** Minutes since the app last talked to us; null = never. */
  quietMinutes: number | null;
  /** «لسا شغّال؟» sent, not answered yet. */
  asked: boolean;
  /** New-order pushes since we last heard from them. */
  missedOffers: number;
};
export type PresenceCheck = { enabled: boolean; askAfterMinutes: number; answerWithinMinutes: number };
export type OpsLive = {
  needsCall: LiveOrder[]; searching: LiveOrder[]; moving: LiveOrder[];
  freeCouriers: LiveCourier[]; busyCouriers: LiveCourier[]; quietCouriers: LiveCourier[];
  counts: { needsCall: number; searching: number; moving: number; freeCouriers: number; onlineCouriers: number; quietCouriers: number };
  alertMinutes: number;
};
export type OrderDetail = LiveOrder & {
  deliveryFee: number; paymentMethod: string; estimatedMinutes: number; cancelReason: string | null; promisedBy: string | null;
  history: { status: string; note: string | null; at: string }[]; chatMessages: number;
};

// «غرفة البيانات» (api-server lib/ownerInsights). The owner password travels in
// its own header and lives only in sessionStorage, so closing the tab locks it.
const OWNER_KEY = "zaboni_owner_password";
export function getOwnerPassword(): string | null {
  try { return sessionStorage.getItem(OWNER_KEY); } catch { return null; }
}
export function setOwnerPasswordSession(pw: string | null): void {
  try { if (pw) sessionStorage.setItem(OWNER_KEY, pw); else sessionStorage.removeItem(OWNER_KEY); } catch { /* private mode */ }
}
const ownerHeaders = (pw?: string | null): Record<string, string> => {
  const p = pw ?? getOwnerPassword();
  return p ? { "X-Owner-Password": p } : {};
};

export type OwnerLosses = { noCourier: number; tooSlow: number; changedMind: number; wrongOrder: number; foundElsewhere: number; admin: number; other: number };
export type OwnerPeriodNumbers = {
  funnel: { placed: number; accepted: number; pickedUp: number; delivered: number; cancelled: number; losses: OwnerLosses; courierDrops: number; adminTouched: number };
  money: { courierSubscriptions: number; customerSubscriptions: number; discounts: number; deliveryFees: number; revenuePerDelivered: number | null };
  supportTickets: number;
  oldAppOrders: number;
  directoryOrders: number;
};
export type OwnerCallout = { key: string; title: string; detail: string; score: number };
export type OwnerInsights = {
  days: 7 | 28 | 90;
  generatedAt: string;
  current: OwnerPeriodNumbers;
  previous: OwnerPeriodNumbers;
  weeks: { weeksAgo: number; orders: number; waitMinutes: number | null; pickupMinutes: number | null; rideMinutes: number | null; totalMinutes: number | null; onTimePercent: number | null }[];
  hours: { hour: number; orders: number; ordersPerDay: number; waitMinutes: number | null; noCourierCancels: number; activeCouriers: number | null }[];
  restaurants: { name: string; orders: number; deliveredPercent: number; pickupMinutes: number | null; stars: number | null; ratings: number; repeatPercent: number | null; flag: "strong" | "slow" | "low_rating" | "normal" }[];
  hiddenRestaurants: number;
  idleRestaurants: string[];
  couriers: { id: string; name: string; offers: number; accepted: number; acceptPercent: number | null; drops: number; delivered: number; onTimePercent: number | null; subscriptionEndsAt: string | null; flag: "strong" | "weak" | "normal" }[];
  customers: { newCustomers: number; returningCustomers: number; cohortSize: number; repeat30Percent: number | null; repeatAfterGoodPercent: number | null; repeatAfterLatePercent: number | null; repeatAfterCancelPercent: number | null; goodFirst: number; lateFirst: number; cancelledFirst: number };
  overallPickupMinutes: number | null;
  weak: OwnerCallout[];
  strong: OwnerCallout[];
};

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body: unknown) => apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) => apiFetch<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) => apiFetch<T>(path, { method: "PUT", body: JSON.stringify(body) }),
  del: (path: string) => apiFetch<void>(path, { method: "DELETE" }),

  async changeAdminPassword(currentPassword: string, newPassword: string): Promise<void> {
    const token = getAdminToken();
    const res = await fetch(`${API_BASE}/admin/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      throw new Error(body.message ?? body.error ?? "فشل تغيير كلمة السر");
    }
  },

  async verifyToken(token: string): Promise<boolean> {
    const res = await fetch(`${API_BASE}/admin/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  },

  getStats: () => apiFetch<Stats>("/admin/stats"),
  getDailyChart: (days?: number) =>
    apiFetch<DailyChart[]>(`/admin/charts/daily${days ? `?days=${days}` : ""}`),
  getHourlyChart: () => apiFetch<HourlyChart[]>("/admin/charts/hourly"),

  getRestaurants: () => apiFetch<Restaurant[]>("/admin/restaurants"),
  createRestaurant: (data: Partial<Restaurant>) =>
    apiFetch<Restaurant>("/admin/restaurants", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateRestaurant: (id: string, data: Partial<Restaurant>) =>
    apiFetch<Restaurant>(`/admin/restaurants/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteRestaurant: (id: string) =>
    apiFetch<void>(`/admin/restaurants/${id}`, { method: "DELETE" }),

  getMenu: (restaurantId: string) =>
    apiFetch<MenuItem[]>(`/admin/restaurants/${restaurantId}/menu`),
  createMenuItem: (restaurantId: string, data: Partial<MenuItem>) =>
    apiFetch<MenuItem>(`/admin/restaurants/${restaurantId}/menu`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateMenuItem: (restaurantId: string, itemId: string, data: Partial<MenuItem>) =>
    apiFetch<MenuItem>(`/admin/restaurants/${restaurantId}/menu/${itemId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteMenuItem: (restaurantId: string, itemId: string) =>
    apiFetch<void>(`/admin/restaurants/${restaurantId}/menu/${itemId}`, {
      method: "DELETE",
    }),

  getOrders: (page = 1, limit = 50, dateFrom?: string, dateTo?: string, orderId?: string, search?: string, status?: string) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (orderId) params.set("orderId", orderId);
    if (search) params.set("search", search);
    if (status && status !== "all") params.set("status", status);
    return apiFetch<OrdersPage>(`/admin/orders?${params.toString()}`);
  },
  getActiveOrders: () => apiFetch<Order[]>("/admin/orders/active"),
  updateOrderStatus: (id: string, status: string) =>
    apiFetch<Order>(`/admin/orders/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  getCouriers: () => apiFetch<Courier[]>("/admin/couriers"),
  getCourierLocations: () => apiFetch<CourierLocation[]>("/admin/couriers/locations"),
  getActiveOrderLocations: () => apiFetch<ActiveOrderLocation[]>("/admin/orders/active/locations"),

  getChats: (q?: string) => apiFetch<ChatSummary[]>(`/admin/chats${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  getChatThread: (orderId: string) => apiFetch<ChatThread>(`/admin/chats/${orderId}`),

  getSupportConversations: () => apiFetch<SupportConversation[]>("/admin/support/conversations"),
  getSupportThread: (userId: string) => apiFetch<SupportThread>(`/admin/support/conversations/${userId}`),
  sendSupportReply: (userId: string, text: string) =>
    apiFetch<SupportMessage>(`/admin/support/conversations/${userId}`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  getSupportUnreadCount: () => apiFetch<{ count: number }>("/admin/support/unread-count"),

  getAdminTickets: (filters?: { status?: string; category?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set("status", filters.status);
    if (filters?.category) params.set("category", filters.category);
    const qs = params.toString();
    return apiFetch<AdminTicket[]>(`/admin/support/tickets${qs ? `?${qs}` : ""}`);
  },
  getAdminTicket: (id: string) => apiFetch<AdminTicketDetail>(`/admin/support/tickets/${id}`),
  sendAdminTicketReply: (id: string, text: string) =>
    apiFetch<SupportMessage>(`/admin/support/tickets/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  resolveAdminTicket: (id: string) =>
    apiFetch<{ ok: boolean }>(`/admin/support/tickets/${id}/resolve`, { method: "PATCH" }),

  getUsers: () => apiFetch<User[]>("/admin/users"),
  getUserDetail: (id: string) => apiFetch<UserDetail>(`/admin/users/${id}/detail`),
  adjustUserPoints: (id: string, delta: number, note: string) =>
    apiFetch<{ ok: boolean; newPoints: number }>(`/admin/users/${id}/adjust-points`, {
      method: "POST",
      body: JSON.stringify({ delta, note }),
    }),
  blockUser: (id: string, block: boolean) =>
    apiFetch<{ ok: boolean; isBlocked: boolean }>(`/admin/users/${id}/block`, {
      method: "PATCH",
      body: JSON.stringify({ block }),
    }),
  updateUserRole: (id: string, role: "customer" | "courier") =>
    apiFetch<User>(`/admin/users/${id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),

  getRatings: (limit = 50, offset = 0) =>
    apiFetch<RatingsPage>(`/admin/ratings?limit=${limit}&offset=${offset}`),

  getPromos: () => apiFetch<PromoCode[]>("/admin/promos"),
  createPromo: (data: Partial<PromoCode> & { code: string; type: "percent" | "fixed"; value: number }) =>
    apiFetch<PromoCode>("/admin/promos", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updatePromo: (id: string, data: Partial<PromoCode>) =>
    apiFetch<PromoCode>(`/admin/promos/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deletePromo: (id: string) =>
    apiFetch<void>(`/admin/promos/${id}`, { method: "DELETE" }),
  getPromoUses: (id: string) =>
    apiFetch<PromoUse[]>(`/admin/promos/${id}/uses`),
  sendPromo: (id: string, data: { phones: string[]; message?: string }) =>
    apiFetch<{ sent: number; failed: number; failures: string[] }>(
      `/admin/promos/${id}/send`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  getCustomerPhones: (segment: "all" | "new" | "inactive", days?: number) =>
    apiFetch<{ phones: string[]; count: number }>(
      `/admin/customers/phones?segment=${segment}${days ? `&days=${days}` : ""}`,
    ),

  getRestaurantHours: (restaurantId: string) =>
    apiFetch<RestaurantHour[]>(`/admin/restaurants/${restaurantId}/hours`),
  updateRestaurantHours: (restaurantId: string, hours: Omit<RestaurantHour, "id" | "restaurantId">[]) =>
    apiFetch<RestaurantHour[]>(`/admin/restaurants/${restaurantId}/hours`, {
      method: "PUT",
      body: JSON.stringify(hours),
    }),

  broadcastNotification: (data: { title: string; body: string; target: "all" | "customers" | "couriers" }) =>
    apiFetch<BroadcastResult>("/admin/notifications/broadcast", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  lookupUser: (q: string) =>
    apiFetch<UserLookupResult>(`/admin/notifications/lookup-user?q=${encodeURIComponent(q)}`),
  sendNotificationToUser: (data: { phone: string; title: string; body: string }) =>
    apiFetch<SendToUserResult>("/admin/notifications/send-to-user", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  getNotificationHistory: () =>
    apiFetch<NotificationLog[]>("/admin/notifications/history"),

  getDeliveryZones: () => apiFetch<DeliveryZone[]>("/admin/delivery-zones"),
  createDeliveryZone: (data: Omit<DeliveryZone, "id" | "createdAt">) =>
    apiFetch<DeliveryZone>("/admin/delivery-zones", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateDeliveryZone: (id: string, data: Partial<Omit<DeliveryZone, "id" | "createdAt">>) =>
    apiFetch<DeliveryZone>(`/admin/delivery-zones/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteDeliveryZone: (id: string) =>
    apiFetch<void>(`/admin/delivery-zones/${id}`, { method: "DELETE" }),

  getCoverageAreas: () => apiFetch<CoverageArea[]>("/admin/coverage-areas"),
  createCoverageArea: (data: { name: string; points: [number, number][]; isActive?: boolean }) =>
    apiFetch<CoverageArea>("/admin/coverage-areas", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateCoverageArea: (
    id: string,
    data: Partial<{ name: string; points: [number, number][]; isActive: boolean }>,
  ) =>
    apiFetch<CoverageArea>(`/admin/coverage-areas/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteCoverageArea: (id: string) =>
    apiFetch<void>(`/admin/coverage-areas/${id}`, { method: "DELETE" }),

  getWorkZones: () => apiFetch<WorkZone[]>("/admin/work-zones"),
  createWorkZone: (data: Omit<WorkZone, "id" | "createdAt">) =>
    apiFetch<WorkZone>("/admin/work-zones", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateWorkZone: (id: string, data: Partial<Omit<WorkZone, "id" | "createdAt">>) =>
    apiFetch<WorkZone>(`/admin/work-zones/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteWorkZone: (id: string) =>
    apiFetch<void>(`/admin/work-zones/${id}`, { method: "DELETE" }),
  updateCourierZone: (id: string, zoneId: string | null) =>
    apiFetch<{ ok: boolean; zoneId: string | null }>(`/admin/couriers/${id}/zone`, {
      method: "PATCH",
      body: JSON.stringify({ zoneId }),
    }),

  getBanners: () => apiFetch<PromoBanner[]>("/admin/banners"),
  createBanner: (data: Omit<PromoBanner, "id" | "createdAt" | "updatedAt">) =>
    apiFetch<PromoBanner>("/admin/banners", { method: "POST", body: JSON.stringify(data) }),
  updateBanner: (id: string, data: Partial<Omit<PromoBanner, "id" | "createdAt" | "updatedAt">>) =>
    apiFetch<PromoBanner>(`/admin/banners/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteBanner: (id: string) =>
    apiFetch<void>(`/admin/banners/${id}`, { method: "DELETE" }),

  getAdminCategories: () => apiFetch<RestaurantCategory[]>("/admin/categories"),
  createCategory: (data: Omit<RestaurantCategory, "id" | "createdAt" | "updatedAt">) =>
    apiFetch<RestaurantCategory>("/admin/categories", { method: "POST", body: JSON.stringify(data) }),
  updateCategory: (id: string, data: Partial<Omit<RestaurantCategory, "id" | "createdAt" | "updatedAt">>) =>
    apiFetch<RestaurantCategory>(`/admin/categories/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteCategory: (id: string) =>
    apiFetch<void>(`/admin/categories/${id}`, { method: "DELETE" }),
  reorderCategories: (order: { id: string; sortOrder: number }[]) =>
    apiFetch<{ ok: boolean }>("/admin/categories/reorder", { method: "PUT", body: JSON.stringify({ order }) }),

  getRestaurantGlobalOrder: () =>
    apiFetch<{ id: string; nameAr: string; name: string; image: string; sortOrder: number | null }[]>(
      "/admin/restaurants/global-order"
    ),
  saveRestaurantGlobalOrder: (order: { restaurantId: string; sortOrder: number }[]) =>
    apiFetch<{ ok: boolean }>("/admin/restaurants/global-order", {
      method: "PUT",
      body: JSON.stringify({ order }),
    }),

  getRestaurantCategoryOrder: (categoryId: string) =>
    apiFetch<{ id: string; nameAr: string; name: string; image: string; sortOrder: number | null; categorySortOrder: number | null }[]>(
      `/admin/restaurants/category-order?categoryId=${encodeURIComponent(categoryId)}`
    ),
  saveRestaurantCategoryOrder: (
    categoryId: string,
    order: { restaurantId: string; sortOrder: number }[]
  ) =>
    apiFetch<{ ok: boolean }>("/admin/restaurants/category-order", {
      method: "PUT",
      body: JSON.stringify({ categoryId, order }),
    }),

  getCategoryExclusions: (categoryId: string) =>
    apiFetch<string[]>(`/admin/categories/${encodeURIComponent(categoryId)}/exclusions`),
  addCategoryExclusion: (categoryId: string, restaurantId: string) =>
    apiFetch<{ ok: boolean }>(`/admin/categories/${encodeURIComponent(categoryId)}/exclusions`, {
      method: "POST",
      body: JSON.stringify({ restaurantId }),
    }),
  removeCategoryExclusion: (categoryId: string, restaurantId: string) =>
    apiFetch<void>(`/admin/categories/${encodeURIComponent(categoryId)}/exclusions/${encodeURIComponent(restaurantId)}`, {
      method: "DELETE",
    }),

  getFinancialReport: (days?: number, groupBy?: 'day' | 'week') => {
    const params = new URLSearchParams();
    if (days) params.set('days', String(days));
    if (groupBy) params.set('groupBy', groupBy);
    const qs = params.toString();
    return apiFetch<FinancialReport>(`/admin/financial${qs ? `?${qs}` : ''}`);
  },

  getSettings: () => apiFetch<SystemSettings>("/admin/settings"),
  updateSettings: (data: Record<string, string>) =>
    apiFetch<{ ok: boolean }>("/admin/settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  getPaymentInfo: () => apiFetch<PaymentInfo>("/admin/settings").then(s => ({
    accountImage: (s as Record<string, string>)["payment_account_image"] ?? null,
    qrImage: (s as Record<string, string>)["payment_qr_image"] ?? null,
  })),
  updatePaymentInfo: (data: { accountImage: string | null; qrImage: string | null }) =>
    apiFetch<{ ok: boolean }>("/admin/settings", {
      method: "PUT",
      body: JSON.stringify({
        ...(data.accountImage !== null ? { payment_account_image: data.accountImage } : {}),
        ...(data.qrImage !== null ? { payment_qr_image: data.qrImage } : {}),
      }),
    }),

  getHomeFilters: () => apiFetch<HomeFilter[]>("/config/home-filters"),
  saveHomeFilters: (filters: HomeFilter[]) =>
    apiFetch<{ ok: boolean }>("/admin/settings/home-filters", {
      method: "PUT",
      body: JSON.stringify(filters),
    }),

  getTabBarConfig: () => apiFetch<TabBarItem[]>("/config/tab-bar"),
  getAvailableTabTypes: () => apiFetch<AvailableTabType[]>("/config/tab-bar/available-types"),
  saveTabBarConfig: (items: TabBarItem[]) =>
    apiFetch<{ ok: boolean }>("/admin/settings/tab-bar", {
      method: "PUT",
      body: JSON.stringify(items),
    }),

  getSmsStatus: () =>
    apiFetch<{ jwtConfigured: boolean; smsConfigured: boolean; smsMethod: string; smsUrl: string | null }>("/admin/sms/status"),
  testSms: (phone: string) =>
    apiFetch<{ ok: boolean; message: string }>("/admin/sms/test", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),

  testWebhook: (url: string) =>
    apiFetch<{ ok: boolean; message: string }>("/admin/webhook/test", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),

  getCourierSubscriptions: () => apiFetch<CourierSubRow[]>("/admin/courier-subscriptions"),
  createCourierSubscription: (data: {
    courierId: string;
    planId: string;
    gifted: boolean;
    note?: string | null;
  }) =>
    apiFetch<CourierSubRecord>("/admin/courier-subscriptions", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  extendCourierSubscription: (
    id: string,
    data: { days?: number; note?: string | null; status?: "paid" | "waived" | "pending" }
  ) =>
    apiFetch<CourierSubRecord>(`/admin/courier-subscriptions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  cancelCourierSubscription: (id: string) =>
    apiFetch<void>(`/admin/courier-subscriptions/${id}`, { method: "DELETE" }),
  getCourierSubscriptionHistory: (courierId: string) =>
    apiFetch<CourierSubRecord[]>(`/admin/subscriptions/history/${courierId}`),
  getCourierSubPlans: () => apiFetch<CourierSubPlan[]>("/admin/courier-subscription-plans"),
  createCourierSubPlan: (data: { name: string; period: SubscriptionPeriod; price: number; isActive?: boolean; sortOrder?: number }) =>
    apiFetch<CourierSubPlan>("/admin/courier-subscription-plans", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateCourierSubPlan: (
    id: string,
    data: Partial<{ name: string; period: SubscriptionPeriod; price: number; isActive: boolean; sortOrder: number }>
  ) =>
    apiFetch<CourierSubPlan>(`/admin/courier-subscription-plans/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteCourierSubPlan: (id: string) =>
    apiFetch<void>(`/admin/courier-subscription-plans/${id}`, { method: "DELETE" }),

  getCourierApplications: () =>
    apiFetch<CourierApplicationItem[]>("/admin/courier-applications"),
  approveCourierApplication: (id: string, zoneId?: string | null) =>
    apiFetch<{ ok: boolean }>(`/admin/courier-applications/${id}/approve`, {
      method: "PATCH",
      body: JSON.stringify({ zoneId }),
    }),
  rejectCourierApplication: (id: string, adminNote: string) =>
    apiFetch<{ ok: boolean }>(`/admin/courier-applications/${id}/reject`, {
      method: "PATCH",
      body: JSON.stringify({ adminNote }),
    }),

  getSubscriptionRequests: () =>
    apiFetch<CourierSubscriptionRequest[]>("/admin/subscription-requests"),
  approveSubscriptionRequest: (id: string) =>
    apiFetch<{ ok: boolean }>(`/admin/subscription-requests/${id}/approve`, { method: "POST" }),
  rejectSubscriptionRequest: (id: string, adminNote: string) =>
    apiFetch<{ ok: boolean }>(`/admin/subscription-requests/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ adminNote }),
    }),
  getPendingSubscriptionRequestsCount: () =>
    apiFetch<CourierSubscriptionRequest[]>("/admin/subscription-requests?status=pending").then(
      (list) => ({ count: list.length })
    ),

  getWaVerifyHealth: async (): Promise<WaVerifyHealth> => {
    const token = getAdminToken();
    const res = await fetch(`${API_BASE}/auth/waverify-health`, {
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    const body = await res.json().catch(() => ({ ok: false }));
    return body as WaVerifyHealth;
  },

  getWaVerifyHealthHistory: async (limit = 20): Promise<WaVerifyHealthLogEntry[]> => {
    const token = getAdminToken();
    const res = await fetch(`${API_BASE}/auth/waverify-health/history?limit=${limit}`, {
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) return [];
    const body = await res.json().catch(() => []);
    return body as WaVerifyHealthLogEntry[];
  },

  getWhatsAppAccounts: () => apiFetch<WAAccount[]>("/admin/whatsapp/accounts"),
  addWhatsAppAccount: () =>
    apiFetch<{ id: string }>("/admin/whatsapp/accounts", { method: "POST" }),
  disconnectWhatsAppAccount: (id: string) =>
    apiFetch<void>(`/admin/whatsapp/accounts/${id}`, { method: "DELETE" }),

  getRestaurantPerformance: (days: number) =>
    apiFetch<RestaurantPerformance[]>(`/admin/restaurant-performance?days=${days}`),

  getChurnUsers: (inactiveDays: number) =>
    apiFetch<ChurnUser[]>(`/admin/churn?inactiveDays=${inactiveDays}`),
  sendBulkNotification: (data: { userIds: string[]; title: string; body: string; promoCode?: string }) =>
    apiFetch<{ success: boolean; sentCount: number; failedCount: number }>("/admin/notifications/bulk-users", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getHomeSectionItems: (section: "popular" | "deals") =>
    apiFetch<HomeSectionItem[]>(`/admin/home-sections/${section}`),
  addHomeSectionItem: (section: "popular" | "deals", restaurantId: string) =>
    apiFetch<HomeSectionItem>(`/admin/home-sections/${section}`, {
      method: "POST",
      body: JSON.stringify({ restaurantId }),
    }),
  removeHomeSectionItem: (section: "popular" | "deals", restaurantId: string) =>
    apiFetch<void>(`/admin/home-sections/${section}/${restaurantId}`, { method: "DELETE" }),
  reorderHomeSectionItems: (
    section: "popular" | "deals",
    items: { restaurantId: string; sortOrder: number }[]
  ) =>
    apiFetch<{ ok: boolean }>(`/admin/home-sections/${section}/order`, {
      method: "PUT",
      body: JSON.stringify({ items }),
    }),
  getSlaAlerts: (minAge = 2) =>
    apiFetch<SlaAlert[]>(`/admin/sla-alerts?minAge=${minAge}`),
  markOrderedFromRestaurant: (orderId: string) =>
    apiFetch<{ ok: boolean; orderedAt: string }>(`/admin/orders/${encodeURIComponent(orderId)}/ordered-from-restaurant`, { method: "POST" }),
  unmarkOrderedFromRestaurant: (orderId: string) =>
    apiFetch<{ ok: true }>(`/admin/orders/${orderId}/ordered-from-restaurant/undo`, { method: "POST" }),
  getDirectoryPlaces: () => apiFetch<DirectoryPlace[]>("/admin/directory/places"),
  saveDirectoryPlaces: (places: DirectoryPlaceInput[]) =>
    apiFetch<{ saved: number; rejected: { index: number; reason: string; restaurant?: string }[] }>("/admin/directory/places", { method: "POST", body: JSON.stringify(places) }),
  deleteDirectoryPlace: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/admin/directory/places/${encodeURIComponent(id)}`, { method: "DELETE" }),
  getOtaUpdates: () => apiFetch<{ targets: OtaTarget[] }>("/admin/ota"),
  rollbackOta: (runtime: string, platform: string) =>
    apiFetch<{ id: string | null }>("/admin/ota/rollback", { method: "POST", body: JSON.stringify({ runtime, platform }) }),
  getAppVersion: () => apiFetch<AppVersionSettings>("/admin/app-version"),
  saveAppVersion: (body: AppVersionSettings) =>
    apiFetch<AppVersionSettings>("/admin/app-version", { method: "PUT", body: JSON.stringify(body) }),
  getAppVersionStats: () => apiFetch<AppVersionStats>("/admin/app-version/stats"),
  getLegacyWhatsapp: () => apiFetch<{ enabled: boolean; sentLast7Days: number }>("/admin/app-version/legacy-whatsapp"),
  saveLegacyWhatsapp: (body: { enabled: boolean }) =>
    apiFetch<{ enabled: boolean; sentLast7Days: number }>("/admin/app-version/legacy-whatsapp", { method: "PUT", body: JSON.stringify(body) }),
  remindOldApps: (body: { title: string; body: string }) =>
    apiFetch<{ users: number; sentCount: number; failedCount: number }>("/admin/app-version/remind-old", { method: "POST", body: JSON.stringify(body) }),
  getMetaAds: () => apiFetch<MetaAdsSettings>("/admin/meta-ads"),
  saveMetaAds: (body: MetaAdsSave) =>
    apiFetch<MetaAdsSettings>("/admin/meta-ads", { method: "PUT", body: JSON.stringify(body) }),
  checkMetaAds: () => apiFetch<{ ok: boolean; name?: string; error?: string }>("/admin/meta-ads/check", { method: "POST" }),
  getAutoPrep: () => apiFetch<AutoPrepSettings>("/admin/order-prep/settings"),
  saveAutoPrep: (body: { enabled: boolean; from: string; to: string }) =>
    apiFetch<AutoPrepSettings>("/admin/order-prep/settings", { method: "PUT", body: JSON.stringify(body) }),
  getCourierOptions: (orderId: string) =>
    apiFetch<{ options: CourierOption[] }>(`/admin/orders/${encodeURIComponent(orderId)}/courier-options`),
  assignOrder: (orderId: string, courierId: string) =>
    apiFetch<{ ok: boolean }>(`/admin/orders/${encodeURIComponent(orderId)}/assign`, { method: "POST", body: JSON.stringify({ courierId }) }),
  getCancellationStats: (days: number) =>
    apiFetch<CancellationStats>(`/admin/cancellation-stats?days=${days}`),
  getOrderAudit: (days: 7 | 30 | 90 | 0, lateFrom: number, lateTo: number) =>
    apiFetch<OrderAudit>(`/admin/order-audit?days=${days}&lateFrom=${lateFrom}&lateTo=${lateTo}`),
  getSearchWait: (days: 7 | 30 | 90 | 0, excludeFake: boolean) =>
    apiFetch<SearchWait>(`/admin/search-wait?days=${days}&excludeFake=${excludeFake ? 1 : 0}`),
  getStuckOrders: () => apiFetch<StuckOrders>("/admin/orders/stuck"),
  getBackupStatus: () => apiFetch<BackupStatus>("/admin/backups/status"),
  getToday: () => apiFetch<TodayPulse>("/admin/today"),
  getOpsLive: () => apiFetch<OpsLive>("/admin/ops/live"),
  getPresenceCheck: () => apiFetch<PresenceCheck>("/admin/ops/presence-check"),
  setPresenceCheck: (enabled: boolean) =>
    apiFetch<PresenceCheck>("/admin/ops/presence-check", { method: "PUT", body: JSON.stringify({ enabled }) }),
  getOrderDetail: (id: string) => apiFetch<OrderDetail>(`/admin/ops/orders/${encodeURIComponent(id)}`),
  getOwnerStatus: () => apiFetch<{ configured: boolean }>("/admin/owner/status"),
  setupOwnerPassword: (password: string) =>
    apiFetch<{ ok: true }>("/admin/owner/setup", { method: "POST", body: JSON.stringify({ password }) }),
  unlockOwner: (password: string) =>
    apiFetch<{ ok: true }>("/admin/owner/unlock", { method: "POST", headers: ownerHeaders(password) }),
  changeOwnerPassword: (password: string) =>
    apiFetch<{ ok: true }>("/admin/owner/password", { method: "POST", headers: ownerHeaders(), body: JSON.stringify({ password }) }),
  getOwnerInsights: (days: number) => apiFetch<OwnerInsights>(`/admin/owner/insights?days=${days}`, { headers: ownerHeaders() }),
  getSpeedReport: (days: number) => apiFetch<SpeedReport>(`/admin/reports/speed?days=${days}`),
  getCourierEconomics: (days: number) => apiFetch<CourierEconomics>(`/admin/reports/courier-economics?days=${days}`),
  getRestaurantSales: (days: number, commissionPct?: number) =>
    apiFetch<RestaurantSales>(`/admin/reports/restaurant-sales?days=${days}${commissionPct != null ? `&commissionPct=${commissionPct}` : ""}`),
  getCrashes: (days: number) => apiFetch<CrashOverview>(`/admin/crashes?days=${days}`),
  getCrashAlerts: () => apiFetch<{ alerts: CrashAlert[] }>("/admin/crashes/alerts"),
  getCrashEvents: (fingerprint: string) =>
    apiFetch<{ events: CrashEvent[] }>(`/admin/crashes/${encodeURIComponent(fingerprint)}`),
  updateCrashGroup: (fingerprint: string, body: { muted?: boolean; resolved?: boolean }) =>
    apiFetch<{ ok: boolean }>(`/admin/crashes/${encodeURIComponent(fingerprint)}`, { method: "PATCH", body: JSON.stringify(body) }),
  getStamps: () => apiFetch<{ restaurants: StampRestaurantRow[] }>("/admin/stamps"),
  getStampMenu: (restaurantId: string) =>
    apiFetch<{ items: { id: string; nameAr: string; price: number }[] }>(`/admin/stamps/${restaurantId}/menu`),
  saveStampProgram: (restaurantId: string, body: StampProgramInput) =>
    apiFetch<{ program: StampProgram }>(`/admin/stamps/${restaurantId}`, { method: "PUT", body: JSON.stringify(body) }),
  getCallBridge: () => apiFetch<CallBridgeState>("/admin/call-bridge"),
  setCallBridgeEnabled: (enabled: boolean) =>
    apiFetch<{ ok: boolean; masking: boolean }>("/admin/call-bridge/enabled", { method: "PUT", body: JSON.stringify({ enabled }) }),
  createCallLine: (body: { label: string; phone: string }) =>
    apiFetch<{ id: string; token: string }>("/admin/call-bridge/lines", { method: "POST", body: JSON.stringify(body) }),
  setCallLineEnabled: (id: string, enabled: boolean) =>
    apiFetch<{ ok: boolean }>(`/admin/call-bridge/lines/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  deleteCallLine: (id: string) => apiFetch<{ ok: boolean }>(`/admin/call-bridge/lines/${id}`, { method: "DELETE" }),
  getCrashSettings: () => apiFetch<{ alertPhone: string }>("/admin/crashes/settings"),
  updateCrashSettings: (alertPhone: string) =>
    apiFetch<{ alertPhone: string }>("/admin/crashes/settings", { method: "PUT", body: JSON.stringify({ alertPhone }) }),
  getWaitSettings: () => apiFetch<WaitSettings>("/admin/wait-settings"),
  updateWaitSettings: (body: Omit<WaitSettings, "apologyLast30Days">) =>
    apiFetch<WaitSettings>("/admin/wait-settings", { method: "PUT", body: JSON.stringify(body) }),
  getCourierPerformance: (days: number) =>
    apiFetch<CourierPerformanceRow[]>(`/admin/courier-performance?days=${days}`),
  getCourierPerformanceDetail: (courierId: string, days: number) =>
    apiFetch<CourierPerformanceDetail>(`/admin/courier-performance/${courierId}?days=${days}`),

  getCourierNotes: (courierId: string) =>
    apiFetch<AdminNote[]>(`/admin/couriers/${courierId}/notes`),
  addCourierNote: (courierId: string, text: string) =>
    apiFetch<AdminNote>(`/admin/couriers/${courierId}/notes`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),

  getFlashDeals: () => apiFetch<FlashDeal[]>("/admin/flash-deals"),
  createFlashDeal: (data: Omit<FlashDeal, "id" | "usedCount" | "createdAt" | "restaurantName">) =>
    apiFetch<FlashDeal>("/admin/flash-deals", { method: "POST", body: JSON.stringify(data) }),
  updateFlashDeal: (id: string, data: Partial<Omit<FlashDeal, "id" | "usedCount" | "createdAt" | "restaurantName">>) =>
    apiFetch<FlashDeal>(`/admin/flash-deals/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteFlashDeal: (id: string) =>
    apiFetch<void>(`/admin/flash-deals/${id}`, { method: "DELETE" }),
  getFlashDealStats: (id: string) =>
    apiFetch<FlashDealStats>(`/admin/flash-deals/${id}/stats`),

  getLoyaltySettings: () => apiFetch<LoyaltySettings>("/admin/loyalty-settings"),
  saveLoyaltySettings: (data: LoyaltySettings) =>
    apiFetch<LoyaltySettings>("/admin/loyalty-settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  getLoyaltyUsers: () => apiFetch<LoyaltyUser[]>("/admin/loyalty-users"),

  getCustomerSubscriptions: () =>
    apiFetch<CustomerSubscriptionRow[]>("/admin/customer-subscriptions"),
  createCustomerSubscription: (data: { userId: string; durationDays: number }) =>
    apiFetch<CustomerSubscriptionRow>("/admin/customer-subscriptions", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  toggleCustomerSubscription: (id: string, isActive: boolean) =>
    apiFetch<CustomerSubscriptionRow>(`/admin/customer-subscriptions/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive }),
    }),
  getCustomerSubscriptionSettings: () =>
    apiFetch<CustomerSubscriptionSettings>("/admin/subscription-settings"),
  updateCustomerSubscriptionSettings: (data: CustomerSubscriptionSettings) =>
    apiFetch<CustomerSubscriptionSettings>("/admin/subscription-settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
};

export type SlaAlert = {
  dispatchAttempts?: number;
  pushAccepted?: number;
  pushFailed?: number;
  dispatchError?: string | null;
  id: string;
  orderText: string;
  restaurantName: string | null;
  address: string | null;
  createdAt: string;
  ageMinutes: number;
  customerName: string | null;
  customerPhone: string | null;
  /** «عم يتحضّر» started (a minute without a courier). */
  prepStartedAt?: string | null;
  /** The admin pressed «طلبناه من المطعم». */
  adminOrderedAt?: string | null;
  orderType?: string | null;
  total?: number | null;
  restaurantPhone?: string | null;
};

export type DirectoryMenuSection = { title: string; items: string[] };

/** A place in «دليل حمص» (api-server lib/directory). No menu = a free-text order page. */
export type DirectoryPlace = {
  id: string;
  nameAr: string;
  phone: string;
  lat: number;
  lon: number;
  district: string;
  category: string;
  menu: DirectoryMenuSection[];
  menuImages: string[];
  logo: string | null;
  isPublished: boolean;
};

export type DirectoryPlaceInput = Partial<Omit<DirectoryPlace, "nameAr" | "lat" | "lon">> & { nameAr: string; lat: number; lon: number };

export type OtaTarget = {
  runtime: string;
  platform: "ios" | "android";
  currentId: string | null;
  history: { id: string; createdAt: string; message: string }[];
};

export type MetaAdsSettings = {
  pixelId: string;
  hasToken: boolean;
  tokenEnd: string;
  testCode: string;
  sypPerUsd: number;
  pixelFromFile: boolean;
  tokenFromFile: boolean;
  active: boolean;
};
export type MetaAdsSave = { pixelId?: string; token?: string; clearToken?: boolean; testCode?: string; sypPerUsd?: number };

export type AppVersionSettings = {
  /** Emergency only: apps below `version` must update. */
  enabled: boolean;
  version: string;
  /** The version in the stores: older apps are invited once to update. */
  latest?: string;
  /** Customers on apps from before 1.0.23 cannot order (they see «حدّث زبوني»). */
  blockLegacy?: boolean;
};

export type AppVersionStats = {
  /** Customers seen in the last 30 days on an app from before 1.0.23. */
  old: number;
  total: number;
  versions: { version: string; count: number }[];
};

export type AutoPrepSettings = {
  enabled: boolean;
  /** Homs time "HH:MM"; from === to means all day. */
  from: string;
  to: string;
  activeNow: boolean;
};

export type CourierOption = {
  id: string;
  name: string;
  distanceKm: number | null;
  activeOrders: number;
  canTake: boolean;
  /** Minutes since the app last talked to us; null = never. */
  quietMinutes?: number | null;
  /** Has an order, or the app talked to us in the last 10 minutes. */
  surelyThere?: boolean;
};

export type ChurnUser = {
  id: string;
  name: string | null;
  phone: string;
  lastOrderAt: string | null;
  totalOrders: number;
  hasPushToken: boolean;
};

export type HomeSectionItem = {
  id: string;
  section: "popular" | "deals";
  restaurantId: string;
  sortOrder: number;
  restaurantName: string;
  restaurantNameAr: string;
  restaurantImage: string;
};

export type WAAccount = {
  id: string;
  status: "connecting" | "qr" | "connected" | "disconnected";
  qrDataUrl?: string;
  phone?: string;
  createdAt: string;
  reconnectAttempts?: number;
  lastConnectedAt?: string;
  lastDisconnectAt?: string;
  lastDisconnectCode?: number;
  sentCount?: number;
  lastSentAt?: string;
};

export type AdminNote = {
  id: string;
  courierId: string;
  text: string;
  adminId: string;
  createdAt: string;
};

export type CourierPerformanceRow = {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeen: string | null;
  deliveries: number;
  cancelledAfterAssign: number;
  totalAssigned: number;
  acceptanceRate: number | null;
  avgRating: number | null;
  ratingCount: number;
  avgDeliveryMinutes: number | null;
};

export type CourierPerformanceDetail = {
  courierId: string;
  days: number;
  dailyDeliveries: { date: string; count: number }[];
  recentOrders: {
    id: string;
    status: string;
    restaurantName: string;
    address: string;
    orderText: string;
    deliveryFee: number;
    createdAt: string;
    customerName: string | null;
  }[];
  ratingHistory: {
    stars: number;
    ratedAt: string;
    customerName: string | null;
    restaurantName: string | null;
  }[];
};

export type CancellationStats = {
  days: number;
  total: number;
  byReason: {
    autoExpired: number;
    customerInitiated: number;
    restaurantRejected: number;
  };
  byHour: { hour: number; count: number }[];
  byZone: { zone: string; count: number }[];
  byRestaurant: {
    restaurantName: string;
    totalOrders: number;
    cancelled: number;
    rate: number;
  }[];
};

export type FlashDeal = {
  id: string;
  restaurantId: string;
  restaurantName?: string | null;
  title: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  startsAt: string;
  endsAt: string;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
  createdAt: string;
};

export type FlashDealStats = {
  ordersCount: number;
  totalDiscount: number;
  totalRevenue: number;
  conversionRate: number | null;
};

export type LoyaltySettings = {
  earnRate: number;
  pointValue: number;
  referralRewardPoints: number;
  pointsMode?: "per_price" | "flat";
  flatPointsRestaurant?: number;
  flatPointsErrand?: number;
};

export type LoyaltyUser = {
  id: string;
  name: string;
  phone: string;
  role: string;
  loyaltyPoints: number;
};

export type WaVerifyHealth = {
  ok: boolean;
  configured?: boolean;
  message?: string;
  error?: string;
};


export type WaVerifyHealthLogEntry = {
  id: number;
  ok: boolean;
  httpStatus: number | null;
  message: string | null;
  checkedAt: string;
};

export type CustomerSubscriptionSettings = {
  monthlyPrice: number;
  subscriberDeliveryFee: number;
};

export type CustomerSubscriptionRow = {
  id: string;
  userId: string;
  startsAt: string;
  endsAt: string;
  planType: string;
  pricePaid: number;
  isActive: boolean;
  createdByAdmin: boolean;
  createdAt: string;
  userName: string | null;
  userPhone: string;
  walletBalance: number;
};

export type HomeFilter = {
  key: "rating" | "time" | "fee" | "openNow";
  labelAr: string;
  enabled: boolean;
  order: number;
};

export type TabBarItem = {
  type: "home" | "favorites" | "orders" | "profile" | "offers" | "search" | "errand";
  labelAr: string;
  order: number;
};

export type AvailableTabType = {
  type: "home" | "favorites" | "orders" | "profile" | "offers" | "search" | "errand";
  labelAr: string;
};

export type CourierSubscriptionRequest = {
  id: string;
  courierId: string;
  planId: string;
  planName: string;
  planPeriod: SubscriptionPeriod;
  planPrice: number;
  paidAmount: number;
  receiptUrl: string | null;
  status: "pending" | "approved" | "rejected";
  adminNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  courierName: string | null;
  courierPhone: string | null;
};

export type OrderAuditFlag =
  | "repeat_cancel"
  | "reorder_cancel"
  | "late_night"
  | "errand_cancel"
  | "after_courier"
  | "suspect_account";

export type OrderAuditAccount = {
  userId: string;
  name: string;
  phone: string;
  createdAt: string | null;
  blocked: boolean;
  totalOrders: number;
  delivered: number;
  cancelled: number;
  cancelRate: number;
  reorderCancels: number;
  lateNightCancels: number;
  afterCourierCancels: number;
  errandCancels: number;
  sharedAddressWith: number;
  score: number;
  risk: "high" | "medium" | "low";
  reasons: string[];
  firstOrderAt: string;
  lastOrderAt: string;
};

export type OrderAuditOrder = {
  id: string;
  createdAt: string;
  cancelledAt: string | null;
  status: string;
  orderType: string;
  summary: string;
  totalPrice: number | null;
  userId: string;
  userName: string;
  userPhone: string;
  cancelBy: "customer" | "customer_after_courier" | "admin" | "system" | null;
  searchMinutes: number | null;
  cancelReason: string | null;
  flags: OrderAuditFlag[];
};

export type OrderAudit = {
  days: number;
  lateFrom: number;
  lateTo: number;
  summary: {
    totalOrders: number;
    cancelled: number;
    cancelRate: number;
    flaggedOrders: number;
    suspectAccounts: number;
    highRiskAccounts: number;
    suspectOrders: number;
    suspectDelivered: number;
    cleanTotalOrders: number;
    cleanCancelRate: number;
    byFlag: Record<OrderAuditFlag, number>;
  };
  accounts: OrderAuditAccount[];
  orders: OrderAuditOrder[];
};

export type SearchWait = {
  days: number;
  excludeFake: boolean;
  excludedAccounts: number;
  summary: {
    totalOrders: number;
    acceptedOrders: number;
    gaveUpOrders: number;
    adminCancelledWhileSearching: number;
    gaveUpRate: number;
    medianGiveUpMinutes: number | null;
    medianAcceptMinutes: number | null;
    p90AcceptMinutes: number | null;
    lostCustomers: number;
    returnedCustomers: number;
    neverServedCustomers: number;
    byLostReason: Record<LostReason, number>;
    byCancelReason: Record<CancelReason, number>;
  };
  buckets: { label: string; gaveUp: number; accepted: number }[];
  byHour: { hour: number; orders: number; gaveUp: number; gaveUpRate: number; medianAcceptMinutes: number | null }[];
  customers: {
    userId: string;
    name: string;
    phone: string;
    gaveUp: number;
    avgWaitMinutes: number;
    maxWaitMinutes: number;
    totalOrders: number;
    delivered: number;
    lastGaveUpAt: string;
    status: "lost" | "returned";
  }[];
  orders: {
    id: string;
    createdAt: string;
    cancelledAt: string | null;
    waitMinutes: number;
    hour: number;
    orderType: string;
    summary: string;
    userId: string;
    userName: string;
    userPhone: string;
    cancelBy: "customer" | "admin";
    cameBack: boolean;
    lostReason: LostReason;
    cancelReason: string | null;
    availableCouriers: number | null;
    notifiedDevices: number;
  }[];
};

export type LostReason = "no_couriers" | "push_failed" | "not_accepted" | "unknown";
export type CancelReason = "too_slow" | "changed_mind" | "wrong_order" | "found_elsewhere" | "other" | "unknown";

export type StuckOrders = {
  minutes: number;
  couriers: { online: number; free: number };
  orders: {
    id: string;
    createdAt: string;
    waitMinutes: number;
    orderType: string;
    summary: string;
    customerName: string;
    customerPhone: string;
    attempts: number;
    maxEligible: number | null;
    maxAccepted: number;
    lastError: string | null;
    nudged: boolean;
  }[];
};

export type WaitSettings = {
  searchAlertMinutes: number;
  nudgeEnabled: boolean;
  apologyEnabled: boolean;
  apologyLast30Days: { issued: number; used: number };
};

export type CrashKind = "fatal" | "render" | "error";

export type CrashGroup = {
  fingerprint: string;
  kind: CrashKind;
  message: string;
  stack: string;
  count: number;
  users: number;
  firstSeen: string;
  lastSeen: string;
  versions: string[];
  platforms: string[];
  routes: string[];
  devices: string[];
  muted: boolean;
  resolvedAt: string | null;
  regressed: boolean;
};

export type CrashOverview = {
  days: number;
  totals: { crashes: number; users: number; groups: number };
  byDay: { day: string; crashes: number; users: number }[];
  groups: CrashGroup[];
};

export type CrashAlert = {
  fingerprint: string;
  message: string;
  count: number;
  users: number;
  lastSeen: string;
  reason: "new" | "regression" | "ongoing";
};

export type CrashEvent = {
  id: string;
  kind: CrashKind;
  message: string;
  stack: string;
  userId: string | null;
  userName: string | null;
  userPhone: string | null;
  role: string;
  platform: string;
  osVersion: string;
  device: string;
  appVersion: string;
  updateId: string;
  route: string;
  occurredAt: string;
};

export type BackupStatus = {
  configured: boolean;
  status: "ok" | "failed" | "never";
  at: string | null;
  lastSuccessAt: string | null;
  message: string;
  dbBytes: number;
  ageHours: number | null;
  healthy: boolean;
};

export type CourierVerdict = "profitable" | "marginal" | "losing" | "inactive" | "no_subscription";

export type CourierEconomicsRow = {
  id: string;
  name: string;
  phone: string;
  isOnline: boolean;
  isBlocked: boolean;
  plan: { name: string; period: string; amount: number; endsAt: string; daysLeft: number } | null;
  subscriptionCost: number;
  deliveries: number;
  earnings: number;
  returnRatio: number | null;
  offers: number;
  accepted: number;
  acceptanceRate: number | null;
  cancelledAfterAccept: number;
  onlineHours: number;
  activeDays: number;
  deliveriesPerOnlineHour: number | null;
  earningsPerOnlineHour: number | null;
  avgRating: number | null;
  verdict: CourierVerdict;
  verdictReason: string;
};

export type CourierEconomics = {
  days: number;
  totals: {
    couriers: number;
    subscribed: number;
    subscriptionRevenue: number;
    deliveries: number;
    courierEarnings: number;
    onlineHours: number;
    byVerdict: Record<CourierVerdict, number>;
    renewalRisk: number;
  };
  couriers: CourierEconomicsRow[];
  hasActivityData: boolean;
};

export type RestaurantSalesRow = {
  id: string;
  nameAr: string;
  image: string;
  isOpen: boolean;
  orders: number;
  delivered: number;
  cancelled: number;
  cancellationRate: number | null;
  gmv: number;
  avgTicket: number | null;
  deliveryFees: number;
  customers: number;
  gmvChange: number | null;
  avgRating: number | null;
  commissionAt: number;
};

export type RestaurantSales = {
  days: number;
  commissionPct: number;
  totals: { gmv: number; delivered: number; deliveryFees: number; commissionAt: number; activeRestaurants: number };
  restaurants: RestaurantSalesRow[];
};

export type DayNumbers = {
  orders: number; delivered: number; cancelled: number; gmv: number; deliveryFees: number;
  newCustomers: number; returningCustomers: number; orderingCustomers: number;
  subscriptions: number; subscriptionRevenue: number; activeCouriers: number;
  signups: number; courierSignups: number;
};

export type TodayPulse = {
  date: string;
  today: DayNumbers;
  yesterday: DayNumbers;
  lastWeek: DayNumbers;
  yesterdaySameTime: { orders: number; gmv: number };
  now: {
    searching: number; inProgress: number; couriersOnline: number; stuck: number;
    pendingSubscriptionRequests: number; pendingCourierApplications: number; openSupportTickets: number;
    subscriptionsEndingSoon: number;
  };
  hourly: number[];
};

// ─── "بيتي وصحّي" pre-order section ─────────────────────────────────────────
export type KitchenDay = { day: string; open: boolean; closesAt: string };
export type KitchenMealAdmin = {
  id: string; kitchenId: string; nameAr: string; price: number; image: string; isAvailable: boolean;
  section: string | null; calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null; tags: string[];
};
export type KitchenOverview = {
  settings: { enabled: boolean; title: string; cutoffHour: number; windows: string[]; subscriptionDiscountPct: number; releaseLeadMinutes: number };
  days: KitchenDay[];
  kitchens: { id: string; nameAr: string; phone: string | null; isOpen: boolean; rating: number }[];
  otherRestaurants: { id: string; nameAr: string }[];
  meals: KitchenMealAdmin[];
  mealDays: { mealId: string; day: string; portions: number; sold: number }[];
  upcoming: { day: string; orders: number; total: number }[];
  subscriptions: { active: number; total: number };
};
export type KitchenDayOrders = {
  day: string;
  orders: { id: string; status: string; orderText: string; kitchenName: string; address: string; window: string; totalPrice: number; deliveryFee: number; subscriptionId: string | null; customerName: string | null; customerPhone: string | null }[];
  summaries: { kitchenId: string; kitchenName: string; orders: number; lines: { nameAr: string; qty: number }[]; byWindow: { window: string; orders: number }[] }[];
};
