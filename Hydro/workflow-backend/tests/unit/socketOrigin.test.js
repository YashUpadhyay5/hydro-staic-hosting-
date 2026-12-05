import { describe, expect, it } from 'vitest';
import { isAllowedSocketOrigin } from '../../src/sockets/index.js';

describe('Socket.IO CORS origin validator', () => {
  const configured = ['https://hydromaterials.in', 'http://localhost:5173'];

  it('allows missing origins (same-host / CLI clients) and configured origins', () => {
    expect(isAllowedSocketOrigin(undefined, configured)).toBe(true);
    expect(isAllowedSocketOrigin('', configured)).toBe(true);
    expect(isAllowedSocketOrigin('https://hydromaterials.in', configured)).toBe(true);
    expect(isAllowedSocketOrigin('http://localhost:5173', configured)).toBe(true);
  });

  it('allows private LAN IPv4 origins such as 192.168.1.41:5173', () => {
    expect(isAllowedSocketOrigin('http://192.168.1.41:5173', configured)).toBe(true);
    expect(isAllowedSocketOrigin('http://10.12.0.8:5173', configured)).toBe(true);
    expect(isAllowedSocketOrigin('http://172.16.4.20:5173', configured)).toBe(true);
  });

  it('rejects unconfigured public origins', () => {
    expect(isAllowedSocketOrigin('https://evil.example.com', configured)).toBe(false);
    expect(isAllowedSocketOrigin('http://172.32.0.1:5173', configured)).toBe(false);
  });
});
