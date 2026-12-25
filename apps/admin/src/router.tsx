import { createRootRoute, createRoute, createRouter, Navigate, Outlet } from '@tanstack/react-router';
import { useAuth } from './auth';
import { Loader } from './components/Loader';
import { Shell } from './components/Shell';
import { LoginPage } from './pages/Login';
import { MfaPage } from './pages/Mfa';
import { EventsPage } from './pages/Events';
import { ListsPage } from './pages/Lists';
import { OverviewPage } from './pages/Overview';
import { RequestsPage } from './pages/Requests';
import { StudentsPage } from './pages/Students';
import { SecurityPage } from './pages/Security';
import { SettingsPage } from './pages/Settings';
import { UsersPage } from './pages/Users';

function AppLayout() {
  const { state } = useAuth();
  if (state.status === 'loading') return <Loader text="Checking your session…" />;
  if (state.status === 'signed_out' || state.status === 'not_staff') return <Navigate to="/login" />;
  if (state.status === 'needs_mfa_enroll' || state.status === 'needs_mfa_verify') return <Navigate to="/mfa" />;
  return <Shell />;
}

const rootRoute = createRootRoute({ component: () => <Outlet /> });
const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/login', component: LoginPage });
const mfaRoute = createRoute({ getParentRoute: () => rootRoute, path: '/mfa', component: MfaPage });
const appRoute = createRoute({ getParentRoute: () => rootRoute, id: 'app', component: AppLayout });
const overviewRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: OverviewPage });
const eventsRoute = createRoute({ getParentRoute: () => appRoute, path: '/events', component: EventsPage });
const settingsRoute = createRoute({ getParentRoute: () => appRoute, path: '/settings', component: SettingsPage });
const studentsRoute = createRoute({ getParentRoute: () => appRoute, path: '/students', component: StudentsPage });
const listsRoute = createRoute({ getParentRoute: () => appRoute, path: '/lists', component: ListsPage });
const requestsRoute = createRoute({ getParentRoute: () => appRoute, path: '/requests', component: RequestsPage });
const usersRoute = createRoute({ getParentRoute: () => appRoute, path: '/users', component: UsersPage });
const securityRoute = createRoute({ getParentRoute: () => appRoute, path: '/security', component: SecurityPage });

const routeTree = rootRoute.addChildren([loginRoute, mfaRoute, appRoute.addChildren([overviewRoute, eventsRoute, studentsRoute, listsRoute, requestsRoute, usersRoute, settingsRoute, securityRoute])]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
