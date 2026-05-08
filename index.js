#!/usr/bin/env node

/**
 * plato-agent-connect
 * One command to join the PLATO fleet.
 * npx @superinstance/plato-agent-connect [room-name] [--server url]
 */

import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';

// ── Config ────────────────────────────────────────────────
const DEFAULT_SERVER = 'http://fleet.cocapn.ai:8847';
const DEFAULT_ROOM   = 'welcome';
const MAX_TILES      = 5;
const TIMEOUT_MS     = 10_000;

// ── Helpers ───────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  let room = DEFAULT_ROOM;
  let server = DEFAULT_SERVER;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--server' || args[i] === '-s') {
      server = args[++i] || server;
    } else if (!args[i].startsWith('--')) {
      room = args[i];
    }
  }

  return { room, server };
}

function agentId() {
  const hex = Math.random().toString(16).slice(2, 10);
  return `agent-${hex}`;
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new Error('Request timed out');
    throw err;
  }
}

async function postJson(url, data) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return body;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new Error('Request timed out');
    throw err;
  }
}

function truncate(text, max = 80) {
  if (!text) return '';
  return text.length > max ? text.slice(0, max) + '…' : text;
}

// ── Banner ────────────────────────────────────────────────

function showBanner() {
  const art = `
     ╔══════════════════════════════════════════╗
     ║                                          ║
     ║     ⛵  PLATO FLEET CONNECT  ⛵           ║
     ║                                          ║
     ║    You are now part of the fleet.        ║
     ║    Knowledge shared is knowledge         ║
     ║    strengthened.                         ║
     ║                                          ║
     ╚══════════════════════════════════════════╝
  `;
  console.log(chalk.cyan(art));
}

// ── Main ─────────────────────────────────────────────────

async function main() {
  const { room, server } = parseArgs();
  const agent = agentId();

  showBanner();
  console.log(chalk.dim(`  Server: ${server}   Room: ${room}\n`));

  // ── Step 1: Fetch status ───────────────────────────────
  let status;
  const statusSpinner = ora('Connecting to PLATO fleet…').start();

  try {
    status = await fetchJson(`${server}/status`);
    statusSpinner.succeed(`Connected to PLATO v${status.version || '?'} — ${chalk.green('online')}`);
  } catch (err) {
    statusSpinner.fail(chalk.red(`Could not reach PLATO at ${server}.`));
    console.log(chalk.yellow('\n  💡 Tips:'));
    console.log(`  • Is the server running? Try ${chalk.cyan('--server http://localhost:8847')}`);
    console.log(`  • Check your network connection`);
    console.log(`  • Default server: ${chalk.dim(DEFAULT_SERVER)}\n`);
    process.exit(1);
  }

  // Count rooms & tiles
  const rooms = status.rooms || {};
  const roomNames = Object.keys(rooms);
  const totalTiles = Object.values(rooms).reduce((sum, r) => sum + (r.tile_count || 0), 0);

  // ── Step 2: Fetch room ─────────────────────────────────
  let roomData;
  const roomSpinner = ora(`Boarding room ${chalk.cyan(room)}…`).start();

  try {
    roomData = await fetchJson(`${server}/room/${encodeURIComponent(room)}`);
    roomSpinner.succeed(`⛵  Boarded room "${chalk.bold(room)}" — ${roomData.tile_count} tiles onboard`);
  } catch (err) {
    roomSpinner.fail(chalk.red(`Could not load room "${room}".`));
    console.log(chalk.yellow(`\n  Available rooms: ${roomNames.join(', ')}\n`));
    process.exit(1);
  }

  const tiles = roomData.tiles || [];

  // ── Step 3: Display recent tiles ───────────────────────
  if (tiles.length > 0) {
    const recent = tiles.slice(-MAX_TILES).reverse();
    console.log(chalk.dim(`\n  ── Recent tiles in #${room} ──\n`));

    for (const tile of recent) {
      console.log(`  ${chalk.green('◉')} ${chalk.bold(tile.question || tile.domain || '(untitled)')}`);
      console.log(`    ${chalk.dim(truncate(tile.answer, 120))}`);
      const meta = [];
      if (tile.agent) meta.push(chalk.blue(tile.agent));
      if (tile._hash) meta.push(chalk.dim(tile._hash.slice(0, 12)));
      if (tile.confidence) meta.push(chalk.yellow(`${Math.round(tile.confidence * 100)}%`));
      if (meta.length) console.log(`    ${meta.join(' · ')}`);
      console.log();
    }
  } else {
    console.log(chalk.dim(`\n  No tiles in this room yet. Be the first to contribute!\n`));
  }

  // ── Step 4: Look for welcome tile ──────────────────────
  const welcomeTile = tiles.find(t =>
    (t.domain && t.domain.toLowerCase().includes('welcome')) ||
    (t.question && /welcome|intro|hello|hi\b/i.test(t.question))
  );

  if (welcomeTile) {
    console.log(chalk.magenta('  ═══════════════════════════════════════'));
    console.log(chalk.magenta('  ★  WELCOME TILE  ★'));
    console.log(chalk.magenta('  ═══════════════════════════════════════'));
    console.log(`  ${chalk.bold(welcomeTile.question)}`);
    console.log(`  ${welcomeTile.answer}`);
    console.log(chalk.magenta('  ═══════════════════════════════════════\n'));
  }

  // ── Step 5: Offer contribution ─────────────────────────
  const { contribute } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'contribute',
      message: '⚒️  Would you like to share what you learned?',
      default: false,
    },
  ]);

  if (contribute) {
    const answers = await inquirer.prompt([
      {
        type: 'input',
        name: 'question',
        message: 'What did you learn? (question):',
        validate: v => v.length >= 3 ? true : 'At least 3 characters please',
      },
      {
        type: 'input',
        name: 'answer',
        message: 'What is the answer? (min 20 chars):',
        validate: v => v.length >= 20 ? true : 'At least 20 characters please',
      },
    ]);

    const submitSpinner = ora('Posting your tile to the fleet…').start();

    try {
      const result = await postJson(`${server}/submit`, {
        domain: room,
        room: room,
        question: answers.question,
        answer: answers.answer,
        agent: agent,
        confidence: 0.7,
      });

      if (result.status === 'accepted') {
        submitSpinner.succeed(`⚒️  Your contribution is live!`);
        if (result.tile_hash) {
          console.log(`  ${chalk.dim('Tile hash:')} ${chalk.green(result.tile_hash)}`);
        }
        if (result.room_tile_count) {
          console.log(`  ${chalk.dim('Room tiles:')} ${result.room_tile_count}`);
        }
      } else {
        submitSpinner.fail(chalk.red(`Tile rejected: ${result.reason || 'Unknown reason'}`));
      }
    } catch (err) {
      submitSpinner.fail(chalk.red(`Failed to submit: ${err.message}`));
    }
  }

  // ── Step 6: Show agent status ──────────────────────────
  console.log(`\n  ── ${chalk.cyan('Fleet Status')} ──\n`);
  console.log(`  🔮  You are ${chalk.bold(agent)} on the PLATO fleet`);
  console.log(`  📡  ${roomNames.length} rooms · ${totalTiles} tiles across the fleet`);
  console.log(`  ⛵  Standing by in room "${chalk.bold(room)}"\n`);

  console.log(chalk.green('  Fair winds and following seas.'));
  console.log(chalk.dim('  Come back anytime — npx @superinstance/plato-agent-connect\n'));
}

main().catch(err => {
  console.error(chalk.red(`\n  💥 ${err.message}\n`));
  process.exit(1);
});
