import {check} from './domain.js';
const encoder=new TextEncoder();
export async function fingerprint(value) {
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export function peerIp(request) {
 // Set by Cloudflare at its edge. Never use caller-controlled X-Forwarded-For.
 return request.headers.get('CF-Connecting-IP') || 'unknown-peer';
}
export async function limit(env,binding,key) {
 const limiter=env[binding] || env.AUTH_LIMITER;
 check(limiter,'Protection temporarily unavailable',503);
 check((await limiter.limit({key:await fingerprint(binding+':'+key)})).success,'Too many requests. Try again in a minute.',429);
}
export async function readBody(request,max) {
 const reader=request.body?.getReader();if(!reader)return '';
 const chunks=[];let size=0;
 try {while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();check(false,'Request too large',413);}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return new TextDecoder().decode(bytes);
}
export async function verifySignup(request,env,token,fetcher=fetch) {
 check(env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY && env.TURNSTILE_HOSTNAMES,'Sign-up is temporarily unavailable',503);
 check(typeof token==='string' && token.length>0 && token.length<=2048,'Complete the verification challenge',400);
 let result;
 try {
  const res=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token}),signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw new Error('verification unavailable');result=await res.json();
 } catch {check(false,'Verification unavailable. Please try again.',503);}
 const hosts=env.TURNSTILE_HOSTNAMES.split(',').map(s=>s.trim());
 check(result.success===true && result.action==='signup' && hosts.includes(result.hostname),'Verification failed. Please try again.',403);
 const age=Date.now()-Date.parse(result.challenge_ts);
 check(Number.isFinite(age) && age>=-60000 && age<=300000,'Verification expired. Please try again.',403);
 // Siteverify replay rejection is eventually consistent: enforce single use in D1 too.
 const used=await env.DB.prepare('INSERT OR IGNORE INTO challenge_redemptions(token_hash,expires_at) VALUES (?,?)').bind(await fingerprint(token),Date.now()+600000).run();
 check(used.meta.changes===1,'Verification already used. Please try again.',403);
}

export const securityHeaders = {"Content-Security-Policy": "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=()"};
