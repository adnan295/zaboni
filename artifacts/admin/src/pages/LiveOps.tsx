import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Map as MapIcon } from "lucide-react";
import { api, type LiveCourier, type LiveOrder } from "@/lib/api";
import OrderDrawer from "@/components/ops/OrderDrawer";
import { AssignButton, CallLink, OrderAndCallButton, OrderedButton, STATUS_LABEL, UndoOrderedButton, money, since } from "@/components/ops/shared";

// «التشغيل المباشر»: the dispatcher's home. What needs a hand right now comes
// first, and every action on an order sits on that order's card.

const card = "rounded-2xl bg-card shadow-[0_1px_2px_rgba(17,24,39,.06),0_4px_12px_rgba(17,24,39,.05)]";

function Tile({ label, value, tone }: { label: string; value: string; tone: "red" | "amber" | "blue" | "green" }) {
  const t = {
    red: "bg-red-50 text-red-800 [&_b]:text-red-700",
    amber: "bg-amber-50 text-amber-900 [&_b]:text-amber-700",
    blue: "bg-sky-50 text-sky-900 [&_b]:text-sky-700",
    green: "bg-green-50 text-green-900 [&_b]:text-green-700",
  }[tone];
  return (
    <div className={`flex flex-col rounded-2xl px-4 py-3 dark:bg-muted dark:text-foreground ${t}`}>
      <span className="text-[13px]">{label}</span>
      <b className="text-3xl font-extrabold tabular-nums">{value}</b>
    </div>
  );
}

function PrepChip() {
  const { data } = useQuery({ queryKey: ["admin", "auto-prep"], queryFn: api.getAutoPrep, refetchInterval: 60_000 });
  if (!data) return null;
  const hours = data.from === data.to ? "طول اليوم" : `من ${data.from} لـ ${data.to}`;
  return (
    <Link href="/settings" className={`rounded-full px-3 py-1.5 text-xs font-bold ${data.activeNow ? "bg-green-50 text-green-800" : "bg-muted text-muted-foreground"}`}>
      «عم يتحضّر» {data.activeNow ? "شغّال" : data.enabled ? "برّا ساعاتو" : "مطفي"} · {hours}
    </Link>
  );
}

function CallCard({ o, onOpen, noFreeCourier }: { o: LiveOrder; onOpen: () => void; noFreeCourier: boolean }) {
  const errand = o.orderType !== "restaurant";
  const late = o.ageMinutes >= 5;
  return (
    <article className={`${card} space-y-3 border-2 p-4 ${late ? "border-red-400" : "border-red-200"}`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-right">
          <div className="text-lg font-extrabold hover:underline">{o.restaurantName || o.placeName || "طلب حر"}</div>
          <div className="truncate text-[13px] text-muted-foreground">
            #{o.id.slice(-6)}{o.total != null ? ` · ${money(o.total)}` : ""}{o.address ? ` · ${o.address}` : ""}
          </div>
        </button>
        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-extrabold ${late ? "bg-red-600 text-white" : "bg-red-50 text-red-800"}`}>
          بلا مندوب · {since(o.createdAt)}
        </span>
      </div>
      <div className="rounded-xl bg-muted/60 px-3 py-2 text-[15px] leading-7">
        <div className="line-clamp-3 whitespace-pre-line">{o.orderText}</div>
        {o.restaurantNote && <div><b className="text-amber-700">ملاحظة للمطعم:</b> {o.restaurantNote}</div>}
      </div>
      {errand ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex h-11 items-center justify-center rounded-xl bg-muted px-3 text-center text-sm text-muted-foreground">طلب حر: المندوب بيطلبو من المحل بنفسو</div>
          <AssignButton orderId={o.id} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {o.restaurantPhone
            ? <OrderAndCallButton orderId={o.id} phone={o.restaurantPhone} noFreeCourier={noFreeCourier} />
            : <OrderedButton orderId={o.id} noFreeCourier={noFreeCourier} />}
          <AssignButton orderId={o.id} />
        </div>
      )}
    </article>
  );
}

/** Ordered from the restaurant, still no courier: hand it over, or undo if the restaurant did not take it. */
function OrderedCard({ o, onOpen }: { o: LiveOrder; onOpen: () => void }) {
  return (
    <article className={`${card} space-y-3 border-2 border-green-200 p-4`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-right">
          <div className="text-lg font-extrabold hover:underline">{o.restaurantName || "طلب"}</div>
          <div className="truncate text-[13px] text-muted-foreground">#{o.id.slice(-6)}{o.address ? ` · ${o.address}` : ""}</div>
        </button>
        <span className="whitespace-nowrap rounded-full bg-green-50 px-2.5 py-1 text-xs font-extrabold text-green-800">
          طلبناه {o.adminOrderedAt ? since(o.adminOrderedAt) : ""} · بلا مندوب
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr]">
        <AssignButton orderId={o.id} />
        <UndoOrderedButton orderId={o.id} />
      </div>
    </article>
  );
}

function Row({ o, onOpen, right }: { o: LiveOrder; onOpen: () => void; right: React.ReactNode }) {
  return (
    <button type="button" onClick={onOpen} className={`${card} flex w-full items-center gap-3 px-4 py-3 text-right hover:ring-1 hover:ring-red-200`}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-bold">{o.restaurantName || o.placeName || "طلب حر"}</div>
        <div className="truncate text-[13px] text-muted-foreground">{o.address || "—"}</div>
      </div>
      {right}
    </button>
  );
}

const quietText = (m: number | null) => (m == null ? "ما بيّن منو شي" : m < 60 ? `ما بيّن من ${m} د` : `ما بيّن من ${Math.floor(m / 60)} س`);

function CourierRow({ c, kind }: { c: LiveCourier; kind: "free" | "busy" | "quiet" }) {
  const dot = kind === "free" ? "bg-green-500" : kind === "busy" ? "bg-sky-500" : "bg-gray-400";
  const status = kind === "free" ? "فاضي" : kind === "busy" ? `معو ${c.activeOrders} طلب` : quietText(c.quietMinutes);
  return (
    <div className="flex items-center gap-3 border-b border-border/60 py-2 last:border-0">
      <span className={`h-2 w-2 flex-shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[15px] font-bold">{c.name}</span>
          {c.missedOffers >= 3 && <span className="whitespace-nowrap rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">ما عم يرد · {c.missedOffers}</span>}
          {c.asked && <span className="whitespace-nowrap rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">انسأل «لسا شغّال؟»</span>}
        </div>
        <div className="text-xs text-muted-foreground">{status} · وصّل اليوم {c.todayDeliveries}</div>
      </div>
      <CallLink phone={c.phone} variant="round" label={`اتصل بـ${c.name}`} />
    </div>
  );
}

export default function LiveOps() {
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "ops", "live"],
    queryFn: api.getOpsLive,
    refetchInterval: 10_000,
  });

  return (
    <div className="space-y-5" dir="rtl">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold">التشغيل المباشر</h1>
          <p className="text-[13px] text-muted-foreground">بيتحدّث كل ١٠ ثواني</p>
        </div>
        <PrepChip />
      </header>

      {isError && (
        <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
          ما قدرنا نجيب الطلبات. <button type="button" className="font-bold underline" onClick={() => void refetch()}>جرّب مرة تانية</button>
        </div>
      )}
      {isLoading && <div className="p-10 text-center text-sm text-muted-foreground">جاري التحميل…</div>}

      {data && (
        <>
          <section aria-label="الأرقام هلق" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="بدها اتصال" value={String(data.counts.needsCall)} tone="red" />
            <Tile label="عم يدوّر" value={String(data.counts.searching)} tone="amber" />
            <Tile label="قيد التوصيل" value={String(data.counts.moving)} tone="blue" />
            <Tile label="مناديب فاضيين" value={`${data.counts.freeCouriers}/${data.counts.onlineCouriers}`} tone="green" />
          </section>

          <div className="flex flex-wrap items-start gap-5">
            <div className="min-w-0 flex-[2_1_520px] space-y-5">
              <section className="space-y-3">
                <h2 className="text-lg font-extrabold">بدها اتصال بالمطعم</h2>
                {data.needsCall.length === 0
                  ? <div className={`${card} p-5 text-sm text-muted-foreground`}>ما في طلب ناطر اتصال هلق</div>
                  : data.needsCall.map((o) => <CallCard key={o.id} o={o} onOpen={() => setOpenId(o.id)} noFreeCourier={data.counts.freeCouriers === 0} />)}
              </section>

              {data.searching.some((o) => o.adminOrderedAt) && (
                <section className="space-y-3">
                  <h2 className="text-lg font-extrabold">طلبناها وبدها مندوب</h2>
                  {data.searching.filter((o) => o.adminOrderedAt).map((o) => <OrderedCard key={o.id} o={o} onOpen={() => setOpenId(o.id)} />)}
                </section>
              )}

              {data.searching.some((o) => !o.adminOrderedAt) && (
                <section className="space-y-2">
                  <h2 className="text-lg font-extrabold">عم يدوّر على مندوب</h2>
                  {data.searching.filter((o) => !o.adminOrderedAt).map((o) => (
                    <Row key={o.id} o={o} onOpen={() => setOpenId(o.id)} right={
                      <span className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
                        {since(o.createdAt)}
                      </span>
                    } />
                  ))}
                </section>
              )}

              <section className="space-y-2">
                <h2 className="text-lg font-extrabold">ماشي · {data.moving.length} {data.moving.length === 1 ? "طلب" : "طلبات"}</h2>
                {data.moving.length === 0 && <div className={`${card} p-5 text-sm text-muted-foreground`}>ما في طلبات بالطريق</div>}
                {data.moving.map((o) => (
                  <Row key={o.id} o={o} onOpen={() => setOpenId(o.id)} right={
                    <div className="text-left">
                      <div className="text-xs font-bold">{o.courierName || "مندوب"}</div>
                      <div className="whitespace-nowrap text-xs text-muted-foreground">{STATUS_LABEL[o.status] ?? o.status} · {since(o.statusSince)}</div>
                    </div>
                  } />
                ))}
              </section>
            </div>

            <aside className="min-w-0 flex-[1_1_300px] space-y-3">
              <Link href="/live-map" className={`${card} flex items-center gap-3 p-4 font-bold hover:ring-1 hover:ring-red-200`}>
                <MapIcon size={20} className="text-red-600" aria-hidden="true" />
                <span className="flex-1">الخريطة الحية</span>
                <span className="text-muted-foreground">‹</span>
              </Link>
              <div className={`${card} p-4`}>
                <h2 className="mb-1 text-base font-extrabold">المناديب الفاضيين · {data.freeCouriers.length}</h2>
                {data.freeCouriers.length === 0 && <div className="py-2 text-sm text-muted-foreground">ما في مندوب فاضي هلق</div>}
                {data.freeCouriers.map((c) => <CourierRow key={c.id} c={c} kind="free" />)}
              </div>
              {data.busyCouriers.length > 0 && (
                <div className={`${card} p-4`}>
                  <h2 className="mb-1 text-base font-extrabold">معهن طلبات · {data.busyCouriers.length}</h2>
                  {data.busyCouriers.map((c) => <CourierRow key={c.id} c={c} kind="busy" />)}
                </div>
              )}
              {data.quietCouriers.length > 0 && (
                <div className={`${card} p-4`}>
                  <h2 className="text-base font-extrabold">متصلين بس ما بيّن منهن · {data.quietCouriers.length}</h2>
                  <p className="mb-1 text-xs text-muted-foreground">زرّهن شغّال بس التطبيق مسكّر. يمكن التلفون بجيبتهن، ويمكن ناسيين الزر.</p>
                  {data.quietCouriers.map((c) => <CourierRow key={c.id} c={c} kind="quiet" />)}
                </div>
              )}
              <p className="px-1 text-xs text-muted-foreground">«فاضي» يعني تطبيقو حكى معنا بآخر ١٠ دقايق. يلي ساكت ٣٠ دقيقة بيوصلو «لسا شغّال؟»، وإذا ما رد خلال ١٠ دقايق بينطفى زرّو.</p>
            </aside>
          </div>
        </>
      )}

      <OrderDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
