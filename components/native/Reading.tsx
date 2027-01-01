import type {ReactNode} from 'react';
import {Section,Faq} from '@/components/Layout';
import {SiteHeader,SiteFooter} from '@/components/site/SiteChrome';
import type {NativeRouteProps} from './registry';
import {supportWords as w} from '@/lib/ui-strings';
function linked(text:string){return text.split(/(\[[^\]]+\]\(\/[^)]*\))/g).map((part,i)=>{const m=part.match(/^\[(.+?)\]\((\/[^)]*)\)$/);return m?<a key={i} href={m[2]}>{m[1]}</a>:part})}
export function Reading({page,children,emphasis}: {page:NativeRouteProps;children?:ReactNode;emphasis?:string}){
 const {config,content,route}=page;
 return <><SiteHeader config={config}/><main id="main" className="rr-reading">
 <Section level={1} title={content.h1}><p>{linked(content.heroText||'')}</p>{children}
 {content.ctas?.length ? <p className="rr-actions">{content.ctas.map(a=><a key={a.label} href={a.href}>{a.label}</a>)}</p>:null}</Section>
 {content.sections.map(s=>{const t=s.table;return <Section key={s.id} id={s.id} title={s.title} band={s.id===emphasis}>
 {s.body && <p>{linked(s.body)}</p>}
 {s.items?.map(it=><dl key={it.title}><dt>{it.title}</dt><dd>{linked(it.body)}</dd></dl>)}
 {t&&<div className="ss-scroll"><table><caption>{t.caption} {t.lastCheckedAt&&<time dateTime={t.lastCheckedAt}>{t.lastCheckedAt}</time>}</caption><thead><tr>{t.columns.map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody>{t.rows.map((r,i)=><tr key={i}>{r.cells.map((v,j)=>j?<td key={j}>{v}</td>:<th scope="row" key={j}>{v}</th>)}</tr>)}</tbody></table></div>}
 </Section>})}
 {content.faq?.length?<Section title={w.questions}><Faq items={content.faq.map(q=>({key:q.question,question:q.question,answer:linked(q.answer)}))}/></Section>:null}
 {!content.ctas?.some(c=>c.href==='/')&&<Section><p><a href="/">{w.tool}</a></p></Section>}
 </main><SiteFooter config={config}/></>
}
