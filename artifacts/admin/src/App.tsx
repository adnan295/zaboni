import { useState, useEffect } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getAdminToken } from "@/lib/api";
import Login from "@/pages/Login";
import Layout from "@/components/Layout";
import Dashboard from "@/pages/Dashboard";
import Restaurants from "@/pages/Restaurants";
import Orders from "@/pages/Orders";
import Users from "@/pages/Users";
import Couriers from "@/pages/Couriers";
import Ratings from "@/pages/Ratings";
import Promos from "@/pages/Promos";
import Notifications from "@/pages/Notifications";
import Financial from "@/pages/Financial";
import DeliveryZones from "@/pages/DeliveryZones";
import CoverageArea from "@/pages/CoverageArea";
import WorkZones from "@/pages/WorkZones";
import Subscriptions from "@/pages/Subscriptions";
import Settings from "@/pages/Settings";
import CourierApplications from "@/pages/CourierApplications";
import Content from "@/pages/Content";
import Categories from "@/pages/Categories";
import RestaurantOrder from "@/pages/RestaurantOrder";
import LiveMap from "@/pages/LiveMap";
import ChatMonitor from "@/pages/ChatMonitor";
import WhatsApp from "@/pages/WhatsApp";
import Crashes from "@/pages/Crashes";
import BusinessReports from "@/pages/BusinessReports";
import DataRoom from "@/pages/DataRoom";
import LiveOps from "@/pages/LiveOps";
import Today from "@/pages/Today";
import CallLine from "@/pages/CallLine";
import Stamps from "@/pages/Stamps";
import Directory from "@/pages/Directory";
import Kitchen from "@/pages/Kitchen";
import HomeSections from "@/pages/HomeSections";
import RestaurantAccounts from "@/pages/RestaurantAccounts";
import RestaurantPerformance from "@/pages/RestaurantPerformance";
import ChurnAnalysis from "@/pages/ChurnAnalysis";
import CancellationAnalysis from "@/pages/CancellationAnalysis";
import CourierPerformancePage from "@/pages/CourierPerformance";
import FlashDeals from "@/pages/FlashDeals";
import Loyalty from "@/pages/Loyalty";
import CustomerSubscriptions from "@/pages/CustomerSubscriptions";
import CustomerSupport from "@/pages/CustomerSupport";
import Referrals from "@/pages/Referrals";
import SubscriptionRequests from "@/pages/SubscriptionRequests";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
    },
  },
});

function Router({ onLogout }: { onLogout: () => void }) {
  return (
    <Layout onLogout={onLogout}>
      <Switch>
        <Route path="/" component={LiveOps} />
        <Route path="/today" component={Today} />
        <Route path="/classic" component={Dashboard} />
        <Route path="/restaurants" component={Restaurants} />
        <Route path="/orders" component={Orders} />
        <Route path="/couriers" component={Couriers} />
        <Route path="/users" component={Users} />
        <Route path="/ratings" component={Ratings} />
        <Route path="/promos" component={Promos} />
        <Route path="/notifications" component={Notifications} />
        <Route path="/financial" component={Financial} />
        <Route path="/delivery-zones" component={DeliveryZones} />
        <Route path="/coverage-area" component={CoverageArea} />
        <Route path="/work-zones" component={WorkZones} />
        <Route path="/subscriptions" component={Subscriptions} />
        <Route path="/settings" component={Settings} />
        <Route path="/courier-applications" component={CourierApplications} />
        <Route path="/content" component={Content} />
        <Route path="/categories" component={Categories} />
        <Route path="/restaurant-order" component={RestaurantOrder} />
        <Route path="/live-map" component={LiveMap} />
        <Route path="/chats" component={ChatMonitor} />
        <Route path="/whatsapp" component={WhatsApp} />
        <Route path="/crashes" component={Crashes} />
        <Route path="/call-line" component={CallLine} />
        <Route path="/stamps" component={Stamps} />
        <Route path="/directory" component={Directory} />
        <Route path="/reports" component={BusinessReports} />
        <Route path="/data-room" component={DataRoom} />
        <Route path="/kitchen" component={Kitchen} />
        <Route path="/home-sections" component={HomeSections} />
        <Route path="/restaurant-accounts" component={RestaurantAccounts} />
        <Route path="/restaurant-performance" component={RestaurantPerformance} />
        <Route path="/churn" component={ChurnAnalysis} />
        <Route path="/cancellation" component={CancellationAnalysis} />
        <Route path="/courier-performance" component={CourierPerformancePage} />
        <Route path="/flash-deals" component={FlashDeals} />
        <Route path="/loyalty" component={Loyalty} />
        <Route path="/customer-subscriptions" component={CustomerSubscriptions} />
        <Route path="/customer-support" component={CustomerSupport} />
        <Route path="/referrals" component={Referrals} />
        <Route path="/subscription-requests" component={SubscriptionRequests} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  const [authed, setAuthed] = useState<boolean>(() => !!getAdminToken());

  useEffect(() => {
    if (!getAdminToken()) setAuthed(false);
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            {authed ? (
              <Router
                onLogout={() => {
                  setAuthed(false);
                  queryClient.clear();
                }}
              />
            ) : (
              <Login onLogin={() => setAuthed(true)} />
            )}
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
