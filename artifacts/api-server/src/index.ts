import { createServer } from "http";
import { Server as SocketServer } from "socket.io";
import app from "./app";
import { ensureOrderCreationSchema } from "./lib/orderCreation";
import { setupOrdersNamespace, notifyNearbyCouriers, notifyOrderUpdate, sendOrderPush } from "./orders/server";
import { ensureDispatchSchema, startOrderDispatchJob, dispatchOrderNow } from "./lib/orderDispatch";
import { startSearchWatchJob } from "./lib/searchWatch";
import { ensureCrashSchema, startCrashRetentionJob } from "./lib/crashReports";
import { ensureCourierPresenceSchema, startCourierPresenceJob } from "./lib/courierPresence";
import { ensureApkDownloadsSchema } from "./lib/apkDownloads";
import { startApkMirrorJob } from "./lib/apkMirror";
import { startBackupWatchJob } from "./lib/backupStatus";
import { ensurePerformanceIndexes } from "./lib/dbIndexes";
import { ensureCourierActivitySchema, startCourierActivityJob } from "./lib/courierActivity";
import { ensureDevicePlatformSchema } from "./lib/courierDirections";
import { ensureAppSeenSchema } from "./lib/appVersion";
import { ensureLegacyNudgeSchema } from "./lib/legacyNudge";
import { ensureKitchenSchema, startKitchenJob } from "./lib/kitchen";
import { ensureDirectorySchema } from "./lib/directory";
import { ensureCallBridgeSchema, startBridgeStateRefresh } from "./lib/callBridge";
import { ensureStampsSchema } from "./lib/stamps";
import { ensureOrderChatSchema } from "./lib/orderChat";
import { ensureOrderPrepSchema } from "./lib/orderPrep";
import { startOrderPrepJob } from "./lib/orderPrepJob";
import { whatsappManager } from "./lib/whatsapp";
import { startPushReceiptJob } from "./lib/push";
import { startDealExpiryJob } from "./lib/dealExpiry";
import { startUploadCleanupJob } from "./lib/uploadCleanup";
import { logger } from "./lib/logger";
import { ensurePreviewsExist } from "./lib/promoBannerComposer";
import { backfillRestaurantPhones } from "@workspace/db/migrations/backfill-restaurant-phones";
import { addMenuItemSubcategory } from "@workspace/db/migrations/add-menu-item-subcategory";
import { addRestaurantPortal } from "@workspace/db/migrations/add-restaurant-portal";
import { addPromoImages } from "@workspace/db/migrations/add-promo-images";
import { addPromoImagesTemplate } from "@workspace/db/migrations/add-promo-images-template";
import { addMenuItemAvailability } from "@workspace/db/migrations/add-menu-item-availability";
import { addPromoRestaurant } from "@workspace/db/migrations/add-promo-restaurant";
import { addMenuItemDeals } from "@workspace/db/migrations/add-menu-item-deals";
import { addDealExpiresAt } from "@workspace/db/migrations/add-deal-expires-at";
import { addAdminNotes } from "@workspace/db/migrations/add-admin-notes";
import { addFlashDeals } from "@workspace/db/migrations/add-flash-deals";
import { addLoyalty } from "@workspace/db/migrations/add-loyalty";
import { addUserAchievements } from "@workspace/db/migrations/add-user-achievements";
import { addCustomerSubscriptions } from "@workspace/db/migrations/add-customer-subscriptions";
import { addUserBlocked } from "@workspace/db/migrations/add-user-blocked";
import { addUserNotifications } from "@workspace/db/migrations/add-user-notifications";
import { addOrderItems } from "@workspace/db/migrations/add-order-items";
import { migrate as addMenuDealDiscountPercent } from "@workspace/db/migrations/add-menu-deal-discount-percent";
import { addSupportMessages } from "@workspace/db/migrations/add-support-messages";
import { addSupportTickets } from "@workspace/db/migrations/add-support-tickets";
import { addReferralSystem } from "@workspace/db/migrations/add-referral-system";
import { addErrandOrders } from "@workspace/db/migrations/add-errand-orders";
import { addRestaurantPushSubscriptions } from "@workspace/db/migrations/add-restaurant-push-subscriptions";
import { addCoverageAreas } from "@workspace/db/migrations/add-coverage-areas";
import { addCourierPoints } from "@workspace/db/migrations/add-courier-points";
import { addPromoEngine } from "@workspace/db/migrations/add-promo-engine";
import { addRestaurantOffersToggle } from "@workspace/db/migrations/add-restaurant-offers-toggle";
import { addOrderCancelReason } from "@workspace/db/migrations/add-order-cancel-reason";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const httpServer = createServer(app);

const io = new SocketServer(httpServer, {
  path: "/api/socket.io",
  cors: { origin: "*" },
});
setupOrdersNamespace(io);

// First: the orders schema in lib/db already selects these columns.
await ensureOrderPrepSchema();
await ensureDispatchSchema();
await ensureOrderCreationSchema();
await ensureCrashSchema();
await ensurePerformanceIndexes();
await ensureCourierActivitySchema();
await ensureCourierPresenceSchema();
await ensureApkDownloadsSchema();
await ensureDevicePlatformSchema();
await ensureAppSeenSchema();
await ensureLegacyNudgeSchema();
await ensureKitchenSchema();
await ensureDirectorySchema();
await ensureCallBridgeSchema();
await ensureStampsSchema();
await ensureOrderChatSchema();
startBridgeStateRefresh();

httpServer.listen(port, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
  startOrderDispatchJob(notifyNearbyCouriers);
  startSearchWatchJob();
  startCrashRetentionJob();
  startApkMirrorJob();
  startBackupWatchJob();
  startCourierActivityJob();
  // «لسا شغّال؟» to couriers left on and quiet; switched off if no answer.
  startCourierPresenceJob();
  // «عم يتحضّر» after a minute without a courier, and the admin alerts.
  startOrderPrepJob();
  // Hands pre-ordered meals to couriers shortly before their delivery window and
  // tells each kitchen what to cook once ordering closes.
  startKitchenJob(
    {
      dispatch: (orderId) => dispatchOrderNow(orderId),
      notifyCustomer: (userId, order) => {
        notifyOrderUpdate(userId, { id: order["id"], status: "searching" });
        void sendOrderPush(userId, "عم نجهّز طلبك من «بيتي وصحّي» وبيطلع عالطريق قريباً 🍲", String(order["id"]));
      },
    },
    (phone, text) => whatsappManager.sendMessage(phone, text),
  );
  startPushReceiptJob();
  startDealExpiryJob();
  startUploadCleanupJob();
  // Generate banner template preview PNGs at startup so <img> tags work immediately
  ensurePreviewsExist().catch((e) =>
    logger.error({ err: e }, "Failed to generate banner previews"),
  );
  backfillRestaurantPhones().catch((e) =>
    logger.error({ err: e }, "Failed to backfill restaurant phones"),
  );
  addMenuItemSubcategory().catch((e) =>
    logger.error({ err: e }, "Failed to add menu item subcategory columns"),
  );
  addRestaurantPortal().catch((e) =>
    logger.error({ err: e }, "Failed to run restaurant portal migration"),
  );
  addPromoImages().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run promo images migration"),
  );
  addPromoImagesTemplate().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run promo images template migration"),
  );
  addMenuItemAvailability().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run menu item availability migration"),
  );
  addPromoRestaurant().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run promo restaurant migration"),
  );
  addMenuItemDeals().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run menu item deals migration"),
  );
  addDealExpiresAt().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run deal expires at migration"),
  );
  addAdminNotes().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run admin notes migration"),
  );
  addFlashDeals().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run flash deals migration"),
  );
  addLoyalty().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run loyalty migration"),
  );
  addUserAchievements().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run user achievements migration"),
  );
  addCustomerSubscriptions().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run customer subscriptions migration"),
  );
  addUserBlocked().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run user blocked migration"),
  );
  addUserNotifications().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run user notifications migration"),
  );
  addOrderItems().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run order items migration"),
  );
  addMenuDealDiscountPercent().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run menu deal discount percent migration"),
  );
  addSupportMessages().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run support messages migration"),
  );
  addSupportTickets().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run support tickets migration"),
  );
  addReferralSystem().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run referral system migration"),
  );
  addErrandOrders().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run errand orders migration"),
  );
  addRestaurantPushSubscriptions().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run restaurant push subscriptions migration"),
  );
  addCoverageAreas().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run coverage areas migration"),
  );
  addCourierPoints().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run courier points migration"),
  );
  addPromoEngine().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run promo engine migration"),
  );
  addRestaurantOffersToggle().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run restaurant offers toggle migration"),
  );
  addOrderCancelReason().catch((e: unknown) =>
    logger.error({ err: e }, "Failed to run order cancel reason migration"),
  );
});
