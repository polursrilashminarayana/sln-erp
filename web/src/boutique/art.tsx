// Drawn clothes for the website: shown in the item's own colour until the shop adds a real photo, and in the home banners.
import { useMemo } from 'react';
import type { Card } from '../shop/cart';
/* eslint-disable */
const hx=(h:string)=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mix=(a:string,b:string,t:number)=>{const x=hx(a),y=hx(b);return'#'+x.map((v,i)=>Math.round(v+(y[i]-v)*t).toString(16).padStart(2,'0')).join('')};
let uid=0;
const PAT:Record<string,(c:string)=>string>={
 plain:()=>'',
 butta:c=>`<path d="M9 5c5 3 5 9 0 13c-5-4-5-10 0-13zM27 23c5 3 5 9 0 13c-5-4-5-10 0-13z" fill="${c}"/>`,
 dots:c=>`<circle cx="9" cy="9" r="2.6" fill="${c}"/><circle cx="27" cy="27" r="2.6" fill="${c}"/>`,
 stripe:c=>`<path d="M6 0V36M18 0V36M30 0V36" stroke="${c}" stroke-width="2"/>`,
 check:c=>`<path d="M9 0V36M27 0V36M0 9H36M0 27H36" stroke="${c}" stroke-width="2.2" opacity=".75"/>`,
 floral:c=>`<g fill="${c}"><circle cx="10" cy="6" r="3.4"/><circle cx="6" cy="11" r="3.4"/><circle cx="14" cy="11" r="3.4"/><circle cx="28" cy="24" r="3.4"/><circle cx="24" cy="29" r="3.4"/><circle cx="32" cy="29" r="3.4"/></g><path d="M20 12q6 0 7 6M2 28q6-1 8 5" stroke="${c}" fill="none" stroke-width="1.6"/>`};
const temple=(x:number,y:number,w:number,n:number,h:number,c:string)=>{let d='';const s=w/n;for(let i=0;i<n;i++)d+=`M${x+i*s} ${y}l${s/2} ${-h}l${s/2} ${h}z`;return`<path d="${d}" fill="${c}"/>`};
function body(type:string,c:string,z:string,pat:string):string{
 const u='g'+(++uid),D=mix(c,'#1a0620',.32),L=mix(c,'#ffffff',.2),pf=pat==='plain'?'none':`url(#${u}p)`;
 const defs=`<defs><pattern id="${u}p" width="36" height="36" patternUnits="userSpaceOnUse">${PAT[pat](z)}</pattern>`;
 const sh=(d:string,extra='',shade='M168 0H300V380H190Q160 200 168 0Z')=>`${defs}<clipPath id="${u}c"><path d="${d}"/></clipPath></defs><path d="${d}" fill="#1a0620" opacity=".16" transform="translate(9 9)"/><path d="${d}" fill="${c}"/><path d="${d}" fill="${pf}"/><g clip-path="url(#${u}c)"><path d="${shade}" fill="${D}" opacity=".3"/>${extra}</g>`;
 const fold=(p:string,o=.35)=>`<path d="${p}" stroke="${D}" stroke-width="2.5" fill="none" opacity="${o}"/>`,hl=(p:string)=>`<path d="${p}" stroke="#fff" stroke-width="3" fill="none" opacity=".22"/>`;
 switch(type){
 case'saree':return`${defs}</defs><rect x="54" y="52" width="210" height="296" rx="8" fill="#1a0620" opacity=".16"/>
<rect x="44" y="42" width="212" height="296" rx="8" fill="${D}"/><rect x="44" y="42" width="204" height="290" rx="8" fill="${mix(c,'#1a0620',.14)}"/><rect x="44" y="42" width="196" height="284" rx="8" fill="${c}"/><rect x="44" y="42" width="196" height="284" rx="8" fill="${pf}"/>
<path d="M44 50a8 8 0 0 1 8-8H92V326H52a8 8 0 0 1-8-8Z" fill="${z}"/><path d="M52 42V326M60 42V326M84 42V326" stroke="${D}" stroke-width="2" opacity=".5"/><g transform="rotate(90 92 42)">${temple(92,42,284,14,17,z)}</g>
<g fill="${c}">${[70,110,150,190].map(y=>`<circle cx="72" cy="${y}" r="7"/>`).join('')}</g>
<path d="M44 214H240V318a8 8 0 0 1-8 8H52a8 8 0 0 1-8-8Z" fill="${mix(c,'#1a0620',.24)}"/>${temple(44,214,196,10,16,z)}<path d="M44 218H240M44 226H240M44 292H240M44 302H240M44 312H240" stroke="${z}" stroke-width="4"/>
<g fill="${z}">${[74,118,166,210].map(x=>`<path d="M${x} 234q19 22 0 48q-19-26 0-48z"/><circle cx="${x}" cy="262" r="6" fill="${c}"/>`).join('')}</g>
<path d="M100 42V200" stroke="#fff" stroke-width="10" opacity=".12"/><path d="${Array.from({length:17},(_,i)=>`M${50+i*11.6} 326v16`).join('')}" stroke="${z}" stroke-width="3"/>`;
 case'kurti':case'set':{const k=sh('M116 42Q150 80 184 42L216 54L264 188L232 200L207 138Q206 220 222 340H78Q94 220 93 138L68 200L36 188L84 54Z',`<path d="M70 318H230V342H70Z" fill="${z}"/><path d="M70 310H230" stroke="${z}" stroke-width="3"/><path d="M30 172L74 192L66 206L26 190ZM270 172L226 192L234 206L274 190Z" fill="${z}"/>${fold('M120 150Q116 240 106 340M178 150Q186 240 192 340M150 170V340')}${hl('M134 160Q130 240 124 316')}`)+`<path d="M116 42Q150 80 184 42L176 40Q150 64 124 40Z" fill="${z}"/><path d="M150 66V138" stroke="${z}" stroke-width="13"/><g fill="${D}">${[82,100,118].map(y=>`<circle cx="150" cy="${y}" r="3.4"/>`).join('')}</g>`;
 return type==='kurti'?k:`<g transform="translate(-26 0)"><path d="M100 300H200L190 366H158L150 320L142 366H110Z" fill="${z}"/></g><g transform="translate(-14 4) scale(.92)">${k}</g><path d="M226 40Q262 44 262 66L272 350H214Q226 200 210 60Z" fill="${z}"/><path d="M228 60Q236 200 230 350M246 60Q254 200 252 350" stroke="${c}" stroke-width="3" opacity=".6" fill="none"/><path d="M214 326H271M215 338H271" stroke="${c}" stroke-width="5"/>`}
 case'leggings':return sh('M98 40H202L214 130Q208 240 190 346H162Q156 240 150 154Q144 240 138 346H110Q92 240 86 130Z',`<path d="M80 40H220V62H80Z" fill="${D}" opacity=".6"/>${fold('M112 120Q110 220 122 340M188 120Q190 220 178 340M150 62V154M96 100Q120 116 146 112M204 100Q180 116 154 112')}${hl('M104 90Q102 200 118 320')}`);
 case'palazzo':return sh('M104 40H196L252 342H160L150 150L140 342H48Z',`<path d="M90 40H210V64H90Z" fill="${z}"/>${fold('M116 64L82 342M132 64L112 342M168 64L188 342M184 64L220 342M150 64V160')}${hl('M124 70L98 340')}<path d="M40 324H260" stroke="${z}" stroke-width="8"/>`);
 case'nightie':return sh('M116 38Q150 72 184 38L214 50L246 122L212 136L206 116Q214 230 238 350H62Q86 230 94 116L88 136L54 122L86 50Z',`${fold('M118 132Q112 240 92 350M182 132Q188 240 210 350M136 132Q134 240 126 350M164 132Q166 240 176 350')}<path d="M50 330H250" stroke="${z}" stroke-width="9"/>`)+`<path d="M96 122Q150 140 204 122V110Q150 128 96 110Z" fill="${z}"/><path d="M116 38Q150 72 184 38L176 36Q150 58 124 36Z" fill="${z}"/><path d="M150 58V118" stroke="${z}" stroke-width="7"/>`;
 case'blouse':return sh('M106 96Q150 172 194 96L232 110L268 196L226 216L212 184Q204 226 212 262Q150 280 88 262Q96 226 88 184L74 216L32 196L68 110Z',`<path d="M84 250Q150 268 216 250V290H84Z" fill="${z}"/><path d="M26 184L78 204L72 222L22 202ZM274 184L222 204L228 222L278 202Z" fill="${z}"/>${fold('M118 160Q112 210 116 262M182 160Q188 210 184 262M150 150V262')}`)+`<path d="M106 96Q150 172 194 96" stroke="${z}" stroke-width="8" fill="none"/>`;
 case'shirt':return sh('M112 50L150 66L188 50L222 64L256 158L222 172L208 138V334Q150 342 92 334V138L78 172L44 158L78 64Z',`${fold('M116 130Q110 240 114 336M186 130Q192 240 186 336')}`)+`<path d="M150 66V336" stroke="${D}" stroke-width="2"/><path d="M142 66V336" stroke="${D}" stroke-width="1" opacity=".5"/><path d="M112 50L150 72L128 96L104 58ZM188 50L150 72L172 96L196 58Z" fill="${L}" stroke="${D}" stroke-width="1.5"/><rect x="166" y="124" width="34" height="38" rx="3" fill="${L}" stroke="${D}" opacity=".85"/><g fill="#fff" stroke="${D}">${[104,142,180,218,256,294].map(y=>`<circle cx="146" cy="${y}" r="3.6"/>`).join('')}</g>`;
 case'veshti':return`${defs}</defs><rect x="58" y="76" width="196" height="240" rx="6" fill="#1a0620" opacity=".16"/>${[0,1,2].map(i=>`<rect x="${48+i*3}" y="${66-i*7}" width="196" height="240" rx="6" fill="${mix(c,'#6b5a3a',.16-.07*i)}"/>`).join('')}<path d="M54 236H250V292H54Z" fill="${z}"/><path d="M54 246H250M54 282H250" stroke="${mix(z,'#1a0620',.4)}" stroke-width="3"/>${temple(54,236,196,11,13,z)}<path d="M150 52V232" stroke="#6b5a3a" opacity=".22" stroke-width="2"/><rect x="118" y="112" width="64" height="70" rx="4" fill="#4b1d6b"/><path d="M150 124l6 14 15 1-12 10 4 15-13-8-13 8 4-15-12-10 15-1z" fill="#f4b728"/>`;
 case'frock':return sh('M116 72Q150 100 184 72L206 84L226 128L198 138L192 126L188 172Q232 240 256 322Q150 350 44 322Q68 240 112 172L108 126L102 138L74 128L94 84Z',`${fold('M126 182Q106 250 92 336M150 182V342M174 182Q194 250 208 336')}<path d="M40 304Q150 334 260 304V350H40Z" fill="${z}"/>`)+`<path d="M110 160Q150 174 190 160V180Q150 194 110 180Z" fill="${z}"/><path d="M150 172L124 154V194ZM150 172L176 154V194Z" fill="${mix(z,'#1a0620',.15)}"/><circle cx="150" cy="173" r="7" fill="${z}"/>`;
 case'kidset':return sh('M118 48Q150 74 182 48L214 60L240 118L208 130L202 112V212H98V112L92 130L60 118L86 60Z',fold('M120 110V212M182 110V212'))+`<path d="M100 226H200L212 332H160L150 272L140 332H88Z" fill="${z}"/><path d="M100 226H200V242H100Z" fill="${mix(z,'#1a0620',.25)}"/><path d="M150 242V272" stroke="#1a0620" opacity=".3" stroke-width="2"/><circle cx="150" cy="140" r="27" fill="${z}"/><path d="M150 121l6 12 13 1-10 9 3 13-12-7-12 7 3-13-10-9 13-1z" fill="${L}"/>`;
 default:return`${defs}</defs><rect x="50" y="84" width="214" height="238" rx="10" fill="#1a0620" opacity=".14"/>${[c,z,mix(c,z,.5),mix(c,'#ffffff',.45),mix(z,'#1a0620',.3)].map((k,i)=>`<rect x="42" y="${74+i*48}" width="214" height="46" rx="14" fill="${k}"/><path d="M58 ${97+i*48}H250" stroke="#1a0620" opacity=".2" stroke-width="2"/><path d="M56 ${82+i*48}H240" stroke="#fff" opacity=".3" stroke-width="4"/>`).join('')}`}
}
function silkRow():string{ // sarees hanging from a brass rail above a counter of folded silks
 const cs=[['#b3123f','#f4b728'],['#0c6b58','#f7cf5c'],['#e07a12','#8d1238'],['#1d3f94','#f4b728'],['#c2187a','#ffd777'],['#6d9a1e','#a3123a'],['#8d1238','#f7cf5c'],['#11808f','#f4b728']];
 let o='<rect width="900" height="520" fill="#3b1456"/><rect y="418" width="900" height="102" fill="#6e3a1c"/><rect y="418" width="900" height="12" fill="#a4602f"/>';
 cs.forEach(([c,z],i)=>{const x=18+i*110,h=330+((i*37)%50),D=mix(c,'#1a0620',.4),L=mix(c,'#ffffff',.22),e=`${x+104} ${h}q-13 16-26 0t-26 0t-26 0t-26 0`;
 o+=`<path d="M${x} 44H${x+104}V${e}Z" fill="${c}"/>`;
 for(let k=0;k<4;k++)o+=`<path d="M${x+k*26+17} 44h9V${h}h-9z" fill="${D}" opacity=".5"/><path d="M${x+k*26+5} 44h5V${h}h-5z" fill="${L}" opacity=".55"/>`;
 for(let y=80;y<h-100;y+=44)for(let k=0;k<4;k++)o+=`<path d="M${x+13+k*26} ${y+(k%2)*22}q7 7 0 15q-7-8 0-15z" fill="${z}"/>`;
 o+=temple(x,h-66,104,6,20,z)+`<path d="M${x} ${h-66}h104v12h-104zM${x} ${h-22}h104v10h-104z" fill="${z}"/><path d="M${x} ${h-48}h104v20h-104z" fill="${D}"/>`+[13,39,65,91].map(k=>`<circle cx="${x+k}" cy="${h-38}" r="6" fill="${z}"/>`).join('')});
 o+='<rect y="28" width="900" height="18" fill="#d99a1c"/><rect y="31" width="900" height="5" fill="#ffe39a"/>';
 [[60,3],[300,4],[560,3],[760,2]].forEach(([x,n],j)=>{for(let k=0;k<n;k++){const[c,z]=cs[(j*3+k)%8],y=402-k*25;o+=`<rect x="${x+k*4}" y="${y}" width="150" height="24" rx="7" fill="${c}"/><rect x="${x+k*4+18}" y="${y}" width="24" height="24" fill="${z}"/><path d="M${x+k*4+6} ${y+12}h138" stroke="#1a0620" opacity=".3" stroke-width="2"/>`}});
 return`<svg viewBox="0 0 900 520" preserveAspectRatio="xMidYMid slice">${o}</svg>`}
function hangRow(items:string[][],g:string,rail:string):string{let o=`<rect width="900" height="520" fill="${g}"/><path d="M0 400H900V520H0Z" fill="${mix(g,'#1a0620',.12)}"/><rect y="40" width="900" height="12" fill="${rail}"/>`;
 items.forEach(([t,c,z,p],i)=>{const x=20+i*285;o+=`<path d="M${x+150} 84V62q0-14 12-14" stroke="${rail}" stroke-width="6" fill="none"/><path d="M${x+86} 112L${x+150} 82L${x+214} 112" stroke="${rail}" stroke-width="8" fill="none"/><g transform="translate(${x-8} 58) scale(1.06)">${body(t,c,z,p)}</g>`});
 return`<svg viewBox="0 0 900 520" preserveAspectRatio="xMidYMid slice">${o}</svg>`}

/** Which drawing suits this item, from its name, category and group. */
export function garment(text: string): { type: string; pat: string } {
  const t = text.toLowerCase();
  const r = (re: RegExp) => re.test(t);
  const type = r(/lining|bit|cut ?piece|fabric|cloth\b|metre/) ? 'fabric' : r(/palazzo/) ? 'palazzo' : r(/legging|ankle|straight|pant|jean|trouser/) ? 'leggings'
    : r(/veshti|dhoti|lungi|towel/) ? 'veshti' : r(/frock|pavadai|girl|gown/) ? 'frock' : r(/boy|kid|baby|t-?shirt/) ? 'kidset' : r(/nighty|nightie/) ? 'nightie'
    : r(/chudi|churi|salwar|set\b/) ? 'set' : r(/kurti|top\b|tops\b/) ? 'kurti' : r(/blouse/) ? 'blouse' : r(/shirt|\bmen/) ? 'shirt' : r(/saree|sari|silk|pattu/) ? 'saree' : 'fabric';
  const pat = ({ saree: 'butta', set: 'floral', kurti: 'dots', nightie: 'floral', blouse: 'plain', shirt: 'plain', frock: 'dots', kidset: 'stripe' } as Record<string, string>)[type] ?? 'plain';
  return { type, pat };
}
const HEX = /^#[0-9a-f]{6}$/i;
export function Drawn({ text, hex, className }: { text: string; hex?: string | null; className?: string }) {
  const html = useMemo(() => {
    const c = hex && HEX.test(hex) ? hex : '#6a3592', g = garment(text), bright = hx(c).reduce((a, b) => a + b, 0) > 600;
    return `<rect width="300" height="380" fill="${bright ? '#e6dcee' : mix(c, '#ffffff', 0.84)}"/><ellipse cx="150" cy="352" rx="118" ry="9" fill="#1a0620" opacity=".1"/>${body(g.type, c, bright ? '#b8902e' : '#f4b728', g.pat)}`;
  }, [text, hex]);
  return <svg className={className} viewBox="0 0 300 380" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
}
export const cardText = (c: Card) => `${c.product.name} ${c.product.category} ${c.product.group}`;
export function Scene({ kind }: { kind: number }) {
  const html = useMemo(() => (kind % 3 === 0 ? silkRow()
    : kind % 3 === 1 ? hangRow([['kurti', '#c2187a', '#ffd777', 'floral'], ['kurti', '#0c6b68', '#f7cf5c', 'butta'], ['kurti', '#1d3f94', '#f4b728', 'dots']], '#ffdc85', '#7a3f1c')
    : hangRow([['frock', '#4f8f22', '#f4b728', 'butta'], ['shirt', '#6fa9d6', '#ffffff', 'check'], ['frock', '#c2187a', '#ffd777', 'dots']], '#f7a79d', '#6a1628')), [kind]);
  return <div className="m-scene" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
}
