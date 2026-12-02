/**
 * Code disclaimer: The code snippet above is provided as an example to help with your implementation. It may need to be adapted to your environment and configuration. Please review and test it in a safe, non-production environment before deploying.
 *
 * You’re responsible for validating the code, backing up relevant data, and ensuring it meets your security and compliance requirements. Zendesk does not guarantee that example code will work in every environment or support custom code outside the scope of your plan.
 */
/**
 * Backend for the Zendesk Messaging JWT sample.
 *
 * The app login endpoint verifies application credentials and creates an
 * opaque server-side session. Zendesk's loginUser callback then calls the
 * messaging-jwt endpoint to get a short-lived signed JWT for that session.
 * The signing secret is only read and used here, never sent to the browser.
 *
 * Demo limitations: credential verification always succeeds for non-empty
 * inputs, and sessions live in process memory. Replace both before production.
 */
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');

// Load private local credentials first, then load .env as a fallback for
// missing values. Existing process environment values take priority. Both
// paths are anchored here so startup works from either project directory.
require('dotenv').config({ path: path.join(__dirname, '.env.local') });
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();

// The API listens on 3000 locally. A hosting provider can supply PORT.
const PORT = Number(process.env.PORT) || 3000;
// App sessions outlive the five-minute Zendesk JWT so Zendesk can request
// replacement JWTs without asking the user to submit the login form again.
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const sessions = new Map();
// Allow only known browser origins. ORIGIN is a comma-separated list of exact
// deployed frontend origins; credentials are required for the session cookie.
const allowedOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    ...(process.env.ORIGIN || '').split(','),
]
    .map((origin) => origin.trim())
    .filter(Boolean);

app.use(cors({
    credentials: true,
    origin: (origin, callback) => callback(null, Boolean(origin && allowedOrigins.includes(origin))),
}));
app.use(express.json());

/**
 * Extract the opaque app-session identifier from the request Cookie header.
 * Returns null when it is absent or malformed. The cookie value is an
 * identifier only; the user identity remains in the backend session store.
 */
const readSessionId = (req) => {
    const cookie = req.headers.cookie || '';
    const sessionCookie = cookie.split(';').map((part) => part.trim())
        .find((part) => part.startsWith('messaging_session='));
    if (!sessionCookie) return null;
    try {
        return decodeURIComponent(sessionCookie.slice('messaging_session='.length));
    } catch {
        return null;
    }
};

/** Remove expired sessions so unused entries do not accumulate in memory. */
const pruneExpiredSessions = () => {
    const now = Date.now();
    for (const [sessionId, session] of sessions) {
        if (session.expiresAt <= now) sessions.delete(sessionId);
    }
};

/**
 * Sign a five-minute Zendesk end-user JWT for a user already authenticated
 * by the app. Zendesk requires HS256 and the configured key ID (`kid`).
 */
const createMessagingToken = (user) => {
    const SECRET = process.env.SHARED_SECRET;
    const KEY_ID = process.env.KEY_ID;
    const expiry = Math.floor(Date.now() / 1000) + 300;
    const payload = {
        name: user.username,
        email: user.email,
        email_verified: user.emailVerified,
        external_id: user.externalId,
        exp: expiry,
        scope: 'user',
    };
    return jwt.sign(payload, SECRET, {
        algorithm: 'HS256',
        header: { typ: 'JWT', kid: KEY_ID },
    });
};

/**
 * Set or clear the HttpOnly session cookie. SameSite and Secure can be
 * configured for deployments where the frontend and API use different sites.
 */
const setSessionCookie = (res, sessionId, maxAge) => {
    const sameSite = process.env.COOKIE_SAME_SITE || 'Lax';
    const secure = process.env.COOKIE_SECURE === 'true';
    const attributes = [
        `messaging_session=${encodeURIComponent(sessionId)}`,
        'Path=/',
        'HttpOnly',
        `SameSite=${sameSite}`,
        `Max-Age=${maxAge}`,
    ];
    if (secure) attributes.push('Secure');
    res.setHeader('Set-Cookie', attributes.join('; '));
};

/**
 * POST /login
 *
 * Accepts username, email, and password JSON. After app authentication, this
 * endpoint creates an opaque session, returns its cookie, and returns profile
 * metadata consumed by the frontend's Zendesk updateUser call. It deliberately
 * does not return a Zendesk JWT; Zendesk obtains one from /messaging-jwt.
 */
app.post('/login', (req, res) => {
    // Keep the JWT signing secret and Zendesk key ID on the server.
    const SECRET = process.env.SHARED_SECRET;
    const KEY_ID = process.env.KEY_ID;
    if (!SECRET || !KEY_ID) {
        return res.status(500).json({ error: 'Server JWT configuration is missing' });
    }

    // Validate the submitted fields before issuing a messaging token.
    const { username, email, password } = req.body || {};
    if (typeof username !== 'string' || !username.trim()
        || typeof email !== 'string' || !email.trim()
        || typeof password !== 'string' || !password) {
        return res.status(400).json({ error: 'Username, email, and password are required' });
    }

    // Demo stub: replace with real account/password verification before deployment.
    const isAuthenticated = true;

    if (!isAuthenticated) {
        return res.status(401).json({ error: 'Invalid login credentials' });
    }

    // Profile metadata is returned separately from JWT identity claims.
    const userMetadata = {
        customertype: 'VIP',
        subscriptiontype: 'premium',
    };

    // Store the authenticated app identity server-side. Zendesk asks for a
    // fresh five-minute JWT through /messaging-jwt whenever its JWT callback runs.
    pruneExpiredSessions();
    const previousSessionId = readSessionId(req);
    if (previousSessionId) sessions.delete(previousSessionId);
    const sessionId = crypto.randomBytes(32).toString('hex');
    sessions.set(sessionId, {
        expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
        user: {
            username: username.trim(),
            email: email.trim(),
            // Demo behavior: replace with trusted verification from the account system.
            emailVerified: true,
            // Replace this normalized demo identifier with the account's immutable ID.
            externalId: username.trim().toLowerCase(),
        },
    });
    setSessionCookie(res, sessionId, SESSION_TTL_SECONDS);
    res.set('Cache-Control', 'no-store').json({ userMetadata });
});

/**
 * POST /messaging-jwt
 *
 * Requires the app-session cookie created by /login. Zendesk invokes the
 * frontend's loginUser token callback at initial authentication and again
 * when it needs a replacement token. Each request receives a newly signed
 * five-minute JWT; responses are marked no-store to prevent token caching.
 */
app.post('/messaging-jwt', (req, res) => {
    const SECRET = process.env.SHARED_SECRET;
    const KEY_ID = process.env.KEY_ID;
    if (!SECRET || !KEY_ID) {
        return res.status(500).json({ error: 'Server JWT configuration is missing' });
    }

    pruneExpiredSessions();
    const sessionId = readSessionId(req);
    const session = sessionId && sessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
        if (sessionId) sessions.delete(sessionId);
        return res.status(401).json({ error: 'Login session expired. Please sign in again.' });
    }

    const token = createMessagingToken(session.user);
    res.set('Cache-Control', 'no-store').json({ token });
});

/**
 * POST /logout
 *
 * Deletes the session referenced by the request cookie and expires the cookie.
 * It is safe to call when the browser has no active session.
 */
app.post('/logout', (req, res) => {
    const sessionId = readSessionId(req);
    if (sessionId) sessions.delete(sessionId);
    setSessionCookie(res, '', 0);
    res.status(204).end();
});

// Start the API server after middleware and routes have been registered.
app.listen(PORT, () => console.log(`Listening on http://localhost:${PORT}`));

