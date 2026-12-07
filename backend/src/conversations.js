import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { BSON, ObjectId } from 'mongodb';
import { z } from 'zod';
import { maxTurns } from './database.js';
import { HttpError, parse } from './http.js';

const maxTurnBytes = 100_000;
const newConversation = z.object({ title: z.string().trim().max(80).optional() });
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
});
const questionBody = z.object({
  question: z.string().trim().min(1).max(2000),
  requestId: z.uuid().transform((id) => id.toLowerCase()).optional(),
});
const policyAnswer = z.object({
  answer: z.string().trim().min(1),
  abstained: z.boolean(),
  citations: z.array(z.object({
    policy: z.string().trim().min(1),
    section: z.string().nullable(),
    page: z.number().int().positive(),
  })),
}).refine(({ abstained, citations }) => abstained === (citations.length === 0));

function summary(document) {
  const firstQuestion = document.firstQuestion ?? document.turns?.[0]?.question;
  return {
    id: document._id.toHexString(),
    title: document.title ?? (firstQuestion ? Array.from(firstQuestion).slice(0, 80).join('') : 'New conversation'),
    turnCount: document.turnCount,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

async function askPolicy(endpoint, question) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new HttpError(504, 'The policy service timed out.');
    throw new HttpError(502, 'The policy service is unavailable.');
  }
  if (response.status === 503) throw new HttpError(503, 'The policy service is unavailable.');
  if (!response.ok) throw new HttpError(502, 'The policy service could not answer the question.');
  const payload = await response.json().catch(() => null);
  return parse(policyAnswer, payload, 'The policy service returned an incomplete answer.', 502);
}

function ownerFilter(req) {
  if (!ObjectId.isValid(req.params.id)) throw new HttpError(404, 'Conversation not found.');
  return { _id: new ObjectId(req.params.id), userId: req.userId };
}

export function createConversations(conversations, requireAuth, policyEndpoint) {
  const router = Router();
  router.use(requireAuth);

  async function findOwnedConversation(owner, projection) {
    const conversation = await conversations.findOne(owner, { projection });
    if (!conversation) throw new HttpError(404, 'Conversation not found.');
    return conversation;
  }

  async function checkTurn(owner, id, question) {
    const conversation = await findOwnedConversation(owner, {
      turnCount: 1,
      turns: { $elemMatch: { id } },
    });
    const saved = conversation.turns?.[0];
    if (saved && saved.question !== question) {
      throw new HttpError(409, 'This request ID already belongs to another question.');
    }
    if (!saved && conversation.turnCount >= maxTurns) {
      throw new HttpError(409, 'This conversation is full. Start a new one.');
    }
    return saved;
  }

  router.post('/', async (req, res) => {
    const { title } = parse(newConversation, req.body ?? {}, 'Use a title of up to 80 characters.');
    const now = new Date();
    const conversation = {
      _id: new ObjectId(),
      userId: req.userId,
      title: title || null,
      turns: [],
      turnCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    await conversations.insertOne(conversation);
    res.status(201).json(summary(conversation));
  });

  router.get('/', async (req, res) => {
    const { limit, offset } = parse(pagination, req.query, 'Use a valid limit and offset.');
    const documents = await conversations.aggregate([
      { $match: { userId: req.userId } },
      { $sort: { updatedAt: -1, _id: -1 } },
      { $skip: offset },
      { $limit: limit },
      { $project: {
        title: 1, turnCount: 1, createdAt: 1, updatedAt: 1,
        firstQuestion: { $arrayElemAt: ['$turns.question', 0] },
      } },
    ]).toArray();
    res.json(documents.map(summary));
  });

  router.get('/:id', async (req, res) => {
    const conversation = await findOwnedConversation(ownerFilter(req));
    res.json({ ...summary(conversation), turns: conversation.turns });
  });

  router.delete('/:id', async (req, res) => {
    const result = await conversations.deleteOne(ownerFilter(req));
    if (!result.deletedCount) throw new HttpError(404, 'Conversation not found.');
    res.status(204).end();
  });

  router.post('/:id/turns', async (req, res) => {
    const { question, requestId } = parse(questionBody, req.body,
      'Enter a question of up to 2000 characters and a valid request ID if supplied.');
    const owner = ownerFilter(req);
    const id = requestId ?? randomUUID();
    const existing = await checkTurn(owner, id, question);
    if (existing) return res.json(existing);

    const answer = await askPolicy(policyEndpoint, question);
    const createdAt = new Date();
    const turn = { id, question, ...answer, createdAt };
    if (BSON.calculateObjectSize(turn) > maxTurnBytes) {
      throw new HttpError(502, 'The policy answer was too large to save.');
    }
    const result = await conversations.updateOne(
      { ...owner, 'turns.id': { $ne: id }, turnCount: { $lt: maxTurns } },
      { $push: { turns: turn }, $inc: { turnCount: 1 }, $max: { updatedAt: createdAt } },
    );
    if (result.modifiedCount) return res.status(201).json(turn);

    const saved = await checkTurn(owner, id, question);
    if (saved) return res.json(saved);
    throw new HttpError(409, 'The conversation changed. Retry your question.');
  });

  return router;
}
