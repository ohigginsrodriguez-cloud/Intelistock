import { lazy } from 'react'
import { Navigate, createBrowserRouter, type RouteObject } from 'react-router'
import { AccountLayout } from './layouts/AccountLayout'
import { BusinessLayout } from './layouts/BusinessLayout'
import { PlatformLayout } from './layouts/PlatformLayout'
import { RequireAnonymous, RequireAuth, RequireBusinessAdmin, RequirePlatformAdmin } from './guards/Guards'
import { HomeRedirect, NotFoundPage, RouterErrorPage } from './pages/StatusPages'

// Carga diferida por módulo: cada entorno descarga solo lo que usa.
const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'))
const ActivatePage = lazy(() => import('@/features/auth/pages/ActivatePage'))

const ProfilePage = lazy(() => import('@/features/account/pages/ProfilePage'))
const SecurityPage = lazy(() => import('@/features/account/pages/SecurityPage'))
const PreferencesPage = lazy(() => import('@/features/account/pages/PreferencesPage'))
const MyBusinessesPage = lazy(() => import('@/features/account/pages/MyBusinessesPage'))

const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'))
const SalesHistoryPage = lazy(() => import('@/features/sales/pages/SalesHistoryPage'))
const NewSalePage = lazy(() => import('@/features/sales/pages/NewSalePage'))
const SaleDetailPage = lazy(() => import('@/features/sales/pages/SaleDetailPage'))
const HistoricalSalePage = lazy(() => import('@/features/sales/pages/HistoricalSalePage'))
const ProductsPage = lazy(() => import('@/features/inventory/pages/ProductsPage'))
const ProductDetailPage = lazy(() => import('@/features/inventory/pages/ProductDetailPage'))
const MovementsPage = lazy(() => import('@/features/inventory/pages/MovementsPage'))
const ForecastPage = lazy(() => import('@/features/forecasting/ForecastPage'))
const ImportsPage = lazy(() => import('@/features/imports/pages/ImportsPage'))
const NewImportPage = lazy(() => import('@/features/imports/pages/NewImportPage'))
const ImportDetailPage = lazy(() => import('@/features/imports/pages/ImportDetailPage'))
const DataQualityPage = lazy(() => import('@/features/imports/pages/DataQualityPage'))
const SettingsLayout = lazy(() => import('@/features/settings/pages/SettingsLayout'))
const GeneralSettingsPage = lazy(() => import('@/features/settings/pages/GeneralSettingsPage'))
const TeamPage = lazy(() => import('@/features/settings/pages/TeamPage'))
const SchedulePage = lazy(() => import('@/features/settings/pages/SchedulePage'))

const PlatformDashboardPage = lazy(() => import('@/features/platform/pages/PlatformDashboardPage'))
const BusinessesPage = lazy(() => import('@/features/platform/pages/BusinessesPage'))
const BusinessDetailPage = lazy(() => import('@/features/platform/pages/BusinessDetailPage'))
const InvitationsPage = lazy(() => import('@/features/platform/pages/InvitationsPage'))
const JobsPage = lazy(() => import('@/features/platform/pages/JobsPage'))
const AuditPage = lazy(() => import('@/features/platform/pages/AuditPage'))

export const routes: RouteObject[] = [
  {
    errorElement: <RouterErrorPage />,
    children: [
      { index: true, element: <HomeRedirect /> },
      {
        element: <RequireAnonymous />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'activar', element: <ActivatePage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: 'cuenta',
            element: <AccountLayout />,
            children: [
              { index: true, element: <ProfilePage /> },
              { path: 'seguridad', element: <SecurityPage /> },
              { path: 'preferencias', element: <PreferencesPage /> },
              { path: 'negocios', element: <MyBusinessesPage /> },
            ],
          },
          {
            path: 'app/:businessId',
            element: <BusinessLayout />,
            children: [
              { index: true, element: <DashboardPage /> },
              {
                path: 'ventas',
                handle: { crumb: 'Ventas' },
                children: [
                  { index: true, element: <SalesHistoryPage /> },
                  { path: 'nueva', element: <NewSalePage />, handle: { crumb: 'Nueva venta' } },
                  {
                    path: 'historica',
                    element: <RequireBusinessAdmin><HistoricalSalePage /></RequireBusinessAdmin>,
                    handle: { crumb: 'Captura histórica' },
                  },
                  { path: ':saleId', element: <SaleDetailPage />, handle: { crumb: 'Detalle' } },
                ],
              },
              {
                path: 'inventario',
                handle: { crumb: 'Inventario' },
                children: [
                  { index: true, element: <ProductsPage /> },
                  { path: 'productos', element: <Navigate to=".." relative="path" replace /> },
                  { path: 'productos/:productId', element: <ProductDetailPage />, handle: { crumb: 'Producto' } },
                  { path: 'movimientos', element: <MovementsPage />, handle: { crumb: 'Movimientos' } },
                ],
              },
              { path: 'predicciones', element: <ForecastPage />, handle: { crumb: 'Predicciones' } },
              {
                path: 'importaciones',
                element: <RequireBusinessAdmin />,
                handle: { crumb: 'Importaciones' },
                children: [
                  { index: true, element: <ImportsPage /> },
                  { path: 'nueva', element: <NewImportPage />, handle: { crumb: 'Nueva importación' } },
                  { path: 'calidad-datos', element: <DataQualityPage />, handle: { crumb: 'Calidad de datos' } },
                  { path: ':importId', element: <ImportDetailPage />, handle: { crumb: 'Detalle' } },
                ],
              },
              {
                path: 'configuracion',
                element: <RequireBusinessAdmin><SettingsLayout /></RequireBusinessAdmin>,
                handle: { crumb: 'Configuración' },
                children: [
                  { index: true, element: <Navigate to="general" replace /> },
                  { path: 'general', element: <GeneralSettingsPage />, handle: { crumb: 'General' } },
                  { path: 'equipo', element: <TeamPage />, handle: { crumb: 'Equipo y permisos' } },
                  { path: 'horario', element: <SchedulePage />, handle: { crumb: 'Horario y calendario' } },
                ],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
          {
            path: 'admin',
            element: <RequirePlatformAdmin><PlatformLayout /></RequirePlatformAdmin>,
            children: [
              { index: true, element: <PlatformDashboardPage /> },
              { path: 'negocios', element: <BusinessesPage />, handle: { crumb: 'Negocios' } },
              { path: 'negocios/:businessId', element: <BusinessDetailPage />, handle: { crumb: 'Detalle del negocio' } },
              { path: 'invitaciones', element: <InvitationsPage />, handle: { crumb: 'Invitaciones' } },
              { path: 'trabajos', element: <JobsPage />, handle: { crumb: 'Trabajos de predicción' } },
              { path: 'auditoria', element: <AuditPage />, handle: { crumb: 'Auditoría' } },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
      { path: '*', element: <div className="full-screen-state"><NotFoundPage /></div> },
    ],
  },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
