import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, ChevronDown } from "lucide-react";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

// Pieces shared by «التشغيل المباشر» and «تفاصيل الطلب».

export const STATUS_LABEL: Record<string, string> = {
  scheduled: "مجدول",
  searching: "عم يدوّر",
  accepted: "المندوب رايح عالمطعم",
  picked_up: "استلم الطلب",
  on_way: "بالطريق للزبون",
  delivered: "انوصل",
  cancelled: "انلغى",
};

export const money = (n: number | null) => (n == null ? "" : `${Math.round(n).toLocaleString("en-US")} ل.س`);

export function minutesAgo(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
}

export function since(iso: string): string {
  const m = minutesAgo(iso);
  if (m < 1) return "هلق";
  if (m < 60) return `من ${m} د`;
  const h = Math.floor(m / 60);
  return `من ${h} س${m % 60 ? ` و${m % 60} د` : ""}`;
}

/** Invalidate everything a live action can change. */
export function useRefreshLive() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["admin", "ops"] });
    void qc.invalidateQueries({ queryKey: ["admin", "sla-alerts"] });
  };
}

export function CallLink({ phone, label, className, variant = "outline" }: { phone: string | null; label?: string; className?: string; variant?: "outline" | "round" }) {
  if (!phone) return null;
  if (variant === "round") {
    return (
      <a href={`tel:${phone}`} aria-label={label ?? `اتصل ${phone}`} title={phone}
        className={cn("flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-[1.5px] border-red-300 bg-card text-red-700 hover:bg-red-50", className)}>
        <Phone size={17} aria-hidden="true" />
      </a>
    );
  }
  return (
    <a href={`tel:${phone}`} title={phone}
      className={cn("flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-red-600 px-4 text-[15px] font-extrabold text-red-700 hover:bg-red-50", className)}>
      <Phone size={17} aria-hidden="true" />{label ?? "اتصل"}
    </a>
  );
}

export function OrderedButton({ orderId, className }: { orderId: string; className?: string }) {
  const { toast } = useToast();
  const refresh = useRefreshLive();
  const m = useMutation({
    mutationFn: () => api.markOrderedFromRestaurant(orderId),
    onSuccess: () => { toast({ title: "تمام، المناديب رح يعرفوا إنو الطلب مطلوب من المطعم" }); refresh(); },
    onError: (e: Error) => {
      toast({ title: e.message === "courier_took_it" ? "قبلو مندوب قبلكن، هو بيتواصل مع المطعم" : "ما انحفظ، جرّب مرة تانية", variant: "destructive" });
      refresh();
    },
  });
  return (
    <button type="button" disabled={m.isPending} onClick={() => m.mutate()}
      className={cn("h-11 rounded-xl bg-green-700 px-4 text-[15px] font-extrabold text-white hover:bg-green-800 disabled:opacity-60", className)}>
      طلبناه من المطعم
    </button>
  );
}

/**
 * «حوّل لـ…»: the nearest free courier is the button itself; the arrow opens
 * the others. One tap for the usual case.
 */
export function AssignButton({ orderId, className }: { orderId: string; className?: string }) {
  const { toast } = useToast();
  const refresh = useRefreshLive();
  const [open, setOpen] = useState(false);
  const options = useQuery({
    queryKey: ["admin", "ops", "courier-options", orderId],
    queryFn: () => api.getCourierOptions(orderId),
    refetchInterval: 15_000,
  });
  const assign = useMutation({
    mutationFn: (courierId: string) => api.assignOrder(orderId, courierId),
    onSuccess: () => { toast({ title: "انحوّل الطلب للمندوب" }); setOpen(false); refresh(); },
    onError: () => { toast({ title: "ما انحوّل: يمكن صار مع مندوب أو المندوب معو طلب", variant: "destructive" }); refresh(); },
  });
  const list = options.data?.options ?? [];
  const best = list.find((o) => o.canTake);
  const label = options.isLoading ? "عم نجيب المناديب…" : best
    ? `حوّل لـ${best.name}${best.distanceKm != null ? ` · ${best.distanceKm} كم` : ""}`
    : "ما في مندوب فاضي";
  return (
    <div className={cn("relative", className)}>
      <div className="flex h-11 overflow-hidden rounded-xl bg-red-600 text-white">
        <button type="button" className="flex-1 px-3 text-[15px] font-extrabold hover:bg-red-700 disabled:opacity-60"
          disabled={!best || assign.isPending} onClick={() => best && assign.mutate(best.id)}>
          {label}
        </button>
        <button type="button" aria-label="مناديب تانيين" aria-expanded={open} onClick={() => setOpen((v) => !v)}
          className="border-r border-red-500 px-2.5 hover:bg-red-700">
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="absolute left-0 right-0 top-12 z-20 max-h-72 overflow-y-auto rounded-xl border bg-card p-1 shadow-xl">
          {list.length === 0 && <div className="p-3 text-sm text-muted-foreground">ما في مناديب متصلين هلق</div>}
          {list.map((o) => (
            <button key={o.id} type="button" disabled={!o.canTake || assign.isPending} onClick={() => assign.mutate(o.id)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-right text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50">
              <span className={`h-2 w-2 rounded-full ${o.canTake ? "bg-green-500" : "bg-amber-500"}`} />
              <span className="flex-1 font-bold">{o.name}</span>
              <span className="text-muted-foreground">{o.distanceKm != null ? `${o.distanceKm} كم` : "بلا موقع"}</span>
              <span className={o.canTake ? "font-bold text-green-700" : "font-bold text-amber-700"}>{o.canTake ? "فاضي" : "معو طلب"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
