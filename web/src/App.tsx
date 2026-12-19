import { lazy, useEffect } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { useAuth, loadAuth } from './lib/api';
import { useLocale } from './i18n';
import { Layout } from './shell/Layout';
import { Login, Setup } from './shell/Login';
import { Skeleton } from './components/ui';
import { AppChartThemeProvider } from './lib/chartTheme';

const Overview = lazy(() => import('./pages/overview/Overview'));
const Dashboards = lazy(() => import('./features/dashboards/manage/DashboardsPage'));
const Hardware = lazy(() => import('./pages/Hardware'));
const NetworkPage = lazy(() => import('./pages/Network'));
const Traffic = lazy(() => import('./pages/Traffic'));
const GeoMap = lazy(() => import('./pages/geo/GeoMap'));
const Docker = lazy(() => import('./pages/Docker'));
const Vms = lazy(() => import('./pages/Vms'));
const Storage = lazy(() => import('./pages/Storage'));
const Logs = lazy(() => import('./pages/Logs'));
const Security = lazy(() => import('./pages/Security'));
const Alerts = lazy(() => import('./pages/Alerts'));
const Services = lazy(() => import('./pages/Services'));
const Settings = lazy(() => import('./pages/Settings'));

const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'dashboards', element: <Dashboards /> },
      { path: 'hardware', element: <Hardware /> },
      { path: 'network', element: <NetworkPage /> },
      { path: 'traffic', element: <Traffic /> },
      { path: 'geo', element: <GeoMap /> },
      { path: 'docker', element: <Docker /> },
      { path: 'vms', element: <Vms /> },
      { path: 'storage', element: <Storage /> },
      { path: 'logs', element: <Logs /> },
      { path: 'security', element: <Security /> },
      { path: 'alerts', element: <Alerts /> },
      { path: 'services', element: <Services /> },
      { path: 'settings', element: <Settings /> },
      { path: '*', element: <Overview /> },
    ],
  },
]);

export function App() {
  const { checked, setup, user } = useAuth();
  const locale = useLocale();
  useEffect(() => {
    void loadAuth();
  }, []);
  if (!checked) return <div className="raster min-h-dvh p-8"><Skeleton className="mx-auto mt-[20vh] h-64 max-w-[26rem]" /></div>;
  if (setup) return <Setup />;
  if (!user) return <Login />;
  // key: a language switch re-renders the whole tree (charts and memoised text included)
  // default chart theme (host <html>); dashboards provide scoped themes below it (§6.2)
  return (
    <AppChartThemeProvider>
      <RouterProvider key={locale} router={router} />
    </AppChartThemeProvider>
  );
}
