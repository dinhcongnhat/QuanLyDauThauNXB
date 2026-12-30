import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const need = (name: string) => { const value = process.env[name]; if (!value) throw new Error(`Thiếu ${name}. Xem docs/refactor/TEST_REPORT.md`); return value; };

/** Trình duyệt cho kiểm thử giao diện. Cần serve-ui.ts và frontend đang chạy cục bộ. */
export async function browse() {
  const base = need('WF_UI_URL');
  if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Chỉ chạy với giao diện thử cục bộ');
  const session = JSON.parse(readFileSync(need('WF_UI_SESSION'), 'utf8'));
  const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WF_UI_CHROMIUM || undefined });
  const shots = process.env.WF_UI_SHOTS;
  const errors: string[] = [];
  const open = async (who: string) => {
    const user = session.users[who];
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', acceptDownloads: true });
    await context.addInitScript(([token, value]: string[]) => { localStorage.setItem('token', token); if (!localStorage.getItem('user')) localStorage.setItem('user', value); }, [user.token, JSON.stringify({ id: user.id, name: user.name, role: who === 'admin' ? 'ADMIN' : 'USER', permissions: [] })]);
    const page = await context.newPage();
    page.setDefaultTimeout(Number(process.env.WF_UI_TIMEOUT) || 10_000);
    page.on('pageerror', (error: Error) => errors.push(`${who}: ${error.message}`));
    return page;
  };
  const shot = async (page: any, name: string) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };
  const button = (page: any, name: string | RegExp, exact = true) => page.getByRole('button', { name, exact });
  return { base, session, browser, errors, open, shot, button };
}
