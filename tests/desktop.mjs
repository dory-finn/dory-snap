import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const name = 'Snap validation';
const home = process.env.HOME;
const out = home + '/Downloads';
let proc, browser, page;
async function until(fn, seconds = 45) {
    for (let i = 0; i < 4 * seconds; i++) {
        if (proc.exitCode !== null || proc.signalCode) throw Error('Desktop exited early: ' + (proc.exitCode ?? proc.signalCode));
        const value = await fn();
        if (value) return value;
        await delay(250);
    }
    throw Error('Timeout waiting for ' + fn.toString().slice(0, 100));
}
async function start(port) {
    proc = spawn('snap', ['run', 'dory', '--remote-debugging-port=' + port], { stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [proc.stdout, proc.stderr]) stream.on('data', buf => {
        for (const line of String(buf).split('\n')) {
            if (line && !/cookie|token|secret|password|devtools|authorization|session|key=|credential|https?:/i.test(line)) console.log(line.slice(0, 220));
        }
    });
    const url = 'http://127.0.0.1:' + port;
    await until(() => fetch(url + '/json/version').then(r => r.ok).catch(() => false));
    browser = await chromium.connectOverCDP(url, { noDefaults: true });
    page = await until(() => browser.contexts().flatMap(c => c.pages()).find(p => /^http:\/\/127\.0\.0\.1:/.test(p.url())), 75);
    page.setDefaultTimeout(15000);
    if (port === 9431) {
        await page.waitForURL(/\/welcome$/);
        await shot('welcome');
        await page.getByRole('button', { name: 'Get started', exact: true }).click();
    }
    await page.waitForURL(/\/[^/]+\/(?:connections|work|[^/]+\/sql-console)(\?.*)?$/, { timeout: 35000 });
    const label = await readFile('/proc/' + proc.pid + '/attr/current', 'utf8');
    console.log('AppArmor:', label);
    assert.match(label, /snap\.dory\.dory \(enforce\)/);
    const u = new URL(page.url());
    if (!u.pathname.endsWith('/connections')) await page.goto(u.origin + '/' + u.pathname.split('/')[1] + '/connections');
    await page.getByTestId('add-connection').first().waitFor();
    const close = page.getByTestId('release-album').getByRole('button', { name: 'Close', exact: true });
    await close.click({ timeout: 3000 }).catch(() => {});
    console.log('PASS Linux workspace');
}
async function stop() {
    proc.kill('SIGTERM');
    for (let i = 0; i < 60 && proc.exitCode === null && !proc.signalCode; i++) await delay(250);
    assert(proc.exitCode !== null || proc.signalCode);
    await browser.close();
    await delay(2000);
}
const shot = file => page.screenshot({ path: 'evidence/' + file + '.png', timeout: 5000 });
const card = () => page.getByTestId('connection-card').filter({ hasText: name }).first();
try {
    await start(9431);
    await page.getByTestId('add-connection').first().click();
    const dialog = page.getByTestId('connection-dialog');
    await dialog.getByRole('button', { name: 'SQLite', exact: true }).click();
    await dialog.getByText('Create new database', { exact: true }).click();
    await dialog.getByLabel(/Data source name/i).fill(name);
    await dialog.getByTestId('save-connection').click();
    await card().waitFor();
    const id = await card().getAttribute('data-connection-id');
    assert(id);
    console.log('PASS SQLite creation');
    await shot('sources');
    await page.goto(page.url().replace(/\/connections.*$/, '/' + id + '/sql-console'));
    const run = page.getByTestId('run-query').filter({ visible: true }).first();
    const open = page.getByRole('button', { name: /^(New console|Add tab)$/, disabled: false }).first();
    await open.or(run).first().waitFor();
    if (!await run.isVisible()) await open.click();
    await run.waitFor();
    await page.locator('.monaco-editor:visible .view-lines').first().click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('SELECT 6 * 7 AS answer;');
    await shot('sql');
    await run.click();
    const table = page.getByTestId('result-table').filter({ visible: true }).first();
    await table.getByRole('tab', { name: /^Result 1/ }).click();
    await table.getByRole('button', { name: 'Download CSV' }).waitFor();
    console.log('PASS query result table');
    await shot('result');
    await table.getByRole('button', { name: 'Download CSV' }).click();
    const session = await page.context().newCDPSession(page);
    await session.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: out });
    await page.getByRole('menuitem', { name: 'CSV', exact: true }).click();
    const csv = await until(async () => (await readdir(out)).find(n => n.endsWith('.csv')), 15);
    const body = (await readFile(out + '/' + csv, 'utf8')).replaceAll('"', '').trim();
    assert.match(body, /^answer\r?\n42$/);
    console.log('PASS exported CSV content');
    await stop();
    await start(9432);
    await card().waitFor();
    assert.equal(await card().getAttribute('data-connection-id'), id);
    console.log('PASS persisted SQLite connection across restart');
    await shot('restart');
    await stop();
    process.exit(0);
} catch (e) {
    console.error(String(e).slice(0, 900));
    if (page && !page.isClosed()) {
        console.log('Route:', new URL(page.url()).pathname);
        console.log((await page.locator('body').innerText({timeout: 2000}).catch(() => '')).slice(0, 900));
        await shot('failure').catch(() => {});
    }
    try { console.log(execFileSync('xwininfo', ['-root', '-tree'], {encoding:'utf8'}).split('\n').filter(s => /Dory|Error|Save As/i.test(s)).slice(0, 8)); } catch {}
    proc?.kill();
    process.exit(1);
}
