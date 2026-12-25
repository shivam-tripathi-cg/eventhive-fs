import { createRootRoute, createRoute, createRouter, Link } from '@tanstack/react-router';
import { Layout } from './components/Layout';
import { Home } from './Home';
import { EventPage, ExplorePage } from './pages/Events';
import { CreateAccountPage } from './pages/CreateAccount';
import { ForgotPage } from './pages/Forgot';
import { GuestSignupPage } from './pages/GuestSignup';
import { LoginPage } from './pages/Login';
import { ProfilePage } from './pages/Profile';
import { RequestVerificationPage } from './pages/RequestVerification';
import { SignupPage } from './pages/Signup';

function NotFound() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-10 text-center">
      <h1 className="font-serif text-3xl font-bold">Page not found</h1>
      <p className="text-sm text-neutral-500">The page you are looking for does not exist.</p>
      <Link to="/" className="text-sm font-semibold text-gold-700 hover:underline">Go to the home page</Link>
    </div>
  );
}

const rootRoute = createRootRoute({ component: Layout, notFoundComponent: NotFound });
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Home });
const exploreRoute = createRoute({ getParentRoute: () => rootRoute, path: '/explore', component: ExplorePage });
const eventRoute = createRoute({ getParentRoute: () => rootRoute, path: '/events/$slug', component: EventPage });
const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/login', component: LoginPage });
const signupRoute = createRoute({ getParentRoute: () => rootRoute, path: '/signup', component: SignupPage });
const guestRoute = createRoute({ getParentRoute: () => rootRoute, path: '/guest-signup', component: GuestSignupPage });
const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: '/forgot-password', component: ForgotPage });
const verificationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/request-verification',
  component: RequestVerificationPage,
  // A hand-typed ?gr=123456 arrives as a number, a link made by the app arrives as text. Accept both.
  validateSearch: (s: Record<string, unknown>): { gr?: string } => (typeof s.gr === 'string' || typeof s.gr === 'number' ? { gr: String(s.gr) } : {}),
});
const createAccountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/create-account',
  component: CreateAccountPage,
  validateSearch: (s: Record<string, unknown>): { gr?: string } => (typeof s.gr === 'string' || typeof s.gr === 'number' ? { gr: String(s.gr) } : {}),
});
const profileRoute = createRoute({ getParentRoute: () => rootRoute, path: '/profile', component: ProfilePage });

const routeTree = rootRoute.addChildren([homeRoute, exploreRoute, eventRoute, loginRoute, signupRoute, guestRoute, forgotRoute, verificationRoute, createAccountRoute, profileRoute]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
