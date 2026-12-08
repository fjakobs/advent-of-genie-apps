import {
  ResourceStatusIndicator,
  ResourceStatusProvider,
} from '@databricks/appkit-ui/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import './index.css';
import App from './App.tsx';
import { DesignPage } from './DesignPage.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import './game/debug.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {/*
       * Surfaces resource readiness (e.g. SQL warehouse cold-starts) as a
       * single sonner toast across the whole tree. Both are no-ops when
       * nothing's pending; remove them to render the aggregate yourself
       * via useResourceStatus(). Apps that already mount their own
       * <Toaster /> can swap the indicator for useResourceStatusToaster().
       */}
      <ResourceStatusProvider>
        <ResourceStatusIndicator />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<App />} />
            <Route path="/design" element={<DesignPage />} />
          </Routes>
        </BrowserRouter>
      </ResourceStatusProvider>
    </ErrorBoundary>
  </StrictMode>
);
