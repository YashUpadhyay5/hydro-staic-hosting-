import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFileSha256Hex, sha256HexFromBytes } from '../src/modules/workflow/utils/sha256.js';

function nodeSha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

test('sha256HexFromBytes matches Node native SHA-256 across edge lengths and binary bytes', () => {
  const samples = [
    new Uint8Array(0),
    new TextEncoder().encode('abc'),
    new TextEncoder().encode('hello world — workflow attachment test 🚀'),
    new Uint8Array(55).fill(0x61), // exact single-block boundary before length padding
    new Uint8Array(56).fill(0x62), // exact spill to 2 blocks
    new Uint8Array(64).fill(0x63), // exact block size
    new Uint8Array(128).fill(0x64),
    Uint8Array.from({ length: 512 }, (_, idx) => (idx * 73) & 0xff),
  ];

  for (const bytes of samples) {
    assert.equal(sha256HexFromBytes(bytes), nodeSha256Hex(bytes));
  }
});

test('computeFileSha256Hex falls back cleanly when crypto.subtle is undefined (HTTP LAN)', async () => {
  const payload = Uint8Array.from({ length: 1024 }, (_, idx) => (idx * 31) & 0xff);
  const blob = new Blob([payload], { type: 'application/octet-stream' });

  const fallbackDigest = await computeFileSha256Hex(blob, {});
  const nullCryptoDigest = await computeFileSha256Hex(blob, undefined);
  const nativeDigest = await computeFileSha256Hex(blob);

  const expected = nodeSha256Hex(payload);
  assert.equal(fallbackDigest, expected);
  assert.equal(nullCryptoDigest, expected);
  assert.equal(nativeDigest, expected);
});
