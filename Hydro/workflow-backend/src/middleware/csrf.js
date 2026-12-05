import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/AppError.js';
import { constantTimeEqual, generateOpaqueToken } from '../utils/crypto.js';

export const REFRESH_COOKIE_NAME = 'wm_refresh_token';
export const CSRF_COOKIE_NAME = 'wm_csrf';

export function setAuthCookies(res, { refreshToken, csrfToken = generateOpaqueToken(24) }) {
  const maxAgeMs = env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000;

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: maxAgeMs,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });

  return csrfToken;
}

export function clearAuthCookies(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });

  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
  });
}

export function verifyCsrf(req, _res, next) {
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers['x-csrf-token'];

  if (!cookieToken || typeof headerToken !== 'string' || !constantTimeEqual(cookieToken, headerToken)) {
    return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
  }

  return next();
}
