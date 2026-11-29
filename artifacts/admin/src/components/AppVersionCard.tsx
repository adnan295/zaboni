import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

const VERSION = /^\d+\.\d+\.\d+$/;

/**
 * App updates (api-server lib/appVersion). Apps before 1.0.23 are refused only with «منع النسخ القديمة جداً».
 *  • «أحدث نسخة»: apps older than it suggest updating once («بعدين» closes it).
 *  • «تحديث إجباري»: emergency only — apps below it show an update page and cannot order.
 */
export default function AppVersionCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({ queryKey: ["admin", "app-version"], queryFn: api.getAppVersion });
  const [latest, setLatest] = useState<string | null>(null);
  const [min, setMin] = useState<string | null>(null);
  const { data: stats } = useQuery({ queryKey: ["admin", "app-version-stats"], queryFn: api.getAppVersionStats, refetchInterval: 5 * 60_000 });
  const [remindText, setRemindText] = useState<string | null>(null);
  const { data: legacyWa } = useQuery({ queryKey: ["admin", "legacy-whatsapp"], queryFn: api.getLegacyWhatsapp, refetchInterval: 5 * 60_000 });
  const saveLegacyWa = useMutation({
    mutationFn: api.saveLegacyWhatsapp,
    onSuccess: (v) => { qc.setQueryData(["admin", "legacy-whatsapp"], v); toast({ title: v.enabled ? "رسالة الواتساب للقدام شغّالة" : "رسالة الواتساب للقدام مطفية" }); },
    onError: () => toast({ title: "ما انحفظ", variant: "destructive" }),
  });
  const remind = useMutation({
    mutationFn: api.remindOldApps,
    onSuccess: (r) => { setRemindText(null); toast({ title: r.users ? `انبعت لـ ${r.users} زبون (وصل لـ ${r.sentCount} جهاز)` : "ما في حدا على نسخة قديمة" }); },
    onError: () => toast({ title: "ما انبعت", variant: "destructive" }),
  });
  const save = useMutation({
    mutationFn: api.saveAppVersion,
    onSuccess: (v) => { qc.setQueryData(["admin", "app-version"], v); setLatest(null); setMin(null); toast({ title: "انحفظ" }); },
    onError: () => toast({ title: "ما انحفظ: اكتب النسخة متل 1.0.23", variant: "destructive" }),
  });
  if (!data) return null;
  const l = latest ?? data.latest ?? "", m = min ?? data.version;
  const valid = (!l || VERSION.test(l)) && VERSION.test(m);
  const dirty = l !== (data.latest ?? "") || m !== data.version;
  const body = (over: Partial<typeof data> = {}) => ({ enabled: data.enabled, version: m, ...(l ? { latest: l } : {}), blockLegacy: data.blockLegacy === true, ...over });
  const newer = stats ? stats.total - stats.old : 0;
  return (
    <Card className="shadow-sm">
      <CardContent className="py-3 flex flex-wrap items-center gap-3 text-sm">
        <div className="font-semibold">تحديث التطبيق</div>
        <span className="text-muted-foreground">أحدث نسخة بالمتاجر:</span>
        <input value={l} onChange={(e) => setLatest(e.target.value.trim())} placeholder="1.0.23" dir="ltr" className="w-24 border rounded-md px-2 py-1 bg-background" />
        <span className="text-xs text-muted-foreground">(الأقدم منها بتطلعلو رسالة «في نسخة جديدة» مرة وحدة)</span>
        <div className="flex items-center gap-2 mr-auto">
          <Switch checked={data.enabled} onCheckedChange={(enabled) => save.mutate(body({ enabled }))} disabled={save.isPending} />
          <span className={data.enabled ? "font-bold text-red-700" : "text-muted-foreground"}>تحديث إجباري (للطوارئ بس) لأقل من</span>
          <input value={m} onChange={(e) => setMin(e.target.value.trim())} dir="ltr" className="w-24 border rounded-md px-2 py-1 bg-background" />
          {dirty && <Button size="sm" disabled={!valid || save.isPending} onClick={() => save.mutate(body())}>حفظ</Button>}
        </div>
        <div className="basis-full text-xs text-muted-foreground">
          التحديث الإجباري بيأثّر بس على نسخ 1.0.23 وما بعد. النسخ الأقدم إلها المفتاح تحت.
        </div>
        <div className="basis-full flex flex-wrap items-center gap-3 border-t pt-3">
          <span className="text-muted-foreground">الزبائن آخر 30 يوم:</span>
          {stats ? (
            <span>
              <b className={stats.old ? "text-amber-700" : ""}>{stats.old}</b> على نسخة قديمة جداً (قبل 1.0.23) · <b>{newer}</b> على نسخة جديدة
            </span>
          ) : <span className="text-muted-foreground">…</span>}
          <Button size="sm" variant="outline" disabled={!stats?.old || remindText !== null}
            onClick={() => setRemindText("نزلت نسخة جديدة من زبوني فيها متابعة الطلب خطوة بخطوة. افتح Google Play أو App Store وحدّث زبوني، أو من zaboni.site/download 🙏")}>
            ذكّر أصحاب النسخ القديمة
          </Button>
          <div className="flex items-center gap-2 mr-auto">
            <Switch checked={data.blockLegacy === true} disabled={save.isPending}
              onCheckedChange={(blockLegacy) => save.mutate(body({ blockLegacy }))} />
            <span className={data.blockLegacy ? "font-bold text-red-700" : "text-muted-foreground"}>منع النسخ القديمة جداً من الطلب</span>
          </div>
          {remindText !== null && (
            <div className="basis-full flex flex-wrap items-start gap-2">
              <textarea value={remindText} onChange={(e) => setRemindText(e.target.value)} rows={2}
                className="flex-1 min-w-[260px] border rounded-md px-2 py-1 bg-background text-sm" />
              <Button size="sm" disabled={!remindText.trim() || remind.isPending}
                onClick={() => remind.mutate({ title: "📲 حدّث زبوني", body: remindText.trim() })}>
                {remind.isPending ? "عم يبعت…" : `ابعت لـ ${stats?.old ?? 0} زبون`}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRemindText(null)}>إلغاء</Button>
            </div>
          )}
          {legacyWa && (
            <div className="basis-full flex flex-wrap items-center gap-2">
              <Switch checked={legacyWa.enabled} disabled={saveLegacyWa.isPending}
                onCheckedChange={(enabled) => saveLegacyWa.mutate({ enabled })} />
              <span className={legacyWa.enabled ? "font-semibold text-green-700" : "text-muted-foreground"}>
                رسالة واتساب للقدام لما يصير طلبهم «عم يتحضّر»
              </span>
              <span className="text-xs text-muted-foreground">
                (بتشرحلهم ليش شاشتهم بتقول «يتم البحث عن مندوب» وفيها رابط zaboni.site/download · مرة بالأسبوع لكل زبون و30 رسالة باليوم بالكتير · انبعتت لـ {legacyWa.sentLast7Days} آخر 7 أيام)
              </span>
            </div>
          )}
          <div className="basis-full text-xs text-muted-foreground">
            العدّ بلّش من هلق: كل زبون بينحسب أول ما يفتح التطبيق. لما يكون المنع شغّال، يلي عندو نسخة قبل 1.0.23 بيتفرّج عادي،
            بس لما يبعت طلب بيطلعلو «نسخة التطبيق عندك قديمة. حدّث زبوني من المتجر لتقدر تطلب 🙏». المناديب ما بيتأثروا.
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
