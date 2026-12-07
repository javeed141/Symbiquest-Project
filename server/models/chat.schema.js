const mongoose = require("mongoose");
const messageSchema = require("./message.schema");

const chatSchema = new mongoose.Schema({
  title: { type: String, default: null, maxlength: 80 },
  turns: { type: [messageSchema], default: [] },
  turnCount: { type: Number, default: 0, min: 0 },
  createdAt: { type: Date, required: true, default: Date.now },
  updatedAt: { type: Date, required: true, default: Date.now }
});

module.exports = chatSchema;
