import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Decimal from 'decimal.js';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import * as XLSX from 'xlsx';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}
const adminAuth = getAuth();

const LICENSE_SIGNING_KEY =
  process.env.LICENSE_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const CURRENCY_RATES = {
  OMR: { code: 'OMR', name: 'Omani Rial', decimals: 3, rateFromUSD: '0.385' },
  DZD: { code: 'DZD', name: 'Algerian Dinar', decimals: 2, rateFromUSD: '134.50' },
  USD: { code: 'USD', name: 'US Dollar', decimals: 2, rateFromUSD: '1.00' },
  THB: { code: 'THB', name: 'Thai Baht', decimals: 2, rateFromUSD: '34.80' },
} as const;

interface AuthedRequest extends Request {
  authUser?: DecodedIdToken;
}

// Simple sliding-window rate limiter for API routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests = 120, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
    }
    bucket.count += 1;
    return next();
  };
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Bearer authorization token.' });
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.authUser = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function verifyCommercialLicenseKey(licenseKey: string): {
  valid: boolean;
  plan: 'starter' | 'professional' | 'enterprise' | 'invalid';
  tenantTag?: string;
  message: string;
} {
  const cleaned = licenseKey.trim().toUpperCase();
  const parts = cleaned.split('-');
  // Format: RB-<PLAN>-<TENANT_TAG>-<8HEX_HMAC> OR RB-DEMO-2026-ENTERPRISE
  if (parts.length !== 4 || parts[0] !== 'RB') {
    return { valid: false, plan: 'invalid', message: 'Invalid license key format.' };
  }
  const [, planCode, tag, sig] = parts;
  const planMap: Record<string, 'starter' | 'professional' | 'enterprise'> = {
    STR: 'starter',
    PRO: 'professional',
    ENT: 'enterprise',
  };
  const plan = planMap[planCode];
  if (!plan) {
    return { valid: false, plan: 'invalid', message: 'Unrecognized commercial tier code.' };
  }
  const expectedSig = crypto
    .createHmac('sha256', LICENSE_SIGNING_KEY)
    .update(`${planCode}:${tag}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();

  if (sig.length !== 8) {
    return { valid: false, plan: 'invalid', message: 'Malformed license signature.' };
  }
  const sigMatch = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig));
  if (!sigMatch) {
    return { valid: false, plan: 'invalid', message: 'License signature mismatch.' };
  }
  return {
    valid: true,
    plan,
    tenantTag: tag,
    message: `Verified ${plan.toUpperCase()} commercial license for ${tag}.`,
  };
}

export function issueCommercialLicenseKey(planCode: 'STR' | 'PRO' | 'ENT', tag: string): string {
  const safeTag = tag.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8) || 'CORP';
  const sig = crypto
    .createHmac('sha256', LICENSE_SIGNING_KEY)
    .update(`${planCode}:${safeTag}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `RB-${planCode}-${safeTag}-${sig}`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
    next();
  });

  app.use('/api', rateLimit(180, 60_000));

  app.get('/api/health', (_req, res) => {
    res.json({
      service: 'RogueByte POS API',
      vendor: 'Roguebyte sido',
      version: '1.0.0',
      status: 'operational',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/currencies/rates', (req, res) => {
    const amountRaw = typeof req.query.amount === 'string' ? req.query.amount : null;
    const from = typeof req.query.from === 'string' ? req.query.from.toUpperCase() : 'USD';
    const to = typeof req.query.to === 'string' ? req.query.to.toUpperCase() : 'OMR';

    if (!amountRaw) {
      return res.json({ base: 'USD', currencies: CURRENCY_RATES });
    }

    const fromCfg = CURRENCY_RATES[from as keyof typeof CURRENCY_RATES];
    const toCfg = CURRENCY_RATES[to as keyof typeof CURRENCY_RATES];
    if (!fromCfg || !toCfg) {
      return res.status(400).json({ error: 'Unsupported currency code.' });
    }
    try {
      const dec = new Decimal(amountRaw);
      const usd = dec.div(new Decimal(fromCfg.rateFromUSD));
      const out = usd.times(new Decimal(toCfg.rateFromUSD)).toDecimalPlaces(toCfg.decimals);
      return res.json({
        from,
        to,
        input: dec.toString(),
        converted: out.toFixed(toCfg.decimals),
      });
    } catch {
      return res.status(400).json({ error: 'Invalid decimal amount.' });
    }
  });

  app.get('/api/docs/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'RogueByte POS Enterprise API',
        version: '1.0.0',
        description:
          'REST API for multi-tenant POS currency precision, Excel/CSV ingestion, commercial license verification, and health monitoring. Copyright © 2026 Roguebyte sido.',
        contact: {
          name: 'Roguebyte sido',
          url: 'https://roguebyte.online',
        },
      },
      paths: {
        '/api/health': { get: { summary: 'System health check' } },
        '/api/currencies/rates': { get: { summary: 'Supported currencies and exact decimal conversion' } },
        '/api/license/verify': { post: { summary: 'Server-side commercial license key verification' } },
        '/api/license/issue-trial': { post: { summary: 'Issue signed commercial trial license key for tenant' } },
        '/api/import/template/{type}': { get: { summary: 'Download Excel (.xlsx) import template' } },
        '/api/import/parse': { post: { summary: 'Parse & validate Excel/CSV upload' } },
      },
    });
  });

  app.post('/api/license/verify', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const key = typeof req.body?.licenseKey === 'string' ? req.body.licenseKey : '';
    if (!key) {
      return res.status(400).json({ error: 'licenseKey is required.' });
    }
    const result = verifyCommercialLicenseKey(key);
    return res.status(result.valid ? 200 : 400).json(result);
  });

  app.post('/api/license/issue-trial', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const tenantCode = typeof req.body?.tenantCode === 'string' ? req.body.tenantCode : 'CORP';
    const planCode = req.body?.plan === 'professional' ? 'PRO' : req.body?.plan === 'starter' ? 'STR' : 'ENT';
    const licenseKey = issueCommercialLicenseKey(planCode, tenantCode);
    const verified = verifyCommercialLicenseKey(licenseKey);
    return res.json({ licenseKey, ...verified });
  });

  app.get('/api/import/template/:type', (req, res) => {
    const type = req.params.type;
    const templates: Record<string, Record<string, string | number>[]> = {
      products: [
        {
          sku: 'SKU-1001',
          barcode: '6291001009991',
          name: 'Sample Espresso Beans 1kg',
          category: 'Beverages & Café',
          brand: 'RoastCraft',
          productType: 'simple',
          unit: 'bag',
          purchasePrice: '10.00',
          sellingPrice: '18.50',
          wholesalePrice: '15.00',
          taxRate: '5.00',
          minStock: 10,
          openingStock: 50,
        },
      ],
      customers: [
        {
          code: 'CUST-101',
          name: 'Al Noor Trading LLC',
          phone: '+968-9111-2222',
          email: 'purchasing@alnoor.example',
          groupName: 'Wholesale',
          creditLimit: '2500.00',
          address: 'Muscat Commercial District',
        },
      ],
      suppliers: [
        {
          code: 'SUP-101',
          name: 'Pacific Foods Import Co.',
          phone: '+66-2-555-0199',
          email: 'sales@pacificfoods.example',
          taxId: 'TH-010555999',
          address: 'Bangkok Logistics Hub',
        },
      ],
      opening_stock: [
        {
          sku: 'RB-BEV-101',
          quantity: 100,
          reason: 'Annual opening stock upload',
        },
      ],
    };

    const rows = templates[type];
    if (!rows) {
      return res.status(404).json({ error: 'Unknown template type.' });
    }
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, type);
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="roguebyte-${type}-template.xlsx"`);
    return res.send(buffer);
  });

  app.post('/api/import/parse', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'upload.xlsx';
    if (!fileBase64) {
      return res.status(400).json({ error: 'Missing fileBase64 payload.' });
    }
    const ext = path.extname(fileName).toLowerCase();
    if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
      return res.status(400).json({ error: 'Only .xlsx, .xls, and .csv files are permitted.' });
    }
    try {
      const buf = Buffer.from(fileBase64, 'base64');
      if (buf.byteLength > 4 * 1024 * 1024) {
        return res.status(400).json({ error: 'File exceeds 4 MB limit.' });
      }
      const wb = XLSX.read(buf, { type: 'buffer' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        return res.status(400).json({ error: 'Workbook contains no sheets.' });
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
        defval: '',
      });
      const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
      return res.json({
        sheetName: firstSheet,
        headers,
        totalRows: rows.length,
        rows: rows.slice(0, 1000),
      });
    } catch {
      return res.status(400).json({ error: 'Failed to parse spreadsheet file.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`RogueByte POS server listening on http://0.0.0.0:${port}`);
  });
}

if (process.env.VITEST !== 'true') {
  void startServer();
}
