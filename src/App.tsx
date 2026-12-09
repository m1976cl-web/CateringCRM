import { NavLink, Outlet, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AuthGate } from "./components/AuthGate";
import { WeekCoverPage } from "./pages/WeekCoverPage";
import { ClientsPage } from "./pages/ClientsPage";
import { EventsPage } from "./pages/EventsPage";
import { EventDetailPage } from "./pages/EventDetailPage";
import { CalendarPage } from "./pages/CalendarPage";
import { RecipesPage } from "./pages/RecipesPage";
import { IngredientsPage } from "./pages/IngredientsPage";
import { SuppliersPage } from "./pages/SuppliersPage";
import { ShoppingPage } from "./pages/ShoppingPage";
import { QuotesPage } from "./pages/QuotesPage";
import { QuotePrintPage } from "./pages/QuotePrintPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ProductionPage } from "./pages/ProductionPage";
import { WeekProductionPage } from "./pages/WeekProductionPage";
import { DaySheetPage } from "./pages/DaySheetPage";
import { CollectionsPage } from "./pages/CollectionsPage";
import { ReportsPage } from "./pages/ReportsPage";
import { PublicQuotePage } from "./pages/PublicQuotePage";
import { ManualPage } from "./pages/ManualPage";
import { PwaUpdateBanner } from "./components/PwaUpdateBanner";

export default function App() {
  return (
    <>
      <PwaUpdateBanner />
      <Routes>
      <Route path="/p/:token" element={<PublicQuotePage />} />
      <Route element={<AuthenticatedApp />}>
        <Route path="/cotizaciones/:id/imprimir" element={<QuotePrintPage />} />
        <Route path="/eventos/:id/produccion" element={<ProductionPage />} />
        <Route path="/eventos/:id/hoja" element={<DaySheetPage />} />
        <Route element={<LayoutShell />}>
          <Route path="/" element={<WeekCoverPage />} />
          <Route path="/clientes" element={<ClientsPage />} />
          <Route path="/eventos" element={<EventsPage />} />
          <Route path="/eventos/nuevo" element={<EventDetailPage />} />
          <Route path="/eventos/:id" element={<EventDetailPage />} />
          <Route path="/calendario" element={<CalendarPage />} />
          <Route path="/recetas" element={<RecipesPage />} />
          <Route path="/ingredientes" element={<IngredientsPage />} />
          <Route path="/proveedores" element={<SuppliersPage />} />
          <Route path="/compras" element={<ShoppingPage />} />
          <Route path="/compras/:eventId" element={<ShoppingPage />} />
          <Route path="/produccion-semanal" element={<WeekProductionPage />} />
          <Route path="/cotizaciones" element={<QuotesPage />} />
          <Route path="/cobranza" element={<CollectionsPage />} />
          <Route path="/reportes" element={<ReportsPage />} />
          <Route path="/ajustes" element={<SettingsPage />} />
          <Route path="/manual" element={<ManualPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
    </>
  );
}

function AuthenticatedApp() {
  return (
    <AuthGate>
      <Outlet />
    </AuthGate>
  );
}

function LayoutShell() {
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

function NotFound() {
  return (
    <div className="empty">
      <h2>Página no encontrada</h2>
      <p>Usa el menú para volver a una sección.</p>
      <NavLink to="/" className="btn primary">
        Ir al inicio
      </NavLink>
    </div>
  );
}
