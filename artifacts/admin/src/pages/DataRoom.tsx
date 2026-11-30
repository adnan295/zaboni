import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { api, getOwnerPassword, setOwnerPasswordSession, type OwnerInsights, type OwnerPeriodNumbers } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// «غرفة البيانات»: the owner's page. Where Zaboni is weak and where it is strong.
// Locked twice: the admin password, then the owner's own (kept for this tab only).

const PERIODS = [
  { label: "٧ أيام", value: 7 },
  { label: "٢٨ يوم", value: 28 },
  { label: "٩٠ يوم", value: 90 },
] as const;

const RED = "#DC2626";
const n = (v: number) => Math.round(v).toLocaleString("ar-SY");
const dec = (v: number | null) => (v == null ? "—" : (Math.round(v * 10) / 10).toLocaleString("ar-SY"));
const pc = (v: number | null) => (v == null ? "—" : `${Math.round(v).toLocaleString("ar-SY")}٪`);
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

function Trend({ now, was, goodWhenUp = true, unit = "" }: { now: number | null; was: number | null; goodWhenUp?: boolean; unit?: string }) {
  if (now == null || was == null) return null;
  const d = Math.round((now - was) * 10) / 10;
  if (d === 0) return <span className="text-xs text-muted-foreground">= نفس قبل</span>;
  const good = d > 0 === goodWhenUp;
  return (
    <span className={`text-xs font-bold ${good ? "text-green-700" : "text-red-700"}`}>
      {d > 0 ? "↑" : "↓"} {dec(Math.abs(d))}{unit} عن قبل
    </span>
  );
}

// ---------------------------------------------------------------------------
// Lock
// ---------------------------------------------------------------------------

function OwnerLock({ onUnlocked }: { onUnlocked: () => void }) {
  const status = useQuery({ queryKey: ["admin", "owner", "status"], queryFn: api.getOwnerStatus });
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const firstTime = status.data?.configured === false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (firstTime) {
      if (pw.length < 8) return setError("كلمة السر لازم تكون ٨ أحرف أو أكتر");
      if (pw !== pw2) return setError("الكلمتين مو متل بعض");
    }
    setBusy(true);
    try {
      if (firstTime) await api.setupOwnerPassword(pw);
      await api.unlockOwner(pw);
      setOwnerPasswordSession(pw);
      onUnlocked();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg === "owner_password_wrong" ? "كلمة السر غلط" : msg === "owner_password_already_set" ? "في كلمة سر محطوطة من قبل" : msg || "صار خطأ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-16 max-w-sm" dir="rtl">
      <Card className="rounded-2xl">
        <CardContent className="space-y-4 pt-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-900 text-white"><Lock className="h-5 w-5" /></span>
            <div>
              <div className="text-lg font-extrabold">غرفة البيانات</div>
              <div className="text-xs text-muted-foreground">{firstTime ? "أول مرة: حط كلمة سر إلك لحالك، غير كلمة سر الإدارة" : "للمالك بس"}</div>
            </div>
          </div>
          {status.isLoading ? (
            <div className="text-sm text-muted-foreground">جاري التحميل…</div>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <Input type="password" autoComplete={firstTime ? "new-password" : "current-password"} placeholder="كلمة سر المالك" value={pw} onChange={(e) => setPw(e.target.value)} />
              {firstTime && <Input type="password" autoComplete="new-password" placeholder="عيدها مرة تانية" value={pw2} onChange={(e) => setPw2(e.target.value)} />}
              {error && <div className="text-sm font-bold text-red-700">{error}</div>}
              <Button type="submit" disabled={busy || !pw} className="w-full text-white" style={{ background: RED }}>
                {firstTime ? "احفظ وافتح" : "افتح"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function Verdicts({ data }: { data: OwnerInsights }) {
  const col = (title: string, items: OwnerInsights["weak"], color: string, empty: string) => (
    <Card className="flex-1 rounded-2xl border-t-4" style={{ borderTopColor: color, minWidth: 300 }}>
      <CardHeader className="pb-2"><CardTitle className="text-base font-extrabold" style={{ color }}>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 && <div className="text-sm text-muted-foreground">{empty}</div>}
        {items.map((c) => (
          <div key={c.key} className="border-b border-gray-100 pb-2 last:border-0">
            <div className="font-bold">{c.title}</div>
            <div className="text-sm text-muted-foreground">{c.detail}</div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
  return (
    <div className="flex flex-wrap gap-4">
      {col("وين ضعفنا", data.weak, "#B91C1C", "ما في شي مقلق بهالفترة")}
      {col("وين قوتنا", data.strong, "#15803D", "لسا ما في أرقام كفاية لنحكم")}
    </div>
  );
}

const LOSS_LABELS: [keyof OwnerPeriodNumbers["funnel"]["losses"], string, string][] = [
  ["noCourier", "ما لقينا مندوب", RED],
  ["tooSlow", "الزبون لغى: تأخر كتير", "#F59E0B"],
  ["changedMind", "الزبون غيّر رأيو", "#9CA3AF"],
  ["foundElsewhere", "لقى من محل تاني", "#6B7280"],
  ["wrongOrder", "طلب غلط", "#D1D5DB"],
  ["admin", "الإدارة لغت", "#374151"],
  ["other", "سبب مو مسجّل", "#E5E7EB"],
];

function Funnel({ data }: { data: OwnerInsights }) {
  const f = data.current.funnel;
  const p = data.previous.funnel;
  const steps = [
    { label: "انطلب", v: f.placed, c: "#111827" },
    { label: "قبلو مندوب", v: f.accepted, c: "#374151" },
    { label: "استلمو من المطعم", v: f.pickedUp, c: RED },
    { label: "وصل للزبون", v: f.delivered, c: "#16A34A" },
  ];
  return (
    <Card className="flex-1 rounded-2xl" style={{ minWidth: 340 }}>
      <CardHeader className="pb-2"><CardTitle className="text-lg font-extrabold">وين بتموت الطلبات</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {steps.map((s) => (
          <div key={s.label}>
            <div className="flex text-sm"><span className="flex-1">{s.label}</span><b>{n(s.v)}</b><span className="mr-2 w-12 text-left text-muted-foreground">{pc(share(s.v, f.placed))}</span></div>
            <div className="h-3 rounded-full bg-gray-100"><div className="h-3 rounded-full" style={{ width: `${share(s.v, f.placed) ?? 0}%`, background: s.c }} /></div>
          </div>
        ))}
        <div className="pt-2 text-sm font-extrabold">ليش ضاع {n(f.cancelled)} طلب</div>
        {LOSS_LABELS.filter(([k]) => f.losses[k] > 0 || p.losses[k] > 0).map(([k, label, color]) => (
          <div key={k} className="flex items-center gap-2 text-sm">
            <span className="h-2 w-2 rounded-full" style={{ background: color }} />
            <span className="flex-1">{label}</span><b>{n(f.losses[k])}</b>
            <span className="w-24 text-left"><Trend now={f.losses[k]} was={p.losses[k]} goodWhenUp={false} /></span>
          </div>
        ))}
        <div className="text-xs text-muted-foreground">المندوب ترك طلب بعد ما قبلو: {n(f.courierDrops)} مرة (كانت {n(p.courierDrops)})</div>
      </CardContent>
    </Card>
  );
}

function Time({ data }: { data: OwnerInsights }) {
  const weeks = [...data.weeks].reverse();
  const max = Math.max(1, ...weeks.map((w) => (w.waitMinutes ?? 0) + (w.pickupMinutes ?? 0) + (w.rideMinutes ?? 0)));
  const scale = 160 / max;
  const now = data.weeks[0];
  const before = data.weeks[1];
  return (
    <Card className="flex-1 rounded-2xl" style={{ minWidth: 340 }}>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg font-extrabold">وين بيروح الوقت</CardTitle>
        <div className="text-xs text-muted-foreground">الوسيط بالدقايق لكل أسبوع · الأحدث عاليسار</div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex h-48 items-end gap-2 border-b border-gray-200" role="img" aria-label="الوقت لكل أسبوع: انتظار مندوب، عالمطعم، الطريق">
          {weeks.map((w) => (
            <div key={w.weeksAgo} className="flex flex-1 flex-col items-stretch gap-px" title={`${w.orders} طلب`}>
              <span className="text-center text-[11px] font-bold">{dec(w.totalMinutes)}</span>
              <div style={{ height: (w.rideMinutes ?? 0) * scale, background: "#FCA5A5", borderRadius: "6px 6px 0 0" }} />
              <div style={{ height: (w.pickupMinutes ?? 0) * scale, background: RED }} />
              <div style={{ height: (w.waitMinutes ?? 0) * scale, background: "#7F1D1D" }} />
            </div>
          ))}
        </div>
        <div className="flex gap-2 text-[11px] text-muted-foreground">
          {weeks.map((w) => <span key={w.weeksAgo} className="flex-1 text-center">{w.weeksAgo === 0 ? "هالأسبوع" : `قبل ${w.weeksAgo}`}</span>)}
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span><i className="ml-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "#7F1D1D" }} />انتظار مندوب</span>
          <span><i className="ml-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: RED }} />عالمطعم</span>
          <span><i className="ml-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "#FCA5A5" }} />الطريق</span>
          <span className="mr-auto text-sm text-foreground">وصل بالوقت هالأسبوع: <b>{pc(now?.onTimePercent ?? null)}</b> <Trend now={now?.onTimePercent ?? null} was={before?.onTimePercent ?? null} unit="٪" /></span>
        </div>
      </CardContent>
    </Card>
  );
}

function Hours({ data }: { data: OwnerInsights }) {
  const hours = data.hours.filter((h) => h.orders > 0);
  if (hours.length === 0) return null;
  const cell = (w: number | null) =>
    w == null ? { bg: "#F3F4F6", fg: "#6B7280" } : w > 3 ? { bg: RED, fg: "#FFFFFF" } : w >= 1 ? { bg: "#FEF3C7", fg: "#92400E" } : { bg: "#DCFCE7", fg: "#166534" };
  const cols = `90px repeat(${hours.length}, minmax(34px, 1fr))`;
  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg font-extrabold">في مناديب لما بيطلبوا الناس؟</CardTitle>
        <div className="text-xs text-muted-foreground">لكل ساعة بتوقيت سوريا: طلبات باليوم، ومتوسط المناديب يلي وصلهن طلب، واللون = كم استنى الزبون مندوب</div>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <div className="grid items-center gap-1 text-xs" style={{ gridTemplateColumns: cols, minWidth: 90 + hours.length * 38 }}>
          <span className="text-muted-foreground">الساعة</span>
          {hours.map((h) => <span key={`h${h.hour}`} className="text-center text-muted-foreground">{h.hour}</span>)}
          <span className="text-muted-foreground">طلبات/يوم</span>
          {hours.map((h) => <span key={`o${h.hour}`} className="text-center font-bold">{dec(h.ordersPerDay)}</span>)}
          <span className="text-muted-foreground">مناديب</span>
          {hours.map((h) => <span key={`c${h.hour}`} className="text-center font-bold">{dec(h.activeCouriers)}</span>)}
          <span className="text-muted-foreground">الانتظار</span>
          {hours.map((h) => {
            const c = cell(h.waitMinutes);
            return <span key={`w${h.hour}`} title={`${h.noCourierCancels} انلغى بلا مندوب`} className="flex h-8 items-center justify-center rounded-lg font-bold" style={{ background: c.bg, color: c.fg }}>{dec(h.waitMinutes)}</span>;
          })}
        </div>
        <div className="mt-2 flex gap-4 text-[11px] text-muted-foreground"><span>أقل من دقيقة: منيح</span><span>١–٣ د: مقبول</span><span>أكتر من ٣ د: ضعيف</span></div>
      </CardContent>
    </Card>
  );
}

const FLAG: Record<string, { label: string; cls: string }> = {
  strong: { label: "قوي", cls: "bg-green-100 text-green-800" },
  slow: { label: "بطيء", cls: "bg-red-100 text-red-800" },
  low_rating: { label: "تقييم واطي", cls: "bg-red-100 text-red-800" },
  weak: { label: "ضعيف", cls: "bg-red-100 text-red-800" },
  normal: { label: "عادي", cls: "bg-gray-100 text-gray-700" },
};

function Restaurants({ data }: { data: OwnerInsights }) {
  return (
    <Card className="flex-[3] rounded-2xl" style={{ minWidth: 420 }}>
      <CardHeader className="pb-2"><CardTitle className="text-lg font-extrabold">المطاعم</CardTitle></CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-right text-xs text-muted-foreground">
            <th className="p-1.5">المطعم</th><th className="p-1.5">طلبات</th><th className="p-1.5">انوصل</th><th className="p-1.5">انتظار عالمطعم</th><th className="p-1.5">تقييم</th><th className="p-1.5">رجعوا طلبوا</th><th className="p-1.5" />
          </tr></thead>
          <tbody>
            {data.restaurants.map((r) => (
              <tr key={r.name} className="border-t border-gray-100">
                <td className="p-1.5 font-bold">{r.name}</td>
                <td className="p-1.5">{n(r.orders)}</td>
                <td className="p-1.5">{pc(r.deliveredPercent)}</td>
                <td className={`p-1.5 font-bold ${r.flag === "slow" ? "text-red-700" : ""}`}>{r.pickupMinutes == null ? "—" : `${n(r.pickupMinutes)} د`}</td>
                <td className="p-1.5">{r.stars == null ? "—" : `${dec(r.stars)} (${n(r.ratings)})`}</td>
                <td className="p-1.5">{pc(r.repeatPercent)}</td>
                <td className="p-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${FLAG[r.flag].cls}`}>{FLAG[r.flag].label}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 text-xs text-muted-foreground">
          الوسيط العادي للانتظار عالمطعم: {data.overallPickupMinutes == null ? "—" : `${n(data.overallPickupMinutes)} د`}
          {data.hiddenRestaurants > 0 && ` · ${n(data.hiddenRestaurants)} مطعم مخفي لأنو عندو أقل من ١٠ طلبات`}
        </div>
        {data.idleRestaurants.length > 0 && (
          <div className="mt-2 text-xs text-muted-foreground">ما إجاهن ولا طلب من أسبوعين ({n(data.idleRestaurants.length)}): {data.idleRestaurants.join("، ")}</div>
        )}
      </CardContent>
    </Card>
  );
}

function Couriers({ data }: { data: OwnerInsights }) {
  const date = (iso: string | null) => {
    if (!iso) return "ما في";
    const d = new Date(iso);
    return d.getTime() < Date.now() ? "منتهي" : `لـ ${d.toLocaleDateString("ar-SY", { day: "numeric", month: "short" })}`;
  };
  return (
    <Card className="flex-[2] rounded-2xl" style={{ minWidth: 360 }}>
      <CardHeader className="pb-2"><CardTitle className="text-lg font-extrabold">المناديب</CardTitle></CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-right text-xs text-muted-foreground">
            <th className="p-1.5">المندوب</th><th className="p-1.5">بيقبل</th><th className="p-1.5">ترك طلب</th><th className="p-1.5">وصّل</th><th className="p-1.5">بالوقت</th><th className="p-1.5">اشتراك</th>
          </tr></thead>
          <tbody>
            {data.couriers.map((c) => (
              <tr key={c.id} className="border-t border-gray-100">
                <td className="p-1.5 font-bold">{c.name} {c.flag !== "normal" && <span className={`mr-1 rounded-full px-1.5 py-0.5 text-[10px] ${FLAG[c.flag].cls}`}>{FLAG[c.flag].label}</span>}</td>
                <td className={`p-1.5 font-bold ${c.acceptPercent != null && c.acceptPercent < 30 ? "text-red-700" : ""}`}>{pc(c.acceptPercent)}</td>
                <td className={`p-1.5 ${c.drops > 0 ? "text-red-700" : ""}`}>{n(c.drops)}</td>
                <td className="p-1.5">{n(c.delivered)}</td>
                <td className="p-1.5">{pc(c.onTimePercent)}</td>
                <td className="p-1.5 text-xs">{date(c.subscriptionEndsAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 text-xs text-muted-foreground">«بيقبل» = الطلبات يلي قبلها من يلي وصلتو</div>
      </CardContent>
    </Card>
  );
}

function Customers({ data }: { data: OwnerInsights }) {
  const c = data.customers;
  const box = (label: string, v: number | null, tone: string, sub?: string) => (
    <div className={`flex-1 rounded-xl p-3 ${tone}`} style={{ minWidth: 130 }}>
      <div className="text-xs">{label}</div>
      <div className="text-2xl font-extrabold">{pc(v)}</div>
      {sub && <div className="text-[11px] opacity-70">{sub}</div>}
    </div>
  );
  const ratio = c.repeatAfterGoodPercent != null && c.repeatAfterLatePercent != null && c.repeatAfterLatePercent > 0
    ? c.repeatAfterGoodPercent / c.repeatAfterLatePercent : null;
  return (
    <Card className="flex-1 rounded-2xl" style={{ minWidth: 340 }}>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg font-extrabold">الزبائن بيرجعوا؟</CardTitle>
        <div className="text-xs text-muted-foreground">زبائن هالفترة: {n(c.newCustomers)} جديد و{n(c.returningCustomers)} راجع</div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {box("رجعوا طلبوا خلال شهر", c.repeat30Percent, "bg-gray-50", `من ${n(c.cohortSize)} زبون جديد`)}
          {box("أول طلب وصل منيح", c.repeatAfterGoodPercent, "bg-green-50 text-green-800", `${n(c.goodFirst)} زبون`)}
          {box("أول طلب تأخر", c.repeatAfterLatePercent, "bg-amber-50 text-amber-800", `${n(c.lateFirst)} زبون`)}
          {box("أول طلب انلغى", c.repeatAfterCancelPercent, "bg-red-50 text-red-800", `${n(c.cancelledFirst)} زبون`)}
        </div>
        <div className="text-sm text-muted-foreground">
          {ratio != null && ratio >= 1.3
            ? <>الزبون يلي أول طلب إلو وصل منيح بيرجع <b className="text-foreground">{dec(ratio)} أضعاف</b>. أول طلب هو أهم طلب.</>
            : "الزبائن الجداد يلي أول طلب إلهن صار قبل شهر، ومين منهن طلب مرة تانية."}
        </div>
      </CardContent>
    </Card>
  );
}

function Money({ data }: { data: OwnerInsights }) {
  const m = data.current.money;
  const p = data.previous.money;
  const row = (label: string, now: number, was: number, goodWhenUp: boolean, muted = false) => (
    <div className="flex items-center gap-2 border-b border-gray-100 pb-2 text-sm">
      <span className={`flex-1 ${muted ? "text-gray-400" : ""}`}>{label}</span>
      <b className={muted ? "text-gray-400" : ""}>{n(now)}</b>
      <span className="w-28 text-left">{!muted && <Trend now={now} was={was} goodWhenUp={goodWhenUp} />}</span>
    </div>
  );
  return (
    <Card className="flex-1 rounded-2xl" style={{ minWidth: 340 }}>
      <CardHeader className="pb-2"><CardTitle className="text-lg font-extrabold">المصاري</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {row("اشتراكات المناديب", m.courierSubscriptions, p.courierSubscriptions, true)}
        {row("اشتراكات الزبائن", m.customerSubscriptions, p.customerSubscriptions, true)}
        {row("كلفة العروض والخصومات", m.discounts, p.discounts, false)}
        <div className="flex items-center gap-2 border-b border-gray-100 pb-2 text-sm">
          <span className="flex-1">دخلنا لكل طلب انوصل</span><b>{dec(m.revenuePerDelivered)}</b>
          <span className="w-28 text-left"><Trend now={m.revenuePerDelivered} was={p.revenuePerDelivered} /></span>
        </div>
        {row("أجرة التوصيل (للمناديب)", m.deliveryFees, p.deliveryFees, true, true)}
        <div className="text-xs text-muted-foreground">أجرة التوصيل للمندوب، مو دخل إلنا. منحطها للمعلومة بس.</div>
      </CardContent>
    </Card>
  );
}

function Tiles({ data }: { data: OwnerInsights }) {
  const c = data.current;
  const p = data.previous;
  const tile = (label: string, value: string, note: React.ReactNode, warn: boolean) => (
    <Card className="rounded-2xl">
      <CardContent className="pt-5">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className={`text-2xl font-extrabold ${warn ? "text-amber-700" : ""}`}>{value}</div>
        <div className="text-[11px] text-muted-foreground">{note}</div>
      </CardContent>
    </Card>
  );
  const touched = share(c.funnel.adminTouched, c.funnel.placed);
  const support = c.funnel.placed > 0 ? (c.supportTickets / c.funnel.placed) * 100 : null;
  const supportWas = p.funnel.placed > 0 ? (p.supportTickets / p.funnel.placed) * 100 : null;
  const oldShare = share(c.oldAppOrders, c.funnel.placed);
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
      {tile("طلبات احتاجت تدخّل منا", pc(touched), "الحد المقبول ٣٠٪", touched != null && touched > 30)}
      {tile("شكاوي لكل ١٠٠ طلب", dec(support), <Trend now={support} was={supportWas} goodWhenUp={false} />, false)}
      {tile("طلبات من النسخ القديمة", pc(oldShare), "منسكّر عليها لما تنزل تحت ٥٪", oldShare != null && oldShare > 5)}
      {tile("طلبات من الدليل", n(c.directoryOrders), <Trend now={c.directoryOrders} was={p.directoryOrders} />, false)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function DataRoom() {
  const qc = useQueryClient();
  const [unlocked, setUnlocked] = useState(() => !!getOwnerPassword());
  const [days, setDays] = useState<number>(7);
  const insights = useQuery({
    queryKey: ["admin", "owner", "insights", days],
    queryFn: () => api.getOwnerInsights(days),
    enabled: unlocked,
    retry: false,
    staleTime: 5 * 60_000,
  });

  const err = insights.error instanceof Error ? insights.error.message : null;
  if (!unlocked || err === "owner_password_wrong" || err === "owner_password_not_set") {
    return (
      <OwnerLock
        onUnlocked={() => {
          setUnlocked(true);
          qc.invalidateQueries({ queryKey: ["admin", "owner"] });
        }}
      />
    );
  }

  const lock = () => {
    setOwnerPasswordSession(null);
    qc.removeQueries({ queryKey: ["admin", "owner", "insights"] });
    setUnlocked(false);
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold">غرفة البيانات</h1>
          <div className="text-sm text-muted-foreground">وين ضعفنا ووين قوتنا · كل رقم مقارن بالفترة يلي قبلها</div>
        </div>
        <div className="flex gap-1 rounded-full border bg-white p-1 text-sm">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setDays(p.value)}
              className={`rounded-full px-4 py-1.5 ${days === p.value ? "bg-red-100 font-extrabold text-red-700" : "text-gray-600"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={lock}><Lock className="ml-1 h-4 w-4" />سكّر</Button>
      </div>

      {insights.isLoading && <div className="p-10 text-center text-sm text-muted-foreground">عم نحسب الأرقام…</div>}
      {err && <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{err}</div>}
      {insights.data && (
        <>
          <Verdicts data={insights.data} />
          <div className="flex flex-wrap gap-4"><Funnel data={insights.data} /><Time data={insights.data} /></div>
          <Hours data={insights.data} />
          <div className="flex flex-wrap items-start gap-4"><Restaurants data={insights.data} /><Couriers data={insights.data} /></div>
          <div className="flex flex-wrap gap-4"><Customers data={insights.data} /><Money data={insights.data} /></div>
          <Tiles data={insights.data} />
        </>
      )}
    </div>
  );
}
