import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './mcp-app.css';
import McpApp from './McpApp';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <McpApp />
    </StrictMode>,
  );
}
