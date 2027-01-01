'use client';
import {useState} from 'react';
import {Reading} from './Reading';
import type {NativeRouteProps} from './registry';
import {supportWords as w} from '@/lib/ui-strings';
export default function ContactPage(props:NativeRouteProps){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('');
 return <Reading page={props} emphasis="what-we-cannot-help-with"><form action="/api/_site/contact" method="post" encType="application/x-www-form-urlencoded" className="rr-message" data-shipsite-contact="" onSubmit={async e=>{
 e.preventDefault();if(busy)return;const form=e.currentTarget;setBusy(true);setStatus(w.busy);
 try{const r=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});if(!r.ok||!(await r.json()).ok)throw Error();form.reset();setStatus(w.sent)}catch{setStatus(w.failed)}finally{setBusy(false)}
 }}>
 <label>{w.name}<input name="name" autoComplete="name" maxLength={120} required/></label>
 <label>{w.email}<input type="email" autoComplete="email" name="email" maxLength={254} required/></label>
 <label>{w.message}<textarea name="message" rows={5} maxLength={4000} required/></label><p>{w.hint}</p>
 <button className="rr-send" disabled={busy} aria-busy={busy} type="submit">{busy?w.busy:w.send}</button><p data-shipsite-status="" role="status" aria-live="polite">{status}</p></form></Reading>
}
