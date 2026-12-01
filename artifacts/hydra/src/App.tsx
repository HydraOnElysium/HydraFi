import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { Shell } from '@/components/shell';
import Home from '@/pages/home';
import { HowPage, FeesPage } from '@/pages/learn';
import Vault from '@/pages/vault';
import Token from '@/pages/token';
import { Pools, PoolDetail } from '@/pages/pools';
import { Strategy, Activity, Docs, FaqPage } from '@/pages/info';
import OwnerPage from '@/pages/owner';
import { Security, Terms, Privacy, NotFoundPage } from '@/pages/legal';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/app" component={Vault} />
          <Route path="/token" component={Token} />
          <Route path="/how" component={HowPage} />
          <Route path="/fees" component={FeesPage} />
          <Route path="/pools" component={Pools} />
          <Route path="/pools/:id" component={PoolDetail} />
          <Route path="/strategy" component={Strategy} />
          <Route path="/activity" component={Activity} />
          <Route path="/docs" component={Docs} />
          <Route path="/docs/:slug" component={Docs} />
          <Route path="/faq" component={FaqPage} />
          <Route path="/security" component={Security} />
          <Route path="/terms" component={Terms} />
          <Route path="/privacy" component={Privacy} />
          <Route path="/owner" component={OwnerPage} />
          <Route component={NotFoundPage} />
        </Switch>
      </RoutedErrorBoundary>
    </Shell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
