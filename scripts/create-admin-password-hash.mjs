import { randomBytes, pbkdf2Sync } from 'node:crypto'

const password = process.argv[2]
if (!password) {
  console.error('Usage: node scripts/create-admin-password-hash.mjs "your-password"')
  process.exit(1)
}
const iterations = 120000
const salt = randomBytes(16)
const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256')
const encode = (value) => value.toString('base64url')
console.log(`pbkdf2$${iterations}$${encode(salt)}$${encode(hash)}`)
