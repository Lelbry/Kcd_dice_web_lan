#!/usr/bin/env node
// Small admin CLI for accounts, unlocks and gift codes.
// Usage:
//   node scripts/admin.js create-gift <code> <itemId> [--uses N] [--greeting "..."]
//   node scripts/admin.js grant <username> <itemId>
//   node scripts/admin.js revoke <username> <itemId>
//   node scripts/admin.js reset-password <username> <newpass>
//   node scripts/admin.js list-users
//   node scripts/admin.js list-gifts
import { createDb } from '../server/db.js';

function parseArgv(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

function usage() {
  console.log(`Usage:
  node scripts/admin.js create-gift <code> <itemId> [--uses N] [--greeting "..."]
  node scripts/admin.js grant <username> <itemId>
  node scripts/admin.js revoke <username> <itemId>
  node scripts/admin.js reset-password <username> <newpass>
  node scripts/admin.js list-users
  node scripts/admin.js list-gifts`);
}

function pad(value, width) {
  return String(value === null || value === undefined ? '' : value).padEnd(width);
}

const { positional, flags } = parseArgv(process.argv.slice(2));
const [command, ...rest] = positional;
if (!command || command === 'help' || command === '--help') {
  usage();
} else {
  const db = createDb();
  try {
    if (command === 'create-gift') {
      const [code, itemId] = rest;
      if (!code || !itemId) throw new Error('create-gift requires <code> <itemId>');
      let maxUses = null;
      if (flags.uses !== undefined && flags.uses !== true) {
        maxUses = Number(flags.uses);
        if (!Number.isInteger(maxUses) || maxUses < 1) throw new Error('--uses must be a positive integer');
      }
      const greeting = typeof flags.greeting === 'string' ? flags.greeting : null;
      const gift = db.createGiftCode({ code, itemId, maxUses, greetingText: greeting });
      console.log(`Created gift code ${gift.code} -> ${gift.itemId} (max uses: ${gift.maxUses === null ? 'unlimited' : gift.maxUses})`);
    } else if (command === 'grant') {
      const [username, itemId] = rest;
      if (!username || !itemId) throw new Error('grant requires <username> <itemId>');
      const user = db.getUserByUsername(username);
      if (!user) throw new Error(`user not found: ${username}`);
      db.grantUnlock(user.id, 'dice', itemId, 'admin');
      console.log(`Granted ${itemId} to ${user.username} (#${user.id})`);
    } else if (command === 'revoke') {
      const [username, itemId] = rest;
      if (!username || !itemId) throw new Error('revoke requires <username> <itemId>');
      const user = db.getUserByUsername(username);
      if (!user) throw new Error(`user not found: ${username}`);
      const removed = db.revokeUnlock(user.id, 'dice', itemId);
      console.log(removed ? `Revoked ${itemId} from ${user.username} (#${user.id})` : `User ${user.username} did not have ${itemId}`);
    } else if (command === 'reset-password') {
      const [username, newPassword] = rest;
      if (!username || !newPassword) throw new Error('reset-password requires <username> <newpass>');
      if (newPassword.length < 3 || newPassword.length > 128) throw new Error('password must be 3-128 characters');
      const user = db.getUserByUsername(username);
      if (!user) throw new Error(`user not found: ${username}`);
      db.updateUserPassword(user.id, newPassword);
      console.log(`Password updated for ${user.username} (#${user.id})`);
    } else if (command === 'list-users') {
      const users = db.listUsers();
      if (users.length === 0) {
        console.log('No users.');
      } else {
        console.log(
          `${pad('ID', 5)} ${pad('USERNAME', 22)} ${pad('DISPLAY', 22)} ${pad('RATING', 7)} ${pad('PVP W/L', 11)} ${pad('BOT W/L', 11)} UNLOCKS`
        );
        for (const u of users) {
          const unlocks = u.unlocks && u.unlocks.length ? u.unlocks.join(',') : '-';
          console.log(
            `${pad(u.id, 5)} ${pad(u.username, 22)} ${pad(u.displayName, 22)} ${pad(u.stats.rating, 7)} ` +
            `${pad(`${u.stats.winsPvp}/${u.stats.lossesPvp}`, 11)} ${pad(`${u.stats.winsBot}/${u.stats.lossesBot}`, 11)} ${unlocks}`
          );
        }
      }
    } else if (command === 'list-gifts') {
      const gifts = db.listGiftCodes();
      if (gifts.length === 0) {
        console.log('No gift codes.');
      } else {
        console.log(
          `${pad('CODE', 20)} ${pad('ITEM', 20)} ${pad('USES', 10)} ${pad('GREETING', 28)} EXPIRES`
        );
        for (const g of gifts) {
          const uses = `${g.usesCount}/${g.maxUses === null ? '∞' : g.maxUses}`;
          const expires = g.expiresAt === null ? 'never' : new Date(g.expiresAt).toISOString();
          console.log(
            `${pad(g.code, 20)} ${pad(g.itemId, 20)} ${pad(uses, 10)} ${pad(g.greetingText || '-', 28)} ${expires}`
          );
        }
      }
    } else {
      usage();
      throw new Error(`unknown command: ${command}`);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
