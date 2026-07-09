import { readFileSync } from 'node:fs';
import { TOKEN_FIELDS, type Tokens } from './types.js';
export interface Price { input:number; output:number; cache_creation:number; cache_read:number; notes?:string }
export interface Pricing { notes?:string; models:Record<string, Price> }
export function loadPricing(path:string):Pricing { return JSON.parse(readFileSync(path,'utf8')); }
export function costFor(model:string|undefined, tokens:Tokens, pricing:Pricing){
  if (!model || !pricing.models[model]) return { cost:0, missing:model||'unknown' };
  const p=pricing.models[model];
  return { cost:(tokens.input_tokens*p.input + tokens.output_tokens*p.output + tokens.cache_creation_input_tokens*p.cache_creation + tokens.cache_read_input_tokens*p.cache_read)/1_000_000 };
}
export function formatTokens(t:Tokens){ return TOKEN_FIELDS.map(k=>`${k.replace('_tokens','')}: ${t[k].toLocaleString()}`).join(' · '); }
