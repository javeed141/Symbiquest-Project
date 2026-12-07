import { MongoServerError } from 'mongodb';

const citation = {
  bsonType: 'object',
  required: ['policy', 'section', 'page'],
  properties: {
    policy: { bsonType: 'string' },
    section: { bsonType: ['string', 'null'] },
    page: { bsonType: 'int', minimum: 1 },
  },
};

const turn = {
  bsonType: 'object',
  required: ['id', 'question', 'answer', 'citations', 'abstained', 'createdAt'],
  properties: {
    id: { bsonType: 'string' },
    question: { bsonType: 'string', maxLength: 2000 },
    answer: { bsonType: 'string' },
    citations: { bsonType: 'array', items: citation },
    abstained: { bsonType: 'bool' },
    createdAt: { bsonType: 'date' },
  },
};

export const maxTurns = 100;

async function ensureCollection(db, name, required, properties) {
  try {
    await db.createCollection(name, {
      validator: { $jsonSchema: { bsonType: 'object', required, properties } },
    });
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 48)) throw error;
  }
  return db.collection(name);
}

export async function prepareDatabase(db) {
  const users = await ensureCollection(db, 'users',
    ['email', 'passwordHash', 'passwordSalt', 'createdAt'], {
      email: { bsonType: 'string' },
      passwordHash: { bsonType: 'string' },
      passwordSalt: { bsonType: 'string' },
      createdAt: { bsonType: 'date' },
    });
  const conversations = await ensureCollection(db, 'conversations',
    ['userId', 'title', 'turns', 'turnCount', 'createdAt', 'updatedAt'], {
      userId: { bsonType: 'objectId' },
      title: { bsonType: ['string', 'null'], maxLength: 80 },
      turns: { bsonType: 'array', maxItems: maxTurns, items: turn },
      turnCount: { bsonType: 'int', minimum: 0, maximum: maxTurns },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    });
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    conversations.createIndex({ userId: 1, updatedAt: -1, _id: -1 }),
  ]);
  return { users, conversations };
}
