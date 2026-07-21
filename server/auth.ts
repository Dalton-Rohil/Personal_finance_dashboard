import crypto from 'node:crypto';
import type{NextFunction,Request,Response}from'express';
import{db,initialiseUser}from'./db.ts';
import{hashPin,validPin,validUsername,verifyPin}from'./security.ts';

export{hashPin,validPin,validUsername,verifyPin};

export type AuthUser={id:number;username:string;display_name:string;role:'admin'|'user';active:number;must_change_pin:number};
declare global{namespace Express{interface Request{user?:AuthUser}}}

const SESSION_DAYS=7;
const attempts=new Map<string,{count:number;until:number}>();
const cookies=(req:Request)=>Object.fromEntries((req.headers.cookie||'').split(';').filter(Boolean).map(item=>{const[name,...rest]=item.trim().split('=');return[name,decodeURIComponent(rest.join('='))]}));
const tokenHash=(token:string)=>crypto.createHash('sha256').update(token).digest('hex');
export function createSession(res:Response,userId:number){const token=crypto.randomBytes(32).toString('base64url'),expires=new Date(Date.now()+SESSION_DAYS*86400000);db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),userId,expires.toISOString());const secure=process.env.NOIR_SECURE_COOKIES==='true'?'; Secure':'';res.setHeader('Set-Cookie',`noir_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS*86400}${secure}`)}
export function clearSession(req:Request,res:Response){const token=cookies(req).noir_session;if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));res.setHeader('Set-Cookie','noir_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')}
export function auth(req:Request,_res:Response,next:NextFunction){const token=cookies(req).noir_session;if(token){const row=db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.active,u.must_change_pin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND datetime(s.expires_at)>datetime('now') AND u.active=1`).get(tokenHash(token)) as AuthUser|undefined;if(row)req.user=row}next()}
export function requireAuth(req:Request,res:Response,next:NextFunction){if(!req.user)return res.status(401).json({error:'Sign in required'});next()}
export function requireAdmin(req:Request,res:Response,next:NextFunction){if(req.user?.role!=='admin')return res.status(403).json({error:'Master account required'});next()}
export function checkRateLimit(key:string){const now=Date.now(),entry=attempts.get(key);if(entry&&entry.until>now&&entry.count>=5)return false;if(!entry||entry.until<=now)attempts.set(key,{count:0,until:now+15*60_000});return true}
export function recordFailure(key:string){const entry=attempts.get(key)||{count:0,until:Date.now()+15*60_000};entry.count++;attempts.set(key,entry)}
export function clearFailures(key:string){attempts.delete(key)}
export function createUser(username:string,displayName:string,pin:string,role:'admin'|'user',mustChange=false){const{salt,hash}=hashPin(pin);const result=db.prepare('INSERT INTO users(username,display_name,pin_hash,pin_salt,role,must_change_pin) VALUES(?,?,?,?,?,?)').run(username.toLowerCase(),displayName,hash,salt,role,mustChange?1:0);initialiseUser(Number(result.lastInsertRowid));return Number(result.lastInsertRowid)}
