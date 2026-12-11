import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { validateLoginInput, validateRegisterInput } from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  loginUser,
  registerUser,
  type JwtSigningConfig
} from '../services/authService.js';

export interface AuthRouterDeps {
  pool: Pool;
  jwtConfig: JwtSigningConfig;
  registerRateLimiter: RequestHandler;
  loginRateLimiter: RequestHandler;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();

  router.post(
    '/register',
    deps.registerRateLimiter,
    asyncHandler(async (req, res) => {
      const input = validateRegisterInput(req.body ?? {});
      const result = await registerUser(deps.pool, input);
      res.status(201).json(result);
    })
  );

  router.post(
    '/login',
    deps.loginRateLimiter,
    asyncHandler(async (req, res) => {
      const input = validateLoginInput(req.body ?? {});
      const result = await loginUser(deps.pool, input, deps.jwtConfig);
      res.status(200).json(result);
    })
  );

  return router;
}
