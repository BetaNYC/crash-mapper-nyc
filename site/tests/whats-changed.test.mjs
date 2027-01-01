// The change log: it follows BetaNYC's What's changed standard, its page was made from it, and every page's menu has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('WHATS-CHANGED.md reads right, and the page was made from it', () => {
	execFileSync('python3', ['../scripts/whats_changed.py', 'check', '../WHATS-CHANGED.md'], { stdio: 'pipe' });
	execFileSync('npm', ['run', '--silent', 'whats-changed', '--', '--check'], { stdio: 'pipe' });
});

test('the menu has it, on a computer and on a phone', () => {
	for (const f of ['TopBar', 'Drawer']) assert.match(readFileSync(`src/lib/ui/${f}.svelte`, 'utf8'), /\{ABOUT\}whats-changed\//, f);
});
