// Loads the evaluation through Vite, because the app imports its CSV tables the Vite way.
import { createServer } from 'vite';
const vite = await createServer({ cacheDir: 'node_modules/.vite-eval', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
await vite.ssrLoadModule('/eval/run.ts');
