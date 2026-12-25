import type { Response } from 'express';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

type Action = 'verify' | 'reset' | 'invite';
const actions = {
  verify: ['verify-email', 'Confirme seu e-mail na Clicko', 'O link é válido por 24 horas.'],
  reset: ['reset-password', 'Redefina sua senha da Clicko', 'O link é válido por 30 minutos.'],
  invite: ['accept-invite', 'Convite para uma equipe da Clicko', 'Aceite apenas convites que você reconhece.'],
} as const;

export function mailSettings(env = process.env) {
  if (env.NODE_ENV !== 'production' || env.AUTH_MAIL_VALIDATED !== 'true' || Buffer.from(env.AUTH_OUTBOX_KEY || '', 'base64').length !== 32 || !env.RESEND_API_KEY?.trim() || !env.AUTH_MAIL_FROM?.trim()) return;
  try {
    const url = new URL(env.PUBLIC_APP_URL || '');
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return;
    return { origin: url.origin, from: env.AUTH_MAIL_FROM.trim(), key: env.RESEND_API_KEY.trim() };
  } catch { return; }
}

export function actionMessage(origin: string, kind: Action, token: string) {
  const [route, subject, notice] = actions[kind];
  const url = new URL('/' + route, origin);
  url.hash = new URLSearchParams({ token }).toString();
  const html = `<div style="font:16px Arial;color:#fff;background:#111;padding:32px;border-radius:16px"><strong style="color:#ff7f50">Clicko Studios</strong><h2>${subject}</h2><p>${notice}</p><p><a style="display:inline-block;background:#ff7f50;color:#000;padding:14px;border-radius:10px" href="${url.href}">${subject}</a></p><small>Se não solicitou esta ação, ignore este e-mail.</small></div>`;
  return { subject, html, text: [subject, url.href, notice, 'Se não solicitou esta ação, ignore este e-mail.'].join('\n\n') };
}

function key(){
  const bytes=Buffer.from(process.env.AUTH_OUTBOX_KEY || '', 'base64');
  if(bytes.length!==32)throw Error('AUTH_OUTBOX_KEY_REQUIRED');
  return bytes;
}
export function deliverAfterCommit(res:Response,kind:Action,to:string,token:string){
  const settings=mailSettings();
  if(!settings)return;
  const id=randomUUID(), iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key(),iv);
  cipher.setAAD(Buffer.from(id));
  const body=JSON.stringify({from:settings.from,to:[to],...actionMessage(settings.origin,kind,token)});
  const payload=Buffer.concat([iv,cipher.update(body),cipher.final(),cipher.getAuthTag()]).toString('base64');
  res.locals.identityMail={id,payload,digest:createHash('sha256').update(token).digest('hex')};
}

export async function processMail(pool:Pool, transport=fetch){
  const settings=mailSettings();
  if(!settings)return;
  const {rows:[job]}=await pool.query(`UPDATE identity_mail SET due=now()+interval '1 minute', attempts=attempts+1
    WHERE id=(SELECT id FROM identity_mail WHERE due<=now() ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING *,created<now()-interval '23 hours' AS expired`);
  if(!job)return;
  const checking=!!job.provider_id;
  let state=checking?'accepted':'queued', provider=job.provider_id;
  let delay:number|null=checking?300:Math.min(1800,15*2**job.attempts);
  try{
    if(job.expired||job.attempts>(checking?270:8)){
      state=checking?'unconfirmed':'failed';delay=null;
    }else{
      let body:string|undefined;
      if(!checking){
        const buf=Buffer.from(job.payload,'base64');
        const decipher=createDecipheriv('aes-256-gcm',key(),buf.subarray(0,12));
        decipher.setAAD(Buffer.from(job.id));
        decipher.setAuthTag(buf.subarray(-16));
        body=Buffer.concat([decipher.update(buf.subarray(12,-16)),decipher.final()]).toString();
        const active=await pool.query(`SELECT FROM identity_mail WHERE id=$1 AND state='queued'
          AND (EXISTS(SELECT FROM identity_action WHERE digest=$2 AND expires>now()) OR
          EXISTS(SELECT FROM identity_invite WHERE digest='sha256:'||$2))`,[job.id,job.digest]);
        if(!active.rowCount){await pool.query("UPDATE identity_mail SET state='cancelled',payload=NULL,due=NULL WHERE id=$1 AND state='queued'",[job.id]);return;}
      }
      const response=await transport('https://api.resend.com/emails'+(checking?'/'+encodeURIComponent(provider):''),{
        method:checking?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(10000),body,
        headers:{Authorization:'Bearer '+settings.key,'Content-Type':'application/json',...(!checking?{'Idempotency-Key':job.id}:{})}
      });
      if(response.ok){
        const result=await response.json();
        if(!checking && typeof result.id==='string' && result.id){provider=result.id;state='accepted';delay=60;}
        if(checking && ['delivered','bounced','complained','failed','suppressed'].includes(result.last_event)){
          state=result.last_event;delay=null;
        }
      }else if(!checking && [400,422].includes(response.status)){state='rejected';delay=null;}
    }
  }catch{console.warn('AUTH_MAIL_RETRY');}
  await pool.query(`UPDATE identity_mail SET state=$2,provider_id=$3,due=now()+$4::int*interval '1 second',
    payload=CASE WHEN $2='queued' THEN payload END WHERE id=$1 AND attempts=$5 AND state IN ('queued','accepted')`,
    [job.id,state,provider,delay,job.attempts]);
}
export function startMailWorker(pool:Pool){
  let pending:Promise<void>|undefined;
  const timer=setInterval(()=>{
    if(!pending)pending=processMail(pool).catch(()=>{console.warn('AUTH_OUTBOX_UNAVAILABLE');}).finally(()=>{pending=undefined;});
  },2000);
  timer.unref();
  return async()=>{clearInterval(timer);await pending;};
}
