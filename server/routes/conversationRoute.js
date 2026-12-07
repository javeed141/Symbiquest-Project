const express = require("express");
const { randomUUID } = require("node:crypto");
const { isObjectIdOrHexString, Types } = require("mongoose");
const User = require("../models/user.model");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const maxTurns = 100;
const hasStorageSpace = { $expr: { $lt: [{ $bsonSize: "$$ROOT" }, 15 * 1024 * 1024] } };
const storageFull = "Your saved chats are full. Delete an old chat to free up space.";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

router.use(requireAuth);

router.param("id", (req, res, next, id) => {
  if (!isObjectIdOrHexString(id)) {
    return res.status(404).json({ detail: "Conversation not found." });
  }
  req.chatId = new Types.ObjectId(id);
  next();
});

function summary(chat) {
  const firstQuestion = chat.firstQuestion ?? chat.turns?.[0]?.question;
  return {
    id: String(chat._id),
    title: chat.title || (firstQuestion ? Array.from(firstQuestion).slice(0, 80).join("") : "New conversation"),
    turnCount: chat.turnCount,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt
  };
}

function routeError(status, detail) {
  return Object.assign(new Error(detail), { status });
}

async function findChat(accountId, chatId) {
  const account = await User.collection.findOne(
    { _id: new Types.ObjectId(accountId), "chats._id": chatId },
    { projection: { "chats.$": 1 } }
  );
  const chat = account?.chats[0];
  if (!chat) throw routeError(404, "Conversation not found.");
  return chat;
}

async function askPolicy(question) {
  const base = process.env.POLICY_API_URL?.trim() || "http://127.0.0.1:8000";
  const endpoint = new URL("ask", base.replace(/\/+$/, "") + "/");
  let response;
  let data;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(90000)
    });
    if (response.ok) data = await response.json();
  } catch (error) {
    if (error.name === "TimeoutError") throw routeError(504, "The policy service timed out.");
    throw routeError(502, "The policy service is unavailable.");
  }

  if (response.status === 503) throw routeError(503, "The policy service is unavailable.");
  if (!response.ok) throw routeError(502, "The policy service could not answer the question.");
  const { answer, citations, abstained } = data || {};
  if (typeof answer !== "string" || !answer.trim() || typeof abstained !== "boolean" ||
      !Array.isArray(citations) || abstained !== (citations.length === 0) ||
      !citations.every(citation => typeof citation?.policy === "string" && citation.policy.trim() &&
        (citation.section === null || typeof citation.section === "string") &&
        Number.isInteger(citation.page) && citation.page > 0)) {
    throw routeError(502, "The policy service returned an incomplete answer.");
  }
  return {
    answer: answer.trim(),
    citations: citations.map(({ policy, section, page }) => ({ policy, section, page })),
    abstained
  };
}

router.post("/", async (req, res) => {
  const title = req.body?.title;
  if (title !== undefined && (typeof title !== "string" || title.trim().length > 80)) {
    return res.status(422).json({ detail: "Use a title of up to 80 characters." });
  }
  const now = new Date();
  const chat = {
    _id: new Types.ObjectId(), title: title?.trim() || null,
    turns: [], turnCount: 0, createdAt: now, updatedAt: now
  };
  const updated = await User.updateOne({ _id: req.userId, ...hasStorageSpace }, { $push: { chats: chat } }, { runValidators: true });
  if (!updated.modifiedCount) {
    if (!await User.exists({ _id: req.userId })) throw routeError(401, "Sign in to continue.");
    throw routeError(409, storageFull);
  }
  res.status(201).json(summary(chat));
});

router.get("/", async (req, res) => {
  const limit = Number(req.query.limit ?? 25);
  const offset = Number(req.query.offset ?? 0);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(offset) || offset < 0) {
    return res.status(422).json({ detail: "Use a valid limit and offset." });
  }
  const chats = await User.aggregate([
    { $match: { _id: new Types.ObjectId(req.userId) } },
    { $project: { chats: 1 } },
    { $unwind: "$chats" },
    { $project: {
      _id: "$chats._id",
      title: "$chats.title",
      turnCount: "$chats.turnCount",
      createdAt: "$chats.createdAt",
      updatedAt: "$chats.updatedAt",
      firstQuestion: { $arrayElemAt: ["$chats.turns.question", 0] }
    } },
    { $sort: { updatedAt: -1, _id: -1 } },
    { $skip: offset },
    { $limit: limit }
  ]);
  res.json(chats.map(summary));
});

router.get("/:id", async (req, res) => {
  const chat = await findChat(req.userId, req.chatId);
  res.json({ ...summary(chat), turns: chat.turns });
});

router.delete("/:id", async (req, res) => {
  const result = await User.updateOne(
    { _id: req.userId, "chats._id": req.chatId },
    { $pull: { chats: { _id: req.chatId } } }
  );
  if (!result.modifiedCount) throw routeError(404, "Conversation not found.");
  res.sendStatus(204);
});

async function findSavedTurn(accountId, chatId, id, question) {
  const chat = await findChat(accountId, chatId);
  const turn = chat.turns.find((entry) => entry.id === id);
  if (turn && turn.question !== question) {
    throw routeError(409, "This request ID already belongs to another question.");
  }
  if (!turn && chat.turnCount >= maxTurns) {
    throw routeError(409, "This conversation is full. Start a new one.");
  }
  return turn;
}

router.post("/:id/turns", async (req, res) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  const requestId = req.body?.requestId;
  if (!question || question.length > 2000 ||
      (requestId !== undefined && (typeof requestId !== "string" || !uuid.test(requestId)))) {
    return res.status(422).json({ detail: "Enter a question up to 2000 characters and a valid request ID if supplied." });
  }

  const id = requestId?.toLowerCase() || randomUUID();
  const existing = await findSavedTurn(req.userId, req.chatId, id, question);
  if (existing) return res.json(existing);

  const turn = { id, question, ...await askPolicy(question), createdAt: new Date() };
  if (Buffer.byteLength(JSON.stringify(turn)) > 100000) {
    throw routeError(502, "The policy answer was too large to save.");
  }

  const result = await User.updateOne(
    { _id: req.userId, "chats._id": req.chatId, ...hasStorageSpace },
    {
      $push: { "chats.$[chat].turns": turn },
      $inc: { "chats.$[chat].turnCount": 1 },
      $max: { "chats.$[chat].updatedAt": turn.createdAt }
    },
    {
      arrayFilters: [{ "chat._id": req.chatId, "chat.turns.id": { $ne: id }, "chat.turnCount": { $lt: maxTurns } }],
      runValidators: true
    }
  );
  if (result.modifiedCount) return res.status(201).json(turn);

  const saved = await findSavedTurn(req.userId, req.chatId, id, question);
  if (saved) return res.json(saved);
  throw routeError(409, storageFull);
});

module.exports = router;
