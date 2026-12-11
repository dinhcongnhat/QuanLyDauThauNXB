import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { JwtStrategy } from '../src/auth/jwt.strategy';
import { validateDocxAttachmentForMerge } from '../src/utils/docx-template-renderer';
import * as JSZip from 'jszip';
import { getChatAttachmentMimeType } from '../src/chat/chat-attachment-mime';
import { isBrowserPushEndpoint } from '../src/notifications/browser-push-endpoint';
import { downloadOnlyOfficeSave, resolveOnlyOfficeSaveUrl } from '../src/utils/onlyoffice-url';
import { requiredEnv } from '../src/utils/required-env';

test('chat file types are selected from the supported extension', () => {
  assert.equal(getChatAttachmentMimeType('image.PNG'), 'image/png');
  assert.equal(getChatAttachmentMimeType('notes.txt'), 'text/plain');
  assert.equal(getChatAttachmentMimeType('diagram.svg'), undefined);
});

test('push accepts the supported HTTPS browser services', () => {
  assert.equal(isBrowserPushEndpoint('https://fcm.googleapis.com/send/demo'), true);
  assert.equal(isBrowserPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/example'), true);
  assert.equal(isBrowserPushEndpoint('https://web.push.apple.com/example'), true);
  assert.equal(isBrowserPushEndpoint('https://push.example.test/messages/id'), false);
  assert.equal(isBrowserPushEndpoint('http://fcm.googleapis.com/send/demo'), false);
  assert.equal(isBrowserPushEndpoint(null), false);
});

test('required configuration fails closed', () => {
  delete process.env.SECURITY_TEST_REQUIRED_SETTING;
  assert.throws(() => requiredEnv('SECURITY_TEST_REQUIRED_SETTING'), /Missing required environment variable/);
});

test('OnlyOffice resolves saved documents only from configured locations', () => {
  process.env.ONLYOFFICE_URL = '/onlyoffice';
  process.env.ONLYOFFICE_INTERNAL_URL = 'http://onlyoffice.test';
  process.env.ONLYOFFICE_INTERNAL_APP_URL = 'http://nginx.test:8081';
  process.env.APP_URL = 'https://app.example.test';
  const cachePath = '/cache/files/data/doc-1/output.docx';
  const output = 'http://onlyoffice.test' + cachePath + '?ticket=fixture';
  for (const site of ['https://app.example.test', 'http://nginx.test:8081']) {
    assert.equal(resolveOnlyOfficeSaveUrl(site + '/onlyoffice' + cachePath + '?ticket=fixture')?.href, output);
  }
  assert.equal(resolveOnlyOfficeSaveUrl(output)?.href, output);
  assert.equal(resolveOnlyOfficeSaveUrl('https://other.example.test/onlyoffice' + cachePath), undefined);
  assert.equal(resolveOnlyOfficeSaveUrl('http://onlyoffice.test/healthcheck'), undefined);
});

test('OnlyOffice downloads apply timeout, redirect, and size limits', async (context) => {
  const url = new URL('http://onlyoffice.test/cache/files/data/doc-1/output.docx');
  const fetchMock = context.mock.method(globalThis, 'fetch', async (...[, options]: Parameters<typeof fetch>) => {
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal);
    return new Response('office document fixture');
  });
  assert.equal((await downloadOnlyOfficeSave(url)).toString(), 'office document fixture');
  assert.equal(fetchMock.mock.callCount(), 1);
  fetchMock.mock.mockImplementation(async () => new Response('fixture', {
    headers: { 'content-length': String(51 * 1024 * 1024) },
  }));
  await assert.rejects(downloadOnlyOfficeSave(url), /Unable to download/);
});

test('JWT sessions require the current credential version', async () => {
  process.env.JWT_SECRET ||= 'test-jwt-fixture-key';
  const strategy = new JwtStrategy({
    resolve: async () => ({
      user: { id: 'fixture', email: 'fixture@example.test', role: 'USER', sessionVersion: 2 },
      effectivePermissions: [],
    }),
  } as any);
  assert.equal((await strategy.validate({ sub: 'fixture', sessionVersion: 2 })).sub, 'fixture');
  await assert.rejects(strategy.validate({ sub: 'fixture', sessionVersion: 1 }), { status: 401 });
  await assert.rejects(strategy.validate({ sub: 'fixture' }), { status: 401 });
});

test('a normal DOCX archive is accepted for merging', async () => {
  const zip = new JSZip();
  zip.file('word/document.xml', '<w:document><w:body><w:p/></w:body></w:document>');
  await validateDocxAttachmentForMerge(await zip.generateAsync({ type: 'nodebuffer' }));
});
