export const TOKEN_FIELDS = ['input_tokens','output_tokens','cache_creation_input_tokens','cache_read_input_tokens'] as const;
export type TokenField = typeof TOKEN_FIELDS[number];
export type Tokens = Record<TokenField, number>;
export type EventKind = 'user input'|'assistant output'|'thinking'|'tool call'|'tool result'|'system/meta';
export interface Event { row:number; type?:string; subtype?:string; role?:string; timestamp?:Date; uuid?:string; parentUuid?:string; requestId?:string; model?:string; cwd?:string; gitBranch?:string; usage:Tokens; countedUsage:Tokens; content:{kind:EventKind; label:string; text:string}[]; raw:any; }
export interface Segment { id:string; index:number; reason:string; events:Event[]; start?:Date; end?:Date; tokens:Tokens; cost:number; insights:string[]; }
export interface Session { id:string; file:string; project:string; isSubagent:boolean; parentSessionId?:string; title:string; cwd?:string; gitBranch?:string; start?:Date; end?:Date; rows:number; parseErrors:number; userTurns:number; assistantTurns:number; toolUses:number; toolResults:number; models:Record<string, Tokens>; tokens:Tokens; cost:number; missingPrices:string[]; segments:Segment[]; insights:string[]; }
export interface Report { generatedAt:Date; claudeDir:string; since:string; sessions:Session[]; totals:Tokens; cost:number; missingPrices:string[]; insights:string[]; }
export const zeroTokens = (): Tokens => ({input_tokens:0,output_tokens:0,cache_creation_input_tokens:0,cache_read_input_tokens:0});
export const addTokens = (a:Tokens,b:Partial<Tokens>) => { for (const k of TOKEN_FIELDS) a[k]+=Number(b[k]||0); return a; };
