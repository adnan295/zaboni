import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

/** «لسا شغّال؟»: the automatic check on couriers left switched on (api-server lib/courierPresence). */
export default function PresenceCheckCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({ queryKey: ["admin", "presence-check"], queryFn: api.getPresenceCheck });
  const save = useMutation({
    mutationFn: api.setPresenceCheck,
    onSuccess: (v) => {
      qc.setQueryData(["admin", "presence-check"], v);
      toast({ title: v.enabled ? "فحص الحضور شغّال" : "فحص الحضور مطفي" });
    },
    onError: () => toast({ title: "ما انحفظ، جرّب مرة تانية", variant: "destructive" }),
  });
  if (!data) return null;
  return (
    <Card className="shadow-sm">
      <CardContent className="flex flex-wrap items-center gap-3 py-3 text-sm">
        <Switch checked={data.enabled} disabled={save.isPending} onCheckedChange={(enabled) => save.mutate(enabled)} />
        <div className="font-semibold">«لسا شغّال؟» للمناديب الناسيين زرّهن شغّال</div>
        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${data.enabled ? "bg-green-100 text-green-800" : "bg-slate-200 text-slate-700"}`}>
          {data.enabled ? "شغّال" : "مطفي"}
        </span>
        <div className="basis-full text-xs text-muted-foreground">
          المندوب يلي زرّو شغّال وما معو طلب، وتطبيقو ما حكى معنا من {data.askAfterMinutes % 60 === 0 ? `${data.askAfterMinutes / 60} ساعات` : `${data.askAfterMinutes} دقيقة`}، بيوصلو إشعار «لسا شغّال؟».
          إذا فتح التطبيق بيضل متصل، وإذا ما رد خلال {data.answerWithinMinutes} دقايق منطفّيلو الزر وبيوصلو إشعار إنو انطفى.
        </div>
      </CardContent>
    </Card>
  );
}
