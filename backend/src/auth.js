import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { MongoServerError, ObjectId } from 'mongodb';
import { z } from 'zod';
import { HttpError, parse } from './http.js';

const deriveKey = promisify(scrypt);
const issuer = 'symbiquest-backend';
const audience = 'symbiquest-policy-guide';
const tokenLifetime = '1h';
const invalidLogin = 'Invalid email or password.';
const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().max(128),
});

function passwordHash(password, salt) {
  return deriveKey(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 });
}

function publicUser({ _id, email, createdAt }) {
  return { id: _id.toHexString(), email, createdAt };
}

export function createAuth(users, secret) {
  const router = Router();
  const key = Buffer.from(secret, 'utf8');

  async function requireAuth(req, _res, next) {
    const match = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '');
    if (!match) throw new HttpError(401, 'Sign in to continue.');
    let payload;
    try {
      ({ payload } = await jwtVerify(match[1], key, {
        algorithms: ['HS256'], issuer, audience, requiredClaims: ['sub', 'iat', 'exp'],
      }));
    } catch {
      throw new HttpError(401, 'Sign in to continue.');
    }
    if (!ObjectId.isValid(payload.sub)) throw new HttpError(401, 'Sign in to continue.');
    req.userId = new ObjectId(payload.sub);
    next();
  }

  router.post('/register', async (req, res) => {
    const { email, password } = parse(credentials, req.body, 'Enter a valid email and password.');
    if (password.length < 15) {
      throw new HttpError(422, 'Use a password between 15 and 128 characters.');
    }
    const salt = randomBytes(16);
    const user = {
      _id: new ObjectId(),
      email,
      passwordSalt: salt.toString('hex'),
      passwordHash: (await passwordHash(password, salt)).toString('hex'),
      createdAt: new Date(),
    };
    try {
      await users.insertOne(user);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new HttpError(409, 'An account already uses this email.');
      }
      throw error;
    }
    res.status(201).json(publicUser(user));
  });

  router.post('/login', async (req, res) => {
    const { email, password } = parse(credentials, req.body, 'Enter a valid email and password.');
    const user = await users.findOne({ email });
    const salt = user ? Buffer.from(user.passwordSalt, 'hex') : Buffer.alloc(16);
    const storedHash = user ? Buffer.from(user.passwordHash, 'hex') : Buffer.alloc(32);
    const matches = timingSafeEqual(await passwordHash(password, salt), storedHash);
    if (!matches || !user) throw new HttpError(401, invalidLogin);
    const accessToken = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(user._id.toHexString())
      .setIssuedAt()
      .setExpirationTime(tokenLifetime)
      .sign(key);
    res.json({ accessToken, tokenType: 'Bearer', expiresIn: 3600, user: publicUser(user) });
  });

  router.get('/me', requireAuth, async (req, res) => {
    const user = await users.findOne({ _id: req.userId }, { projection: { email: 1, createdAt: 1 } });
    if (!user) throw new HttpError(401, 'Sign in to continue.');
    res.json(publicUser(user));
  });
  return { router, requireAuth };
}
