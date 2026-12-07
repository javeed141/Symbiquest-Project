const express = require("express");
const User = require("../models/user.model");
const { createToken, requireAuth } = require("../middleware/auth");
const { fitsBcrypt, hashPassword, verifyPassword } = require("../utils/password");

const router = express.Router();
const usernamePattern = /^[a-z0-9_ .-]{2,50}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalize(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validPassword(password) {
  return typeof password === "string" && password.length > 0 && password.length <= 128;
}

function publicUser(user) {
  return {
    id: String(user._id),
    username: user.username ?? null,
    displayName: user.displayName ?? user.username ?? null,
    email: user.email,
    createdAt: user.createdAt
  };
}

router.post("/register", async (req, res) => {
  const username = normalize(req.body?.username);
  const email = normalize(req.body?.email);
  const password = req.body?.password;
  if (!usernamePattern.test(username)) {
    return res.status(422).json({ detail: "Use 2 to 50 characters (letters, numbers, spaces, ., -, _) for your user name." });
  }
  if (email.length > 254 || !emailPattern.test(email)) {
    return res.status(422).json({ detail: "Enter a valid email address." });
  }
  if (!validPassword(password) || password.length < 8 || !/\p{L}/u.test(password) ||
      !/[0-9]/.test(password) || !/[^\p{L}\p{N}\s]/u.test(password)) {
    return res.status(422).json({ detail: "Use at least 8 characters with a letter, a number, and a special character." });
  }
  if (!fitsBcrypt(password)) {
    return res.status(422).json({ detail: "Use a password of no more than 72 UTF-8 bytes." });
  }
  try {
    const user = await User.create({
      username,
      displayName: req.body.username.trim(),
      email,
      password: await hashPassword(password)
    });
    res.status(201).json(publicUser(user));
  } catch (error) {
    if (error.code !== 11000) throw error;
    const detail = error.keyPattern?.username
      ? "An account already uses this username."
      : "An account already uses this email.";
    res.status(409).json({ detail });
  }
});

router.post("/login", async (req, res) => {
  const identifier = normalize(req.body?.username ?? req.body?.email);
  const password = req.body?.password;
  const emailLogin = identifier.length <= 254 && emailPattern.test(identifier);
  if ((!emailLogin && !usernamePattern.test(identifier)) || !validPassword(password)) {
    return res.status(422).json({ detail: "Enter a valid username or email and password." });
  }

  const filter = emailLogin ? { email: identifier } : { username: identifier };
  const user = await User.collection.findOne(filter, {
    projection: { username: 1, displayName: 1, email: 1, createdAt: 1, password: 1, passwordHash: 1, passwordSalt: 1 }
  });
  if (!await verifyPassword(password, user)) {
    return res.status(401).json({ detail: "Invalid username, email, or password." });
  }

  if (!user.password && fitsBcrypt(password)) {
    await User.collection.updateOne(
      { _id: user._id, password: { $exists: false }, passwordHash: user.passwordHash },
      { $set: { password: await hashPassword(password) }, $unset: { passwordHash: "", passwordSalt: "" } }
    );
  }

  res.json({
    ...createToken(user._id),
    tokenType: "Bearer",
    user: publicUser(user)
  });
});

router.get("/me", requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(401).json({ detail: "Sign in to continue." });
  res.json(publicUser(user));
});

module.exports = router;
