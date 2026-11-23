import type { NextFunction, Request, Response } from 'express'
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

import { env } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'

function ensureFirebase(): boolean {
  if (!env.firebaseProjectId) {
    return false
  }

  if (getApps().length === 0) {
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      initializeApp({ projectId: env.firebaseProjectId })
    } else if (env.firebaseClientEmail && env.firebasePrivateKey) {
      initializeApp({
        credential: cert({
          projectId: env.firebaseProjectId,
          clientEmail: env.firebaseClientEmail,
          privateKey: env.firebasePrivateKey,
        }),
      })
    } else {
      initializeApp({
        credential: applicationDefault(),
        projectId: env.firebaseProjectId,
      })
    }
  }

  return true
}

function resolveDevBearer(
  token: string,
  prefix: 'dev:' | 'dev-unverified:',
  emailVerified: boolean,
): { userId: string; emailVerified: boolean } {
  if (!env.allowDevAuth) {
    throw new ApiError(
      401,
      'Development auth is disabled. Set ALLOW_DEV_AUTH=true locally without FIREBASE_PROJECT_ID, or use a Firebase ID token.',
    )
  }

  const userId = token.slice(prefix.length).trim()
  if (!userId) {
    throw new ApiError(401, 'Invalid development auth token')
  }
  return { userId, emailVerified }
}

async function resolveBearer(token: string): Promise<{ userId: string; emailVerified: boolean }> {
  // Local stand-ins for Firebase ID tokens: verified (`dev:`) and unverified (`dev-unverified:`).
  if (token.startsWith('dev-unverified:')) {
    return resolveDevBearer(token, 'dev-unverified:', false)
  }

  if (token.startsWith('dev:')) {
    return resolveDevBearer(token, 'dev:', true)
  }

  if (!ensureFirebase()) {
    throw new ApiError(
      401,
      'Firebase authentication is not configured. For local development only, set ALLOW_DEV_AUTH=true and use Authorization: Bearer dev:<firebase_uid>.',
    )
  }

  try {
    const decoded = await getAuth().verifyIdToken(token)
    return {
      userId: decoded.uid,
      emailVerified: Boolean(decoded.email_verified),
    }
  } catch {
    throw new ApiError(401, 'Invalid or expired authentication token')
  }
}

function readBearer(request: Request): string | undefined {
  const header = request.header('authorization')
  if (!header?.startsWith('Bearer ')) {
    return undefined
  }
  return header.slice('Bearer '.length).trim() || undefined
}

export async function optionalAuthenticate(
  request: Request,
  _response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = readBearer(request)
    if (!token) {
      next()
      return
    }

    const identity = await resolveBearer(token)
    request.userId = identity.userId
    request.emailVerified = identity.emailVerified
    next()
  } catch (error) {
    next(error)
  }
}

export async function requireAuth(
  request: Request,
  _response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = readBearer(request)
    if (!token) {
      throw new ApiError(401, 'Authentication required')
    }

    const identity = await resolveBearer(token)
    request.userId = identity.userId
    request.emailVerified = identity.emailVerified
    next()
  } catch (error) {
    next(error)
  }
}

export function requireEmailVerified(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  if (request.emailVerified === false) {
    next(new ApiError(403, 'Email verification is required before creating events'))
    return
  }
  next()
}
