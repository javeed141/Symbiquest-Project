const User = require("./models/user.model");

async function allowBcryptPasswords() {
  const db = User.db.db;
  const name = User.collection.name;
  const collection = await db.listCollections({ name }).next();
  const legacy = collection?.options?.validator?.$jsonSchema;
  if (!legacy?.required?.includes("passwordHash")) return;

  // Accept both storage formats while existing accounts switch over at sign-in.
  const properties = { ...legacy.properties, chats: { bsonType: "array" } };
  const current = {
    ...legacy,
    required: legacy.required.filter((field) => field !== "passwordHash" && field !== "passwordSalt")
      .concat("password", "chats"),
    properties: { ...properties, password: { bsonType: "string", pattern: "^\\$2[ab]\\$" } }
  };
  await db.command({
    collMod: name,
    validator: { $or: [{ $jsonSchema: { ...legacy, properties } }, { $jsonSchema: current }] }
  });
}

async function migrateChats() {
  await allowBcryptPasswords();
  const oldChats = User.db.db.collection("conversations");
  const missingChats = { chats: { $exists: false } };
  const accounts = User.collection.find(missingChats, { projection: { _id: 1 } });

  for await (const { _id } of accounts) {
    const chats = await oldChats.find({ userId: _id }, { projection: { userId: 0 } }).toArray();
    await User.collection.updateOne({ _id, ...missingChats }, { $set: { chats } });
  }
}

module.exports = migrateChats;
