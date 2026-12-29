/**
 * bee/handlers.js — the Bee view's routes over review.js (ADR 0058). Every
 * route asks for the Second Brain's owner, signed in on the site: no agent
 * key has these routes in its table (agent-content/admin-access.js).
 */
import { route } from '../brain/handlers.js';
import { createSourceService } from '../brain/sources.js';
import { createBeeClient, readToken } from './client.js';
import * as review from './review.js';

/** The client for the token as set, or null when there is none. */
export function beeClient(env, clientOptions = {}) {
  const token = readToken(env);
  return token ? createBeeClient({ token, ...clientOptions }) : null;
}

export function createBeeHandlers({ guard, repo, timerOn = false, env = process.env, log = console, clientOptions }) {
  const ctx = { repo, env, timerOn, sources: createSourceService(repo), client: beeClient(env, clientOptions) };
  const routeOf = (action) => route({ guard, env, log }, (request) => action(ctx, request));
  return Object.fromEntries(Object.entries(review).filter(([, action]) => typeof action === 'function').map(([name, action]) => [name, routeOf(action)]));
}
