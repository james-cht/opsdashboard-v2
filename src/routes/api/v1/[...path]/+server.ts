// ============================================================
// NEXTOPS v2 – SvelteKit API route: /api/v1/[...path]
// Mounts the Hono apiRouter to handle all /api/v1/* requests
// ============================================================
import { apiRouter } from '$lib/server/honoApi';
import type { RequestHandler } from '@sveltejs/kit';

export const GET: RequestHandler    = ({ request }) => apiRouter.fetch(request);
export const POST: RequestHandler   = ({ request }) => apiRouter.fetch(request);
export const PUT: RequestHandler    = ({ request }) => apiRouter.fetch(request);
export const PATCH: RequestHandler  = ({ request }) => apiRouter.fetch(request);
export const DELETE: RequestHandler = ({ request }) => apiRouter.fetch(request);
export const OPTIONS: RequestHandler = ({ request }) => apiRouter.fetch(request);
