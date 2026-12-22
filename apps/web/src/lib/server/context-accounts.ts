import "server-only";

export interface ContextAccount { id: 1 | 2; provider: "context" | "context_2"; apiKey: string }

export function contextCreditLimit(id: 1 | 2, env: Record<string, string | undefined> = process.env): number {
  const value = Number(env[id === 1 ? "CONTEXT_DEV_CREDIT_LIMIT" : "CONTEXT_DEV_CREDIT_LIMIT_2"] ?? 11000);
  return Number.isSafeInteger(value) && value > 0 ? value : 11000;
}

export function contextDailyLimit(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.CONTEXT_DEV_DAILY_REQUEST_LIMIT ?? 1000);
  return Number.isSafeInteger(value) && value > 0 ? value : 1000;
}

const globalRequests=globalThis as unknown as { __contextStarts?: Map<string,number> };
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,Math.max(0,ms)));

export function contextAccounts(env: Record<string, string | undefined> = process.env, requested?: 1 | 2): ContextAccount[] {
  const accounts: ContextAccount[] = [];
  if (env.CONTEXT_DEV_API_KEY?.trim()) accounts.push({ id: 1, provider: "context", apiKey: env.CONTEXT_DEV_API_KEY.trim() });
  if (env.CONTEXT_DEV_API_KEY_2?.trim()) accounts.push({ id: 2, provider: "context_2", apiKey: env.CONTEXT_DEV_API_KEY_2.trim() });
  return requested ? accounts.filter(account => account.id === requested) : accounts;
}

/** Every request uses one account. Only account quota errors trigger the other account. */
export async function scrapeContextAccounts(accounts: ContextAccount[], body: object, callbacks: {
  reserve: (account: ContextAccount) => Promise<boolean>;
  billed: (account: ContextAccount, units: number) => Promise<void>;
  exhausted: (account: ContextAccount) => Promise<void>;
  deadline?: number;
}): Promise<{ payload: unknown; account: ContextAccount }> {
  const deadline = Math.min(Date.now() + 50_000, callbacks.deadline ?? Infinity);
  for (const account of accounts) {
    if (Date.now() >= deadline || !await callbacks.reserve(account)) continue;
    let response:Response;
    let payload:{key_metadata?:{credits_consumed?:unknown};[key:string]:unknown}|null=null;
    for(let attempt=0;;attempt++) {
      const starts=globalRequests.__contextStarts??=new Map<string,number>();
      const start=Math.max(Date.now(),starts.get(account.provider)??0);
      starts.set(account.provider,start+1250);
      if(start>Date.now())await pause(start-Date.now());
      response = await fetch("https://api.context.dev/v1/web/scrape", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(Math.max(1, Math.min(45_000, deadline - Date.now()))),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${account.apiKey}` }, body: JSON.stringify(body),
    });
      payload = await response.json().catch(() => null);
      const retrySeconds=Number(response.headers.get('retry-after')??1);
      const delay=Number.isFinite(retrySeconds)?Math.max(0,retrySeconds*1000):1000;
      if(response.status===429&&attempt<2&&Date.now()+delay+1500<deadline){await pause(delay);continue;}
      break;
    }
    const billed = payload?.key_metadata?.credits_consumed;
    const units = typeof billed === "number" && Number.isSafeInteger(billed) && billed >= 0 ? billed : response.ok ? 1 : 0;
    if (units) await callbacks.billed(account, units);
    if (response.status === 402 || response.status === 401 && /USAGE_EXCEEDED|INSUFFICIENT_CREDITS/i.test(JSON.stringify(payload))) {
      await callbacks.exhausted(account);
      continue;
    }
    if (!response.ok) throw new Error(`Context.dev account ${account.id} could not read this website (HTTP ${response.status}).`);
    return { payload, account };
  }
  throw new Error("The configured Context.dev accounts have no website allowance available. Try again after the allowance resets.");
}
