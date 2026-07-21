import crypto from'node:crypto';

export const validUsername=(value:string)=>/^[a-zA-Z0-9._-]{3,24}$/.test(value);
export const validPin=(value:string)=>/^\d{6}$/.test(value);
export const hashPin=(pin:string,salt=crypto.randomBytes(16).toString('hex'))=>({salt,hash:crypto.scryptSync(pin,salt,64).toString('hex')});
export const verifyPin=(pin:string,salt:string,hash:string)=>{const actual=crypto.scryptSync(pin,salt,64);const expected=Buffer.from(hash,'hex');return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected)};
