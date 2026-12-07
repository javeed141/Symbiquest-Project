const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { parseEnv } = require("node:util");
const User = require("./models/user.model");
const migrateChats = require("./migrateChats");
const authRoute = require("./routes/authRoute");
const conversationRoute = require("./routes/conversationRoute");

function loadEnv() {
  let contents = "";
  try {
    contents = readFileSync(join(__dirname, ".env"), "utf8").trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const config = /^mongodb(?:\+srv)?:\/\/\S+$/.test(contents)
    ? { MONGODB_URI: contents }
    : parseEnv(contents);
  for (const [key, value] of Object.entries(config)) process.env[key] ??= value;
}

function createApp() {
  const configuredOrigins = (process.env.FRONTEND_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const origins = configuredOrigins.length
    ? configuredOrigins
    : [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://frontend-gamma-livid-51.vercel.app",
      ];

  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(cors({
    origin: origins,
    methods: ["GET", "POST", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type"],
  }));
  app.use(express.json({ limit: "16kb" }));

  app.use("/auth", authRoute);
  app.use("/conversations", conversationRoute);
  app.use((_req, res) => res.status(404).json({ detail: "Route not found." }));

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.parse.failed") {
      return res.status(400).json({ detail: "Send a valid JSON body." });
    }
    if (error.type === "entity.too.large") {
      return res.status(413).json({ detail: "The request body is too large." });
    }
    if (error.status) return res.status(error.status).json({ detail: error.message });
    if (error instanceof mongoose.mongo.MongoError) {
      return res.status(503).json({ detail: "Account storage is unavailable." });
    }
    console.error("Unexpected server error", error.name);
    res.status(500).json({ detail: "Something went wrong." });
  });

  return app;
}

async function start() {
  loadEnv();
  if (!process.env.MONGODB_URI?.trim()) throw new Error("Set MONGODB_URI in server/.env.");
  if (Buffer.byteLength(process.env.JWT_SECRET || "") < 32) {
    throw new Error("Set JWT_SECRET to a random secret of at least 32 bytes.");
  }
  if (process.env.JWT_EXPIRES_IN && !/^[1-9]\d*[smhd]?$/.test(process.env.JWT_EXPIRES_IN)) {
    throw new Error("Set JWT_EXPIRES_IN as seconds or a duration such as 1h.");
  }
  const port = Number(process.env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Set a valid PORT.");
  const host = process.env.HOST || "0.0.0.0";

  await mongoose.connect(process.env.MONGODB_URI.trim(), {
    dbName: process.env.MONGODB_DB || "symbiquest_policy_qa",
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 10000
  });
  await User.init();
  await migrateChats().catch(error => {
    throw new Error("Could not migrate saved chats (" + (error.codeName || error.name) + ").", { cause: error });
  });

  const urlHost = host === "127.0.0.1" ? "localhost" : host;
  const server = createApp().listen(port, host, () => {
    console.log("Account API: http://" + urlHost + ":" + port);
  });
  server.on("error", () => {
    console.error("Could not open the server port.");
    process.exitCode = 1;
    mongoose.disconnect();
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => server.close(() => mongoose.disconnect()));
  }
}

start().catch(async error => {
  console.error(error instanceof mongoose.mongo.MongoError ? "Could not connect to MongoDB." : error.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
