const bcrypt = require("bcrypt");
const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const rounds = 12;
const bcryptMaxBytes = 72;
const deriveKey = promisify(scrypt);
const dummyHash = bcrypt.hashSync(randomBytes(16).toString("hex"), rounds);

function fitsBcrypt(password) {
  return Buffer.byteLength(password, "utf8") <= bcryptMaxBytes;
}

function hashPassword(password) {
  return bcrypt.hash(password, rounds);
}

async function verifyPassword(password, account) {
  if (account?.password) {
    return fitsBcrypt(password) && await bcrypt.compare(password, account.password);
  }

  if (account?.passwordHash && account.passwordSalt) {
    const expected = Buffer.from(account.passwordHash, "hex");
    const salt = Buffer.from(account.passwordSalt, "hex");
    const actual = await deriveKey(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 });
    return expected.length === actual.length && timingSafeEqual(actual, expected);
  }

  await bcrypt.compare(password, dummyHash);
  return false;
}

module.exports = { fitsBcrypt, hashPassword, verifyPassword };
