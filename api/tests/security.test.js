import test from 'node:test';
import assert from 'node:assert/strict';
import { getClientIP, signJwt } from '../src/middleware/security.js';
import jwt from 'jsonwebtoken';

test('getClientIP prioritizes CF-Connecting-IP header', () => {
  const ip = getClientIP({
    headers: { 'cf-connecting-ip': '203.0.113.10' },
    ip: '10.0.0.5',
  });
  assert.equal(ip, '203.0.113.10');
});

test('signJwt encodes user id, username, and role', () => {
  process.env.JWT_SECRET = 'test-secret-key-for-unit-test';
  const token = signJwt({ id: 1, username: 'admin', role: 'superadmin' });
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(decoded.id, 1);
  assert.equal(decoded.username, 'admin');
  assert.equal(decoded.role, 'superadmin');
});
