/** Sidebar headings, in order. «top» has no heading. */
export const navigationSections = [
  { id: "top", label: "" },
  { id: "work", label: "الشغل" },
  { id: "grow", label: "النمو" },
  { id: "system", label: "النظام" },
  { id: "owner", label: "إلك لحالك" },
] as const;

export const navigationGroups = [
  {
    "id": "live",
    "section": "top",
    "label": "التشغيل المباشر",
    "description": "الطلبات يلي بدها إيدك هلق",
    "icon": "Activity",
    "items": [
      {
        "href": "/",
        "label": "مباشر"
      },
      {
        "href": "/live-map",
        "label": "الخريطة الحية"
      },
      {
        "href": "/classic",
        "label": "اللوحة القديمة"
      }
    ]
  },
  {
    "id": "today",
    "section": "top",
    "label": "اليوم",
    "description": "أرقام اليوم وشو بانتظارك",
    "icon": "CalendarDays",
    "items": [
      {
        "href": "/today",
        "label": "اليوم"
      }
    ]
  },
  {
    "id": "orders",
    "section": "work",
    "label": "الطلبات",
    "description": "متابعة الطلب من إنشائه إلى التسليم",
    "icon": "Package",
    "items": [
      {
        "href": "/orders",
        "label": "الطلبات"
      },
      {
        "href": "/chats",
        "label": "المحادثات"
      },
      {
        "href": "/cancellation",
        "label": "تحليل الإلغاءات"
      }
    ]
  },
  {
    "id": "restaurants",
    "section": "work",
    "label": "المطاعم والدليل",
    "description": "الشركاء وقوائمهم وأماكن الدليل",
    "icon": "Building2",
    "items": [
      {
        "href": "/restaurants",
        "label": "المطاعم"
      },
      {
        "href": "/directory",
        "label": "الدليل"
      },
      {
        "href": "/restaurant-accounts",
        "label": "حسابات المطاعم"
      },
      {
        "href": "/restaurant-performance",
        "label": "أداء المطاعم"
      },
      {
        "href": "/kitchen",
        "label": "بيتي وصحّي"
      }
    ]
  },
  {
    "id": "drivers",
    "section": "work",
    "label": "المناديب",
    "description": "المناديب واشتراكاتهم وأداؤهم",
    "icon": "Bike",
    "items": [
      {
        "href": "/couriers",
        "label": "المندوبون"
      },
      {
        "href": "/courier-applications",
        "label": "طلبات الانضمام"
      },
      {
        "href": "/subscription-requests",
        "label": "طلبات الاشتراك"
      },
      {
        "href": "/subscriptions",
        "label": "الاشتراكات"
      },
      {
        "href": "/courier-performance",
        "label": "أداء السائقين"
      }
    ]
  },
  {
    "id": "customers",
    "section": "work",
    "label": "الزبائن والدعم",
    "description": "الزبائن والدعم واشتراكاتهم",
    "icon": "Headphones",
    "items": [
      {
        "href": "/users",
        "label": "المستخدمون"
      },
      {
        "href": "/customer-support",
        "label": "دعم العملاء"
      },
      {
        "href": "/churn",
        "label": "العملاء الغائبون"
      },
      {
        "href": "/customer-subscriptions",
        "label": "اشتراكات العملاء"
      },
      {
        "href": "/referrals",
        "label": "الإحالات والمحافظ"
      }
    ]
  },
  {
    "id": "marketing",
    "section": "grow",
    "label": "التسويق والعروض",
    "description": "العروض وشكل التطبيق",
    "icon": "Sparkles",
    "items": [
      {
        "href": "/promos",
        "label": "أكواد الخصم"
      },
      {
        "href": "/flash-deals",
        "label": "عروض فلاش"
      },
      {
        "href": "/stamps",
        "label": "اطلب واربح"
      },
      {
        "href": "/notifications",
        "label": "الإشعارات"
      },
      {
        "href": "/content",
        "label": "المحتوى"
      },
      {
        "href": "/home-sections",
        "label": "أقسام الرئيسية"
      },
      {
        "href": "/restaurant-order",
        "label": "ترتيب المطاعم"
      },
      {
        "href": "/categories",
        "label": "التصنيفات"
      }
    ]
  },
  {
    "id": "reports",
    "section": "grow",
    "label": "التقارير",
    "description": "الأداء والإيرادات والتقييمات",
    "icon": "TrendingUp",
    "items": [
      {
        "href": "/reports",
        "label": "تقارير القرار"
      },
      {
        "href": "/financial",
        "label": "التقارير المالية"
      },
      {
        "href": "/ratings",
        "label": "التقييمات"
      }
    ]
  },
  {
    "id": "settings",
    "section": "system",
    "label": "الإعدادات",
    "description": "إعدادات التشغيل والتطبيق والاتصال",
    "icon": "Settings",
    "items": [
      {
        "href": "/settings",
        "label": "الإعدادات"
      },
      {
        "href": "/whatsapp",
        "label": "واتساب"
      },
      {
        "href": "/call-line",
        "label": "هاتف الإدارة"
      },
      {
        "href": "/delivery-zones",
        "label": "نطاقات التوصيل"
      },
      {
        "href": "/coverage-area",
        "label": "منطقة التغطية"
      },
      {
        "href": "/work-zones",
        "label": "مناطق العمل"
      },
      {
        "href": "/crashes",
        "label": "أعطال التطبيق"
      }
    ]
  },
  {
    "id": "owner",
    "section": "owner",
    "label": "غرفة البيانات",
    "description": "وين ضعفنا ووين قوتنا",
    "icon": "Lock",
    "items": [
      {
        "href": "/data-room",
        "label": "غرفة البيانات"
      }
    ]
  }
] as const;

export function findNavigation(path: string) {
  const clean = path.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  for (const group of navigationGroups) {
    const item = group.items.find(item => item.href === clean);
    if (item) return { group, item };
  }
  return null;
}
export function searchNavigation(query: string) {
  const normalize = (value: string) => value.normalize("NFKD").replace(/[\u064b-\u065f\u0670]/g, "").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي").trim().toLowerCase();
  const term = normalize(query);
  return term ? navigationGroups.flatMap(group => group.items.map(item => ({...item, groupLabel: group.label}))).filter(item => normalize(item.label+" "+item.groupLabel).includes(term)) : [];
}
