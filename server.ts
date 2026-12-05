import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { initializeDatabase } from './server/db.ts';
import authRoutes from './server/routes/auth.ts';
import enterpriseRoutes from './server/routes/enterprise.ts';
import materialsRoutes from './server/routes/materials.ts';
import procurementRoutes from './server/routes/procurement.ts';
import inventoryRoutes from './server/routes/inventory.ts';
import invoiceRoutes from './server/routes/invoices.ts';
import financeRoutes from './server/routes/finance.ts';
import reportRoutes from './server/routes/reports.ts';
import aiRoutes from './server/routes/ai.ts';

initializeDatabase();

const app = express();
app.use(express.json({ limit: '2mb' }));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/enterprise', enterpriseRoutes);
app.use('/api/materials', materialsRoutes);
app.use('/api/procurement', procurementRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/ai', aiRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Centralized API Error Handler
app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[ERP API Error]', err);
  const message = err instanceof Error ? err.message : 'An unexpected ERP transaction error occurred.';
  const status = message.toLowerCase().includes('not found')
    ? 404
    : message.toLowerCase().includes('duplicate') || message.toLowerCase().includes('already exists')
    ? 409
    : 400;
  res.status(status).json({ error: message });
});

const PORT = 3000;

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian S/4 ERP Server running on http://0.0.0.0:${PORT}`);
  });
}

// Vercel imports this Express app as a serverless function. Local development
// still starts the standalone server.
if (!process.env.VERCEL) {
  startServer();
}

export default app;
