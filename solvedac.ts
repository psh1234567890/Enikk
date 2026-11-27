import axios from "axios";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";

type Problem = { problemId: number; titleKo: string; level: number; url: string | null };
type SearchResult = { count: number; items: Problem[] };
type Profile = { handle: string; tier: number | null; solvedCount: number; rating: number };

function record(x: unknown): Record<string, unknown> {
    if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("Invalid solved.ac response");
    return x as Record<string, unknown>;
}
function integer(x: unknown, lo: number, hi = Number.MAX_SAFE_INTEGER): x is number {
    return typeof x === "number" && Number.isSafeInteger(x) && x >= lo && x <= hi;
}
export function validateHandle(handle: string): string {
    if (!/^[A-Za-z0-9_]{1,64}$/.test(handle)) throw new Error("Invalid solved.ac handle");
    return handle;
}
export function normalizeProfile(value: unknown, requested: string): Profile {
    const p = record(value);
    if (typeof p.handle !== "string" || p.handle.toLowerCase() !== requested.toLowerCase()
        || !(p.tier === null || integer(p.tier, 0, 31))
        || !integer(p.solvedCount, 0) || !integer(p.rating, 0)) throw new Error("Invalid solved.ac profile");
    return { handle: p.handle, tier: p.tier, solvedCount: p.solvedCount, rating: p.rating };
}
export function normalizeSearch(value: unknown): SearchResult {
    const p = record(value);
    if (!integer(p.total, 0) || !Array.isArray(p.problems)) throw new Error("Invalid solved.ac problem list");
    if (p.diagnostics !== undefined && (!Array.isArray(p.diagnostics) || p.diagnostics.length > 0))
        throw new Error("solved.ac search query not accepted; no recommendation returned");
    const items: Problem[] = [];
    for (const raw of p.problems) {
        const item = record(raw);
        if (!integer(item.problemId, 1) || !integer(item.level, 0, 31) || !Array.isArray(item.titles))
            throw new Error("Invalid solved.ac problem data");
        const titles = item.titles.map(record);
        const title = titles.find(t => t.language === "ko") ?? titles.find(t => t.isOriginal === true) ?? titles[0];
        if (!title || typeof title.title !== "string") throw new Error("Missing problem title");
        let url: string | null = null;
        if (Array.isArray(item.judgeIds)) {
            const boj = item.judgeIds.map(record).find(j => (j.ojId === "boj" || j.ojId === "baekjoon")
                && typeof j.problemId === "string" && /^\d+$/.test(j.problemId) && j.subId === "");
            if (boj) url = "https://www.acmicpc.net/problem/" + String(boj.problemId);
        }
        items.push({problemId:item.problemId, titleKo:title.title, level:item.level, url});
    }
    return {count:p.total, items};
}
export function searchUrl(q: string, page=1, sort?: string): string {
    const params = new URLSearchParams({q, page:String(page)});
    if (sort) { params.set("sort",sort); params.set("direction","desc"); }
    return "https://solved.ac/api/v4/problems?" + params.toString();
}
async function get(url: string): Promise<unknown> {
    const parsed = new URL(url);
    if (parsed.origin !== "https://solved.ac" || !parsed.pathname.startsWith("/api/v4/"))
        throw new Error("Unexpected API destination");
    let id=process.env.SOLVEDAC_CLIENT_ID?.trim();
    let secret=process.env.SOLVEDAC_CLIENT_SECRET?.trim();
    const file=process.env.SOLVEDAC_ENV_FILE?.trim();
    if ((!id || !secret) && file) {
        try {
            const local=parse(readFileSync(file));
            id=id || local.SOLVEDAC_CLIENT_ID?.trim();
            secret=secret || local.SOLVEDAC_CLIENT_SECRET?.trim();
        } catch {
            throw new Error("solved.ac local configuration unavailable");
        }
    }
    if (!id || !secret) throw new Error("solved.ac v4 credentials not configured");
    try {
        const response=await axios.get<unknown>(url,{timeout:8500,maxRedirects:0,headers:{
            "x-client-id":id,"x-client-secret":secret,"Accept":"application/json","User-Agent":"O1-Club-Assistant"
        }});
        return response.data;
    } catch (err) {
        // Never return an Axios config or headers containing the app secret.
        const status=axios.isAxiosError(err)?err.response?.status:undefined;
        throw new Error(status===429?"solved.ac request limit reached":
            status===401||status===403?"solved.ac authentication or permission failed":
            status===404?"solved.ac profile or resource not found":"solved.ac request failed");
    }
}
export async function profile(handle:string): Promise<Profile> {
    validateHandle(handle);
    return normalizeProfile(await get("https://solved.ac/api/v4/users/"+encodeURIComponent(handle)),handle);
}
export async function search(q:string,page=1,sort?:string): Promise<SearchResult> {
    return normalizeSearch(await get(searchUrl(q,page,sort)));
}
export async function recommend(handle:string): Promise<{level:number,items:Problem[]} | null> {
    validateHandle(handle);
    const solved = await search("solved_by:"+handle,1,"level");
    if (solved.count===0) return null;
    const anchor=solved.items[Math.min(solved.count-1,10)];
    if (!anchor) throw new Error("Missing recommendation anchor");
    const levels=[...new Set([anchor.level,Math.min(30,anchor.level+1)])].filter(x=>x>=1&&x<=30);
    for (const level of levels) {
        const result=await search("tier:"+level+" -solved_by:"+handle,1,"solved");
        const solvedIds=new Set(solved.items.map(p=>p.problemId));
        const candidates=result.items.filter(p=>p.level===level&&p.url!==null&&!solvedIds.has(p.problemId));
        if (!candidates.length) continue;
        for (let i=candidates.length-1;i>0;i--) {
            const j=Math.floor(Math.random()*(i+1));
            [candidates[i],candidates[j]]=[candidates[j]!,candidates[i]!];
        }
        return {level,items:candidates.slice(0,5)};
    }
    return null;
}

export async function statistics(handle:string): Promise<{total:number,rating:number,buckets:number[]}> {
    validateHandle(handle);
    const p=await profile(handle);
    const buckets:number[]=[];
    // Each count is independently queried; never infer a missing count as zero.
    for (let lo=1;lo<=26;lo+=5) {
        const r=await search("tier:"+lo+".."+(lo+4)+" solved_by:"+handle);
        if (r.items.some(x=>x.level<lo||x.level>lo+4))
            throw new Error("solved.ac difficulty search mismatch");
        buckets.push(r.count);
    }
    return {total:p.solvedCount,rating:p.rating,buckets};
}
