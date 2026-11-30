import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import TodayPulse from "@/components/TodayPulse";
import WhatsAppStatusCard from "@/components/WhatsAppStatusCard";
import BackupStatusCard from "@/components/BackupStatusCard";

// «اليوم»: today's pulse for the staff (numbers vs yesterday, what is waiting
// for someone), the orders hour by hour, and whether the system is healthy.
// Not the owner's analysis: that is «غرفة البيانات».

const card = "rounded-2xl bg-card p-5 shadow-[0_1px_2px_rgba(17,24,39,.06),0_4px_12px_rgba(17,24,39,.05)]";

function Hourly() {
  const { data } = useQuery({ queryKey: ["admin", "today"], queryFn: api.getToday, refetchInterval: 30_000 });
  if (!data) return null;
  const hours = data.hourly;
  const max = Math.max(1, ...hours);
  const peak = hours.indexOf(Math.max(...hours));
  const nowHour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Damascus" })) % 24;
  return (
    <section className={`${card} space-y-3`}>
      <div className="flex items-baseline gap-2">
        <h2 className="flex-1 text-lg font-extrabold">الطلبات حسب الساعة</h2>
        {hours[peak]! > 0 && <span className="text-[13px] text-muted-foreground">الذروة الساعة {peak}:00 · {hours[peak]} طلب</span>}
      </div>
      <div className="flex h-44 items-end gap-1 border-b" role="img" aria-label={`طلبات اليوم لكل ساعة، أعلاها الساعة ${peak}`}>
        {hours.map((n, h) => (
          <div key={h} className="flex h-full flex-1 flex-col items-center justify-end" title={`الساعة ${h}: ${n} طلب`}>
            <div className="w-full rounded-t-md" style={{ height: `${(n / max) * 100}%`, minHeight: n > 0 ? 3 : 0, background: h === peak ? "#DC2626" : h > nowHour ? "#F3F4F6" : "#FCA5A5" }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground"><span>12 بالليل</span><span>6 الصبح</span><span>12 الضهر</span><span>6 المسا</span><span>11</span></div>
    </section>
  );
}

export default function Today() {
  return (
    <div className="space-y-5" dir="rtl">
      <TodayPulse />
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[2_1_480px]"><Hourly /></div>
        <aside className="min-w-0 flex-[1_1_300px] space-y-3">
          <h2 className="text-base font-extrabold">صحة النظام</h2>
          <WhatsAppStatusCard />
          <BackupStatusCard />
        </aside>
      </div>
    </div>
  );
}
