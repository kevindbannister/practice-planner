#!/usr/bin/env node
// Makes a key for a bot. Usage: node make-key.js <bot-name> [write | url] [tasks]
// url: the key may be put in the address (/api/mcp/<key>) for apps like ChatGPT that can't send a header. It never writes, except
// tasks: it may add tasks (create_task), and nothing else.
// Prints the key (give it to the bot, once) and the entry to add to the MCP_KEYS setting (which holds only the hash).
const { hash, newKey } = require("./lib/keys.js");
const name = process.argv[2];
if (!name || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(name)) { console.error("Usage: node make-key.js <bot-name> [write | url] [tasks]   (letters, numbers, - and _)"); process.exit(1); }
const key = newKey();
const flags = process.argv.slice(3);
const inUrl = flags.includes("url");
console.log(`Key for ${name} (shown once, give it to the bot):\n  ${key}${inUrl ? `\n\nServer address for the bot (keep it private, it contains the key):\n  https://<your site>/api/mcp/${key}` : ""}\n\nAdd to MCP_KEYS:\n  ${JSON.stringify({ [name]: { sha256: hash(key), ...(inUrl ? { url: true } : flags.includes("write") ? { write: true } : {}), ...(flags.includes("tasks") ? { tasks: true } : {}) } })}`);
