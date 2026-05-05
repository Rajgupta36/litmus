#!/usr/bin/env node

import { Command } from 'commander';
import { startCommand } from './commands/start.js';
import { stopCommand } from './commands/stop.js';
import { statusCommand } from './commands/status.js';

const VERSION = '1.0.0';

const program = new Command();

program
  .name('ducky')
  .description('AI Usage Tracker — passively monitors AI coding tool signals during a dev session')
  .version(VERSION);

program
  .command('start')
  .description('Begin tracking AI usage in the current project directory')
  .option('-d, --dir <path>', 'Project directory to track (defaults to cwd)')
  .action(async (options: { dir?: string }) => {
    await startCommand({ projectRoot: options.dir });
  });

program
  .command('stop')
  .description('Stop tracking and generate a ducky-report.json summary')
  .option('-d, --dir <path>', 'Project directory (defaults to cwd)')
  .action(async (options: { dir?: string }) => {
    await stopCommand({ projectRoot: options.dir });
  });

program
  .command('status')
  .description('Show live statistics for the current tracking session')
  .option('-d, --dir <path>', 'Project directory (defaults to cwd)')
  .action((options: { dir?: string }) => {
    statusCommand({ projectRoot: options.dir });
  });

program.parse(process.argv);
