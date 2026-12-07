const mongoose = require("mongoose");

const citationSchema = new mongoose.Schema({
  policy: { type: String, required: true },
  section: { type: String, default: null },
  page: { type: Number, required: true, min: 1, validate: Number.isInteger }
}, { _id: false });

const messageSchema = new mongoose.Schema({
  id: { type: String, required: true },
  question: { type: String, required: true, maxlength: 2000 },
  answer: { type: String, required: true },
  citations: { type: [citationSchema], default: [] },
  abstained: { type: Boolean, required: true },
  createdAt: { type: Date, required: true }
}, { _id: false });

module.exports = messageSchema;
