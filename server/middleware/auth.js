const jwt = require("jsonwebtoken");
const { isObjectIdOrHexString } = require("mongoose");

const issuer = "symbiquest-backend";
const audience = "symbiquest-policy-guide";

function createToken(userId) {
  const duration = process.env.JWT_EXPIRES_IN || "1h";
  const expiresIn = /^\d+$/.test(duration) ? Number(duration) : duration;
  const accessToken = jwt.sign({}, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn,
    subject: String(userId),
    issuer,
    audience
  });
  const { exp, iat } = jwt.decode(accessToken);
  return { accessToken, expiresIn: exp - iat };
}

function requireAuth(req, res, next) {
  const match = /^Bearer (\S+)$/i.exec(req.get("authorization") || "");
  try {
    const claims = jwt.verify(match?.[1], process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer,
      audience
    });
    if (typeof claims.exp === "number" && isObjectIdOrHexString(claims.sub)) {
      req.userId = claims.sub;
      return next();
    }
  } catch {
    // Missing, invalid, and expired credentials get the same response.
  }
  res.set("WWW-Authenticate", "Bearer").status(401).json({ detail: "Sign in to continue." });
}

module.exports = { createToken, requireAuth };
