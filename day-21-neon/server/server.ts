import path from 'node:path';
import express from 'express';
import app from './app.js';

// Local and self-hosted entry point; on Vercel, api/index.ts serves the API and the CDN the client.
const client = path.resolve(process.cwd(), 'client/dist');
app.use(express.static(client));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/health') return next();
  res.sendFile(path.join(client, 'index.html'));
});
app.listen(Number(process.env.PORT || 8000), () => console.log("Santa's Mailroom listening"));
