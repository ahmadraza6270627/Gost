import jwt from "jsonwebtoken";

export function requireAuth(req, res, next) {
    if (req.session && req.session.userId) {
        return next(); // Valid session, allow access
    }
    res.redirect("/"); // No session, redirect to login
}

// Returns the token's payload, or null if it is missing, invalid or expired.
export function verifyToken(token) {
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set!');

    try {
        return jwt.verify(String(token || ''), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
        return null;
    }
}

// For API routes: needs "Authorization: Bearer <token>" from POST /auth.
export function requireToken(req, res, next) {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    const payload = scheme === 'Bearer' ? verifyToken(token) : null;
    if (!payload) return res.status(401).json({ error: 'Please sign in' });

    req.userId = payload._id;
    next();
}
