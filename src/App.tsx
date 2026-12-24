import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { ScrollToTop } from "./components/ScrollToTop";
import { AuthProvider } from "./state/AuthProvider";
import { useAuth } from "./state/authContext";
import { ProductProvider } from "./state/ProductProvider";
import { WishlistProvider } from "./state/WishlistProvider";
import { StorePreferencesProvider } from "./state/StorePreferencesProvider";
import { getAppBasename } from "./lib/navigation";

const AccountPage = lazy(() => import("./pages/AccountPage").then((module) => ({ default: module.AccountPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((module) => ({ default: module.SettingsPage })));
const AuthCallbackPage = lazy(() => import("./pages/AuthPage").then((module) => ({ default: module.AuthCallbackPage })));
const AuthPage = lazy(() => import("./pages/AuthPage").then((module) => ({ default: module.AuthPage })));
const PasswordUpdatePage = lazy(() => import("./pages/AuthPage").then((module) => ({ default: module.PasswordUpdatePage })));
const AdminModerationPage = lazy(() => import("./pages/PublisherPages").then((module) => ({ default: module.AdminModerationPage })));
const AdminAdsensePage = lazy(() => import("./pages/AdminAdsensePage").then((module) => ({ default: module.AdminAdsensePage })));
const PublisherDashboardPage = lazy(() => import("./pages/PublisherPages").then((module) => ({ default: module.PublisherDashboardPage })));
const PublisherSubmissionPage = lazy(() => import("./pages/PublisherPages").then((module) => ({ default: module.PublisherSubmissionPage })));
const PublisherReleasesPage = lazy(() => import("./pages/PublisherReleasesPage").then((module) => ({ default: module.PublisherReleasesPage })));
const CatalogPage = lazy(() => import("./pages/CatalogPage").then((module) => ({ default: module.CatalogPage })));
const HomePage = lazy(() => import("./pages/HomePage").then((module) => ({ default: module.HomePage })));
const InfoPage = lazy(() => import("./pages/InfoPage").then((module) => ({ default: module.InfoPage })));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage").then((module) => ({ default: module.NotFoundPage })));
const ProductPage = lazy(() => import("./pages/ProductPage").then((module) => ({ default: module.ProductPage })));
const PublisherPaymentsPage = lazy(() => import("./pages/PaymentPages").then((module) => ({ default: module.PublisherPaymentsPage })));
const ExternalCheckoutGuidePage = lazy(() => import("./pages/PaymentPages").then((module) => ({ default: module.ExternalCheckoutGuidePage })));
const PurchasesPage = lazy(() => import("./pages/PaymentPages").then((module) => ({ default: module.PurchasesPage })));
const PaymentReturnPage = lazy(() => import("./pages/PaymentPages").then((module) => ({ default: module.PaymentReturnPage })));
const AdminPaymentsPage = lazy(() => import("./pages/PaymentPages").then((module) => ({ default: module.AdminPaymentsPage })));
const WishlistPage = lazy(() => import("./pages/WishlistPage").then((module) => ({ default: module.WishlistPage })));
const WhyAdsPage = lazy(() => import("./pages/WhyAdsPage").then((module) => ({ default: module.WhyAdsPage })));
const WhoIsSoftyPage = lazy(() => import("./pages/WhoIsSoftyPage").then((module) => ({ default: module.WhoIsSoftyPage })));
const BrandSpotlightPage = lazy(() => import("./pages/BrandSpotlightPage").then((module) => ({ default: module.BrandSpotlightPage })));
const RouteAdPlacement = lazy(() => import("./components/AdSlot").then((module) => ({ default: module.RouteAdPlacement })));

function RequireAuth() {
  const { configured, ready, user } = useAuth();
  const location = useLocation();
  if (!configured) return <Navigate to="/auth" replace state={{ from: location }} />;
  if (!ready) return <main className="auth-loading"><span className="loading-indicator" />Restoring your secure session…</main>;
  if (!user) return <Navigate to="/auth" replace state={{ from: location }} />;
  return <Outlet />;
}

function AuthEntry() {
  const { configured, ready, user } = useAuth();
  if (configured && ready && user) return <Navigate to="/" replace />;
  return <AuthPage />;
}

function StorefrontLayout() {
  const location = useLocation();
  return <WishlistProvider><ProductProvider><div className="site-shell"><a className="skip-link" href="#main-content">Skip to content</a><ScrollToTop /><Header /><div id="main-content"><div className="route-transition" key={location.pathname}><Outlet /></div><RouteAdPlacement /></div><Footer /></div></ProductProvider></WishlistProvider>;
}

function AppRoutes() {
  return <Suspense fallback={<main className="auth-loading" role="status"><span className="loading-indicator" />Loading the Softish Store…</main>}><Routes>
    <Route path="/auth" element={<AuthEntry />} />
    <Route path="/auth/callback" element={<AuthCallbackPage />} />
    <Route path="/auth/reset" element={<PasswordUpdatePage />} />
    <Route path="/about" element={<InfoPage />} />
    <Route path="/contact" element={<InfoPage />} />
    <Route path="/developers" element={<InfoPage />} />
    <Route path="/privacy" element={<InfoPage />} />
    <Route path="/terms" element={<InfoPage />} />
    <Route element={<StorefrontLayout />}>
      <Route path="/why-ads" element={<WhyAdsPage />} />
      <Route path="/who-is-softy" element={<WhoIsSoftyPage />} />
      <Route path="/spotlight" element={<BrandSpotlightPage />} />
    </Route>
    <Route element={<RequireAuth />}><Route element={<StorefrontLayout />}>
      <Route path="/" element={<HomePage />} />
      <Route path="/games" element={<CatalogPage mode="game" />} />
      <Route path="/software" element={<CatalogPage mode="software" />} />
      <Route path="/discover" element={<CatalogPage mode="all" />} />
      <Route path="/search" element={<CatalogPage mode="all" />} />
      <Route path="/wishlist" element={<WishlistPage />} />
      <Route path="/product/:slug" element={<ProductPage />} />
      <Route path="/payment/return" element={<PaymentReturnPage />} />
      <Route path="/purchases" element={<PurchasesPage />} />
      <Route path="/publish" element={<PublisherSubmissionPage />} />
      <Route path="/publisher" element={<PublisherDashboardPage />} />
      <Route path="/publisher/releases/:productId" element={<PublisherReleasesPage />} />
      <Route path="/publisher/payments" element={<PublisherPaymentsPage />} />
      <Route path="/publisher/payments/gumroad-guide" element={<ExternalCheckoutGuidePage />} />
      <Route path="/publisher/payments/cashfree-guide" element={<ExternalCheckoutGuidePage />} />
      <Route path="/admin" element={<AdminModerationPage />} />
      <Route path="/admin/advertising" element={<AdminAdsensePage />} />
      <Route path="/admin/payments" element={<AdminPaymentsPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route></Route>
  </Routes></Suspense>;
}

export default function App() {
  return <BrowserRouter basename={getAppBasename()}><StorePreferencesProvider><AuthProvider><AppRoutes /></AuthProvider></StorePreferencesProvider></BrowserRouter>;
}
