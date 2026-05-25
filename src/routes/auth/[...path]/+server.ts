// ============================================================
// NEXTOPS v2 – SvelteKit Auth route: /auth/[...path]
// Mounts the Hono authRouter to handle all /auth/* requests
// ============================================================
import { authRouter } from '$lib/server/honoAuth';
import type { RequestHandler } from '@sveltejs/kit';

export const GET: RequestHandler    = ({ request }) => authRouter.fetch(request);
export const POST: RequestHandler   = ({ request }) => authRouter.fetch(request);
export const PUT: RequestHandler    = ({ request }) => authRouter.fetch(request);
export const PATCH: RequestHandler  = ({ request }) => authRouter.fetch(request);
export const DELETE: RequestHandler = ({ request }) => authRouter.fetch(request);
export const OPTIONS: RequestHandler = ({ request }) => authRouter.fetch(request);
