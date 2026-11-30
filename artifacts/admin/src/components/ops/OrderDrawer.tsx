import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api, type OrderDetail } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AssignButton, CallLink, OrderAndCallButton, OrderedButton, STATUS_LABEL, UndoOrderedButton, money, since, useRefreshLive } from "./shared";

// «تفاصيل الطلب»: slides in from the side over the live board. Everyone's phone
// one tap away, what happened step by step, and the actions at the bottom.

const NOTE_LABEL: Record<string, string> = {
  admin_cancelled: "لغتو الإدارة",
  auto_expired: "انلغى تلقائياً: ما لقينا مندوب",
  admin_assigned: "الإدارة حوّلتو لمندوب",
};
const noteText = (note: string | null) => {
  if (!note) return null;
  if (note.startsWith("courier_cancelled:")) return "المندوب ترك الطلب";
  return NOTE_LABEL[note] ?? null;
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("ar-SY", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Damascus" });

type Tab = "details" | "chat" | "log";

export default function OrderDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("details");
  useEffect(() => { setTab("details"); }, [orderId]);
  useEffect(() => {
    if (!orderId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [orderId, onClose]);
  const detail = useQuery({
    queryKey: ["admin", "ops", "order", orderId],
    queryFn: () => api.getOrderDetail(orderId!),
    enabled: !!orderId,
    refetchInterval: 10_000,
  });
  if (!orderId) return null;
  const o = detail.data;
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} aria-hidden="true" />
      <aside role="dialog" aria-modal="true" aria-label="تفاصيل الطلب" dir="rtl"
        className="fixed inset-y-0 left-0 z-50 flex w-full max-w-[460px] flex-col bg-card shadow-2xl">
        <header className="space-y-3 border-b px-5 pb-3 pt-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onClose} aria-label="سكّر" className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground">
              <X size={18} aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-lg font-extrabold">طلب #{orderId.slice(-6)}{o ? ` · ${o.restaurantName || o.placeName || "طلب حر"}` : ""}</h2>
              {o && <div className="text-xs text-muted-foreground">{since(o.createdAt)} · {o.paymentMethod === "cash" ? "كاش" : o.paymentMethod}{o.total != null ? ` · ${money(o.total)}` : ""}</div>}
            </div>
            {o && <StatusChip o={o} />}
          </div>
          <div role="tablist" className="flex gap-1 rounded-full bg-muted p-1 text-sm">
            {([["details", "التفاصيل"], ["chat", `المحادثة${o?.chatMessages ? ` · ${o.chatMessages}` : ""}`], ["log", "السجل"]] as [Tab, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cn("flex-1 rounded-full py-1.5", tab === k ? "bg-card font-extrabold shadow-sm" : "text-muted-foreground")}>{label}</button>
            ))}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {detail.isLoading && <div className="text-sm text-muted-foreground">جاري التحميل…</div>}
          {detail.isError && <div className="text-sm text-red-700">ما قدرنا نجيب الطلب</div>}
          {o && tab === "details" && <Details o={o} />}
          {o && tab === "chat" && <Chat orderId={o.id} />}
          {o && tab === "log" && <Log o={o} />}
        </div>

        {o && <Actions o={o} onDone={onClose} />}
      </aside>
    </>
  );
}

function StatusChip({ o }: { o: OrderDetail }) {
  const call = o.status === "searching" && !o.adminOrderedAt && (o.prepStartedAt || o.ageMinutes >= 2);
  const cls = call ? "bg-red-50 text-red-800" : o.status === "searching" ? "bg-amber-100 text-amber-800"
    : o.status === "delivered" ? "bg-green-100 text-green-800" : o.status === "cancelled" ? "bg-gray-200 text-gray-700" : "bg-blue-50 text-blue-800";
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-extrabold ${cls}`}>{call ? "بدها اتصال" : STATUS_LABEL[o.status] ?? o.status}</span>;
}

function Person({ role, name, phone, sub, tone }: { role: string; name: string; phone: string | null; sub?: string | null; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-muted/60 px-3 py-2.5">
      <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full font-extrabold ${tone}`}>{phone ? name.slice(0, 1) || "؟" : "؟"}</span>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">{role}</div>
        <div className="truncate font-bold">{name}</div>
        {(sub || phone) && <div className="truncate text-xs text-muted-foreground" dir="ltr" style={{ textAlign: "right" }}>{sub ?? phone}</div>}
      </div>
      <CallLink phone={phone} variant="round" label={`اتصل بـ${role}`} />
    </div>
  );
}

function Details({ o }: { o: OrderDetail }) {
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-bold text-muted-foreground">الأشخاص</h3>
        {/* Nobody has it yet and nobody ordered it: the restaurant is called only through
            «اطلبو من المطعم» below, which presses «طلبناه» first. */}
        {o.status === "searching" && o.orderType === "restaurant" && !o.adminOrderedAt
          ? <Person role="المطعم" name={o.restaurantName || "مطعم"} phone={null} sub="اتصل من زر «اطلبو من المطعم» تحت" tone="bg-red-100 text-red-700" />
          : <Person role={o.orderType === "restaurant" ? "المطعم" : "المحل"} name={o.restaurantName || o.placeName || "طلب حر"} phone={o.restaurantPhone} sub={o.restaurantPhone ? null : "ما في رقم"} tone="bg-red-100 text-red-700" />}
        <Person role="الزبون" name={o.customerName || "زبون"} phone={o.customerPhone} tone="bg-sky-100 text-sky-700" />
        <Person role="المندوب" name={o.courierName || "لسا ما في"} phone={o.courierPhone} tone="bg-gray-100 text-gray-600" />
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-bold text-muted-foreground">الطلب</h3>
        <div className="overflow-hidden rounded-2xl border">
          <div className="whitespace-pre-line px-3 py-2.5 text-[15px] leading-7">{o.orderText}</div>
          {o.restaurantNote && <div className="bg-amber-50 px-3 py-2 text-sm text-amber-900"><b>ملاحظة للمطعم:</b> {o.restaurantNote}</div>}
          <div className="flex border-t px-3 py-2 text-sm text-muted-foreground"><span className="flex-1">التوصيل (للمندوب)</span><span>{money(o.deliveryFee)}</span></div>
          {o.total != null && <div className="flex border-t px-3 py-2 font-extrabold"><span className="flex-1">المجموع</span><span>{money(o.total)}</span></div>}
        </div>
      </section>
      <section className="space-y-1">
        <h3 className="text-sm font-bold text-muted-foreground">العنوان</h3>
        <div className="text-[15px] leading-7">{o.address || "—"}</div>
      </section>
    </div>
  );
}

function Log({ o }: { o: OrderDetail }) {
  const steps = [{ status: "created", note: null as string | null, at: o.createdAt }, ...o.history];
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={`${s.status}-${i}`} className="flex items-start gap-3 text-sm">
          <span className={`mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full ${s.status === "cancelled" ? "bg-red-500" : s.status === "delivered" ? "bg-green-600" : "bg-gray-400"}`} />
          <div className="flex-1">
            <div className="font-bold">{s.status === "created" ? "انطلب" : STATUS_LABEL[s.status] ?? s.status}</div>
            {noteText(s.note) && <div className="text-xs text-muted-foreground">{noteText(s.note)}</div>}
          </div>
          <span className="text-xs text-muted-foreground">{clock(s.at)}</span>
        </li>
      ))}
      {o.adminOrderedAt && <li className="flex gap-3 text-sm"><span className="mt-1.5 h-2.5 w-2.5 rounded-full bg-green-600" /><span className="flex-1 font-bold">طلبناه من المطعم</span><span className="text-xs text-muted-foreground">{clock(o.adminOrderedAt)}</span></li>}
      {o.promisedBy && <li className="pt-2 text-xs text-muted-foreground">وعدنا الزبون يوصل قبل {clock(o.promisedBy)}</li>}
    </ol>
  );
}

function Chat({ orderId }: { orderId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ["admin", "ops", "chat", orderId], queryFn: () => api.getChatThread(orderId), refetchInterval: 10_000 });
  if (isLoading) return <div className="text-sm text-muted-foreground">جاري التحميل…</div>;
  const msgs = data?.messages ?? [];
  if (msgs.length === 0) return <div className="text-sm text-muted-foreground">ما في رسائل بين الزبون والمندوب</div>;
  return (
    <div className="space-y-2">
      {msgs.map((m) => (
        <div key={m.id} className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm", m.senderRole === "customer" ? "mr-0 ml-auto bg-muted" : "ml-0 mr-auto bg-red-50")}>
          <div className="text-[11px] font-bold text-muted-foreground">{m.senderRole === "customer" ? "الزبون" : "المندوب"} · {clock(m.createdAt)}</div>
          <div className="whitespace-pre-line">{m.text}</div>
        </div>
      ))}
    </div>
  );
}

function Actions({ o, onDone }: { o: OrderDetail; onDone: () => void }) {
  const { toast } = useToast();
  const live = useQuery({ queryKey: ["admin", "ops", "live"], queryFn: api.getOpsLive, refetchInterval: 10_000 });
  const noFreeCourier = live.data ? live.data.counts.freeCouriers === 0 : false;
  const refresh = useRefreshLive();
  const [confirm, setConfirm] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api.updateOrderStatus(o.id, "cancelled"),
    onSuccess: () => { toast({ title: "انلغى الطلب ووصل للزبون إشعار" }); refresh(); onDone(); },
    onError: (e: Error) => toast({ title: e.message || "ما انلغى", variant: "destructive" }),
  });
  const open = o.status !== "delivered" && o.status !== "cancelled";
  if (!open) return null;
  return (
    <footer className="space-y-2 border-t px-5 pb-5 pt-3">
      {o.status === "searching" && (
        <div className="grid grid-cols-2 gap-2">
          {o.orderType !== "restaurant"
            ? <div className="flex h-11 items-center justify-center rounded-xl bg-muted px-2 text-center text-xs text-muted-foreground">المندوب بيطلبو من المحل بنفسو</div>
            : o.adminOrderedAt
              ? <UndoOrderedButton orderId={o.id} />
              : o.restaurantPhone
                ? <OrderAndCallButton orderId={o.id} phone={o.restaurantPhone} noFreeCourier={noFreeCourier} />
                : <OrderedButton orderId={o.id} noFreeCourier={noFreeCourier} />}
          <AssignButton orderId={o.id} />
        </div>
      )}
      {!confirm ? (
        <button type="button" onClick={() => setConfirm(true)} className="h-10 w-full rounded-xl text-sm font-bold text-muted-foreground hover:bg-muted">إلغاء الطلب…</button>
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()} className="h-10 flex-1 rounded-xl bg-gray-900 text-sm font-extrabold text-white disabled:opacity-60">إي، الغيه</button>
          <button type="button" onClick={() => setConfirm(false)} className="h-10 flex-1 rounded-xl border text-sm font-bold">لا، رجوع</button>
        </div>
      )}
    </footer>
  );
}
