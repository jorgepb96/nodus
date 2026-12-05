// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
// Word building blocks of Notepad's Word export, after the ones of the Nodus academic
// export (shared/academicDocx.ts): KaTeX formulas as native Office math, CSL HTML as
// styled runs, and image sizes read from the PNG/JPEG header. Kept here so the plugin
// changes nothing the desktop app builds.
import { TextRun, ImportedXmlComponent, type ParagraphChild } from 'docx';
import { DOMParser } from '@xmldom/xmldom';
import katex from 'katex';
const htmlEscape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
export function math(formula:string):ParagraphChild {
 const markup=katex.renderToString(formula,{output:'mathml',throwOnError:true});
 const doc=new DOMParser().parseFromString(markup,'text/html');
 const children=(node:any)=>Array.from(node.childNodes??[]).filter((n:any)=>n.nodeType===1).map((n:any)=>convert(n)).join('');
 const convert=(node:any):string=>{
  const name=node.localName;const nodes=Array.from(node.childNodes??[]).filter((n:any)=>n.nodeType===1) as any[];
  if(['mi','mn','mo','mtext','ms'].includes(name))return `<m:r><m:t>${htmlEscape(node.textContent)}</m:t></m:r>`;
  if(name==='annotation'||name==='mspace')return '';
  if(name==='mover'||name==='munder')return `<m:${name==='mover'?'limUpp':'limLow'}><m:e>${convert(nodes[0])}</m:e><m:lim>${convert(nodes[1])}</m:lim></m:${name==='mover'?'limUpp':'limLow'}>`;
  if(name==='mfrac')return `<m:f><m:num>${convert(nodes[0])}</m:num><m:den>${convert(nodes[1])}</m:den></m:f>`;
  if(name==='msup'||name==='msub')return `<m:${name==='msup'?'sSup':'sSub'}><m:e>${convert(nodes[0])}</m:e><m:${name==='msup'?'sup':'sub'}>${convert(nodes[1])}</m:${name==='msup'?'sup':'sub'}></m:${name==='msup'?'sSup':'sSub'}>`;
  if(name==='msubsup')return `<m:sSubSup><m:e>${convert(nodes[0])}</m:e><m:sub>${convert(nodes[1])}</m:sub><m:sup>${convert(nodes[2])}</m:sup></m:sSubSup>`;
  if(name==='msqrt'||name==='mroot')return `<m:rad><m:radPr><m:degHide m:val="${name==='msqrt'?1:0}"/></m:radPr><m:deg>${name==='mroot'?convert(nodes[1]):''}</m:deg><m:e>${name==='msqrt'?children(node):convert(nodes[0])}</m:e></m:rad>`;
  if(name==='mtable')return `<m:m>${nodes.map(row=>`<m:mr>${Array.from(row.childNodes).filter((n:any)=>n.nodeType===1).map((n:any)=>`<m:e>${children(n)}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`;
  if(!['math','semantics','mrow','mstyle','mpadded','mtd','mtr'].includes(name))throw new Error('The formula holds an element Word cannot show: '+name);
  return children(node);
 };
 const root=doc.getElementsByTagName('math')[0];
 return ImportedXmlComponent.fromXmlString(`<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${children(root)}</m:oMath>`) as ParagraphChild;
}

export function styledCsl(html:string):ParagraphChild[] {
 const document=new DOMParser().parseFromString('<div>'+html+'</div>','text/html');
 const runs:ParagraphChild[]=[];
 const visit=(node:any,style:{italics?:boolean;bold?:boolean;superScript?:boolean;subScript?:boolean}={})=>{
   if(node.nodeType===3){runs.push(new TextRun({text:node.textContent,...style}));return;}
   const name=node.localName;
   const next={...style,...(['i','em'].includes(name)?{italics:true}:{}),...(['b','strong'].includes(name)?{bold:true}:{}),...(name==='sup'?{superScript:true}:{}),...(name==='sub'?{subScript:true}:{})};
   for(const child of Array.from(node.childNodes??[]))visit(child,next);
 };visit(document.documentElement);return runs;
}
export function imageFit(bytes:Uint8Array,maxWidth:number,maxHeight:number):{width:number;height:number} {
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let width=0,height=0;
 if(bytes.length>=24&&data.getUint32(0)===0x89504e47){width=data.getUint32(16);height=data.getUint32(20);}
 else if(bytes.length>4&&bytes[0]===255&&bytes[1]===216){let offset=2;while(offset+9<bytes.length){if(bytes[offset]!==255){offset++;continue;}const marker=bytes[offset+1],length=data.getUint16(offset+2);if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){height=data.getUint16(offset+5);width=data.getUint16(offset+7);break;}if(!length)break;offset+=2+length;}}
 if(!width||!height)throw new Error('The image size could not be read.');
 const scale=Math.min(maxWidth/width,maxHeight/height,1);return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
