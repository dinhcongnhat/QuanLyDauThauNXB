import { strict as assert } from 'node:assert';
import { LoginRateLimit } from '../src/auth/login-rate-limit';

const throttle = new LoginRateLimit();
const account = 'admin@example.test';
const ip = '192.0.2.1';

for (let attempt = 1; attempt <= 5; attempt++) {
  assert.equal(throttle.start(account, ip, attempt), 0);
  assert.equal(throttle.failure(account, attempt), attempt === 5 ? 180_000 : 0);
}
assert.equal(throttle.start(account, '192.0.2.2', 1_005), 179_000);
assert.equal(throttle.success(account, 1_005), 179_000);
assert.equal(throttle.failure(account, 1_005), 179_000);
assert.equal(throttle.start('another@example.test', ip, 1_005), 0);
assert.equal(throttle.start(account, ip, 180_005), 0);

assert.equal(throttle.failure(account, 180_010), 0);
assert.equal(throttle.success(account, 180_011), 0);
for (let attempt = 0; attempt < 4; attempt++) {
  assert.equal(throttle.failure(account, 180_012 + attempt), 0);
}
assert.equal(throttle.success(account, 180_016), 0);

const addressThrottle = new LoginRateLimit();
for (let attempt = 0; attempt < 60; attempt++) {
  assert.equal(addressThrottle.start(`user${attempt}@example.test`, ip, attempt), 0);
}
assert.equal(addressThrottle.start(account, ip, 60), 59_940);
assert.equal(addressThrottle.start(account, ip, 60_000), 0);
console.log('PASS login lock, expiry, successful reset and IP rate limit');
