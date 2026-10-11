import { ResourceStatusProvider, Toaster, useResourceStatusToaster } from '@databricks/appkit-ui/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';

/**
 * Route AppKit resource-readiness updates (e.g. Lakebase cold-starts) into our
 * own sonner <Toaster /> so there's a single toast surface across the app.
 */
function ResourceStatusToasts() {
  useResourceStatusToaster();
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ResourceStatusProvider>
        <Toaster position="top-center" richColors theme="dark" closeButton />
        <ResourceStatusToasts />
        <App />
      </ResourceStatusProvider>
    </ErrorBoundary>
  </StrictMode>
);
