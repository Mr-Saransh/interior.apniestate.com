import { defineConfig, loadEnv, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { pathToFileURL } from 'url';

const ROUTE_MAP: Record<string, string> = {
  '/api/auth/send-otp': 'api/auth/send-otp.js',
  '/api/auth/verify-otp': 'api/auth/verify-otp.js',
  '/api/auth/complete-signup': 'api/auth/complete-signup.js',
  '/api/auth/login-with-otp': 'api/auth/login-with-otp.js',
  '/api/auth/send-approval-email': 'api/auth/send-approval-email.js',
  '/api/team/invite': 'api/team/invite.js',
  '/api/admin/users': 'api/admin/users.js',
};

function apiBridgePlugin(env: Record<string, string>): Plugin {
  // Populate process.env for local dev serverless handlers
  for (const [key, val] of Object.entries(env)) {
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }

  return {
    name: 'vite-plugin-api-bridge',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlPath = (req.url || '').split('?')[0];
        const relFile = ROUTE_MAP[urlPath];
        if (!relFile) {
          return next();
        }

        const absFile = path.resolve(process.cwd(), relFile);
        if (!fs.existsSync(absFile)) {
          return next();
        }

        // Read request body
        let rawBody = '';
        req.on('data', (chunk) => {
          rawBody += chunk;
        });
        req.on('end', async () => {
          try {
            const urlObj = new URL(req.url || '', 'http://localhost');
            const query: Record<string, string> = {};
            urlObj.searchParams.forEach((v, k) => {
              query[k] = v;
            });

            let parsedBody: any = {};
            if (rawBody) {
              try {
                parsedBody = JSON.parse(rawBody);
              } catch {
                parsedBody = rawBody;
              }
            }

            const mockReq: any = {
              method: req.method,
              url: req.url,
              headers: req.headers,
              query,
              body: parsedBody,
            };

            let statusCode = 200;
            const mockRes: any = {
              status(code: number) {
                statusCode = code;
                return mockRes;
              },
              json(payload: any) {
                if (!res.writableEnded) {
                  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify(payload));
                }
                return mockRes;
              },
              send(payload: any) {
                if (!res.writableEnded) {
                  res.writeHead(statusCode, { 'Content-Type': 'text/plain' });
                  res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
                }
                return mockRes;
              },
            };

            const mod = await import(`${pathToFileURL(absFile).href}?t=${Date.now()}`);
            await mod.default(mockReq, mockRes);
          } catch (err: any) {
            console.error('[Vite API Bridge] Error:', err);
            if (!res.writableEnded) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err?.message || 'Internal API error' }));
            }
          }
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), apiBridgePlugin(env)],
    server: {
      port: 5173,
      host: true,
    },
  };
});
