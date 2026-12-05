#!/usr/bin/env node
/**
 * antevo — Antevo from the terminal.
 *
 * A thin MCP client over the same servers an assistant connects to. Two
 * consequences worth stating, because they are the reason it is shaped this
 * way: there is no second API to keep in sync, and no second authorisation
 * model — scopes are enforced server-side, each server its own set, and this
 * inherits them.
 */
import { parseArgs } from './args.js';
import { connect, explainRefusal, textOf } from './client.js';
import { login } from './auth.js';
import { load, clear } from './store.js';
import { SERVERS, NEEDS_AUTH, type ServerName } from './config.js';
import { tremorText, boardText } from './format.js';
import * as own from './sources/commands.js';
import { terminal, TERMINAL_USAGE } from './terminal/run.js';

const USAGE = `antevo — Antevo from the terminal

  antevo login                      approve this machine (opens a code to confirm)
  antevo logout                     forget the stored credentials
  antevo whoami                     what this machine can reach

  antevo tools [--server NAME]      list tools, live from the server
  antevo call <tool> --arg k=v      call any tool; JSON in, JSON out
  antevo morning                    The 07:00 Brief (no account needed)
  antevo tremor                     this week's Tremor index (no account needed)
  antevo board                      today's business board for companies (no account needed)
  antevo brief                      the Executive Brief (no account needed)
  antevo ask <desk> <question>      ask an Antevo research desk (needs \`antevo login\`)

The terminal (your own market data and Antevo's reads on one screen; try --demo):
${TERMINAL_USAGE}

Your own market data (a provider key, your files or any MCP server; it never leaves this machine):
${own.SOURCES_USAGE}

  --server 0700|tremor|strategy|executive|trademark|wealth|mandates|research   default: executive
  --json                                                     raw JSON instead of text

The 07:00 Brief, Tremor Watch, Strategy Radar, Executive and trademark screening need no account. Wealth, Mandates and Research need one.
Docs: https://antevo.ch/mcp`;

function pickServer(flags: Set<string>, argv: string[]): ServerName {
  const i = argv.indexOf('--server');
  const name = i >= 0 ? argv[i + 1] : 'executive';
  if (!(name in SERVERS)) {
    throw new Error(`unknown server "${name}" — one of: ${Object.keys(SERVERS).join(', ')}`);
  }
  return name as ServerName;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(USAGE);
    return 0;
  }

  // --server takes a value; strip the pair before generic parsing so the value
  // is not mistaken for a positional argument.
  const si = argv.indexOf('--server');
  const cleaned = si >= 0 ? [...argv.slice(0, si), ...argv.slice(si + 2)] : argv;
  const { positional, args, flags } = parseArgs(own.stripValues(cleaned.slice(1), own.VALUE_FLAGS));
  const days = Number(own.valueOf(argv, 'days') ?? NaN);
  const server = pickServer(flags, argv);
  const asJson = flags.has('json');
  // A 401 from a server `antevo login` does not sign in to gets a plain reason.
  const refused = (e: unknown): never => { throw explainRefusal(e, server); };

  switch (cmd) {
    case 'login': {
      await login((d) => {
        console.log(`\n  Open:  ${d.verification_uri_complete ?? d.verification_uri}`);
        console.log(`  Code:  ${d.user_code}\n`);
        console.log('  Waiting for approval…');
      });
      console.log('  Approved. Credentials saved to ~/.antevo/credentials.json (0600).');
      return 0;
    }

    case 'logout': {
      await clear();
      console.log('  Signed out.');
      return 0;
    }

    case 'whoami': {
      const c = await load();
      if (!c?.client_id) { console.log('  Not signed in. Run `antevo login`.'); return 1; }
      const expires = c.expires_at ? new Date(c.expires_at * 1000).toISOString() : 'n/a';
      console.log(`  client_id  ${c.client_id}`);
      console.log(`  scope      ${c.scope ?? '(none)'}`);
      console.log(`  expires    ${expires}`);
      console.log(`  refresh    ${c.refresh_token ? 'present' : 'absent'}`);
      return 0;
    }

    case 'tools': {
      const client = await connect(server).catch(refused);
      const { tools } = await client.listTools().catch(refused);
      await client.close();
      if (asJson) { console.log(JSON.stringify(tools, null, 2)); return 0; }
      for (const t of tools) {
        console.log(`  ${t.name}${t.title ? `  — ${t.title}` : ''}`);
      }
      console.log(`\n  ${tools.length} tools on ${server}`);
      return 0;
    }

    case 'call': {
      const name = positional[0];
      if (!name) { console.error('  usage: antevo call <tool> [--arg k=v …]'); return 2; }
      const client = await connect(server).catch(refused);
      const result: any = await client.callTool({ name, arguments: args }).catch(refused);
      await client.close();
      // structuredContent when the tool provides it — the Executive tools do,
      // and it is already the parsed object rather than a string to re-parse.
      if (asJson || result?.structuredContent) {
        console.log(JSON.stringify(result.structuredContent ?? result, null, 2));
      } else {
        console.log(textOf(result));
      }
      return result?.isError ? 1 : 0;
    }

    case 'morning': {
      const client = await connect('0700');
      const result: any = await client.callTool({
        name: 'get_morning_brief',
        arguments: args,
      });
      await client.close();
      if (asJson) { console.log(JSON.stringify(result.structuredContent ?? result, null, 2)); }
      else { console.log(textOf(result)); }
      return result?.isError ? 1 : 0;
    }

    case 'tremor': {
      const client = await connect('tremor');
      const result: any = await client.callTool({ name: 'get_tremor_index', arguments: args });
      await client.close();
      if (asJson) { console.log(JSON.stringify(result.structuredContent ?? result, null, 2)); }
      else { console.log(tremorText(result.structuredContent) ?? textOf(result)); }
      return result?.isError ? 1 : 0;
    }

    case 'board': {
      const client = await connect('strategy');
      const result: any = await client.callTool({ name: 'get_business_board', arguments: args });
      await client.close();
      if (asJson) { console.log(JSON.stringify(result.structuredContent ?? result, null, 2)); }
      else { console.log(boardText(result.structuredContent) ?? textOf(result)); }
      return result?.isError ? 1 : 0;
    }

    case 'brief': {
      const client = await connect('executive');
      const result: any = await client.callTool({
        name: 'get_executive_brief',
        arguments: args,
      });
      await client.close();
      if (asJson) { console.log(JSON.stringify(result.structuredContent ?? result, null, 2)); }
      else { console.log(textOf(result)); }
      return 0;
    }

    case 'ask': {
      // antevo ask rates "What does the desk make of the next SNB decision?"
      // Desks: antevo tools --server research lists them in ask_desk's schema.
      const desk = positional[0];
      const question = positional.slice(1).join(' ').trim();
      if (!desk || !question) {
        console.error('  usage: antevo ask <desk> <question>   e.g. antevo ask rates "the next SNB decision?"');
        return 2;
      }
      const client = await connect('research').catch((e) => { throw explainRefusal(e, 'research'); });
      const result: any = await client
        .callTool({ name: 'ask_desk', arguments: { ...args, desk, question } }, undefined, { timeout: 300_000 })
        .catch((e) => { throw explainRefusal(e, 'research'); });
      await client.close();
      if (asJson) { console.log(JSON.stringify(result.structuredContent ?? result, null, 2)); }
      else { console.log(textOf(result)); }
      return result?.isError ? 1 : 0;
    }

    case 'terminal': {
      const n = (name: string) => { const v = Number(own.valueOf(argv, name)); return Number.isFinite(v) && v > 0 ? v : undefined; };
      return terminal({ symbols: positional, demo: flags.has('demo'), once: flags.has('once'), plain: flags.has('plain'),
        theme: own.valueOf(argv, 'theme'), width: n('width'), height: n('height') });
    }

    case 'sources':
      return own.sources(positional, argv, asJson);

    case 'px':
      return own.px(positional, asJson);

    case 'history':
      return own.history(positional[0], Number.isFinite(days) && days > 0 ? days : 365, asJson);

    case 'peers':
      return own.peers(positional[0], own.valueOf(argv, 'peers'), asJson);

    case 'tech':
      return own.tech(positional[0], own.valueOf(argv, 'benchmark'), Number.isFinite(days) && days > 0 ? days : 400, asJson,
        async (symbol) => {
          // No history source of your own: Antevo's technical read, in words and percentages.
          const client = await connect('wealth').catch((e) => {
            throw new Error(`${e instanceof Error ? e.message : e}. Or add your own history source: antevo sources add fmp`);
          });
          const result: any = await client.callTool({ name: 'run_technical_analysis',
            arguments: { identifier: symbol, analysis_mode: 'analysis', ...(own.valueOf(argv, 'benchmark') ? { benchmark: own.valueOf(argv, 'benchmark') } : {}) } });
          await client.close();
          if (asJson) console.log(JSON.stringify(result.structuredContent ?? result, null, 2));
          else console.log(`${textOf(result)}\n\n  Source: Antevo. Add your own history source for levels: antevo sources add fmp`);
          return result?.isError ? 1 : 0;
        });

    default:
      console.error(`  unknown command "${cmd}"\n`);
      console.log(USAGE);
      return 2;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(`  ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
