import{describe,expect,it}from'vitest';
import{hashPin,validPin,validUsername,verifyPin}from'./security.ts';

describe('account security',()=>{
  it('accepts only an exact six-digit PIN',()=>{expect(validPin('123456')).toBe(true);expect(validPin('12345')).toBe(false);expect(validPin('12345a')).toBe(false)});
  it('restricts usernames to safe URL-neutral characters',()=>{expect(validUsername('dalton.rohil')).toBe(true);expect(validUsername('no spaces')).toBe(false);expect(validUsername('ab')).toBe(false)});
  it('salts and verifies PIN hashes without storing the PIN',()=>{const first=hashPin('654321'),second=hashPin('654321');expect(first.hash).not.toBe(second.hash);expect(first.hash).not.toContain('654321');expect(verifyPin('654321',first.salt,first.hash)).toBe(true);expect(verifyPin('111111',first.salt,first.hash)).toBe(false)});
});
