const mongoose = require("mongoose");
const chatSchema = require("./chat.schema");

const userSchema = new mongoose.Schema({
  username: {
    type: String, trim: true, lowercase: true, unique: true, sparse: true,
    match: /^[a-z0-9_ .-]{2,50}$/
  },
  displayName: { type: String, trim: true, maxlength: 50 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  password: { type: String, required: true, select: false },
  chats: { type: [chatSchema], default: [], select: false },
  createdAt: { type: Date, required: true, default: Date.now }
}, { versionKey: false });

module.exports = mongoose.model("User", userSchema);
