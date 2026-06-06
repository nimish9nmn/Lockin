var _=t=>{throw TypeError(t)};var f=(t,a,e)=>a.has(t)||_("Cannot "+e);var p=(t,a,e)=>(f(t,a,"read from private field"),e?e.call(t):a.get(t)),E=(t,a,e)=>a.has(t)?_("Cannot add the same private member more than once"):a instanceof WeakSet?a.add(t):a.set(t,e);import{d as g,o as O,g as w,b as R}from"./iilEJKyR.js";import{invoke as o}from"./DhEqZVGG.js";class l{constructor(a){this.path=a}static async load(a){const e=await o("plugin:sql|load",{db:a});return new l(e)}static get(a){return new l(a)}async execute(a,e){const[s,n]=await o("plugin:sql|execute",{db:this.path,query:a,values:e??[]});return{lastInsertId:n,rowsAffected:s}}async select(a,e){return await o("plugin:sql|select",{db:this.path,query:a,values:e??[]})}async close(a){return await o("plugin:sql|close",{db:a})}}let r=null;async function c(){if(!r)try{console.log("DB: Loading lockin.db..."),r=await l.load("sqlite:lockin.db")}catch(t){console.error("DB: Failed to load lockin.db",t)}return r}function d(t){if(t.match(/^\d{4}-\d{2}-\d{2}$/))return{filter:"a.date_str = ?",params:[t]};switch(t){case"today":return{filter:"a.date_str = date('now', 'localtime')",params:[]};case"yesterday":return{filter:"a.date_str = date('now', 'localtime', '-1 day')",params:[]};case"week":return{filter:"a.date_str >= date('now', 'localtime', '-7 days')",params:[]};case"month":return{filter:"a.date_str >= date('now', 'localtime', '-30 days')",params:[]};case"year":return{filter:"a.date_str >= date('now', 'localtime', '-1 year')",params:[]};case"5y":return{filter:"a.date_str >= date('now', 'localtime', '-5 years')",params:[]};default:return{filter:"a.date_str = date('now', 'localtime')",params:[]}}}async function N(){var t,a,e,s;try{const n=await c(),T=(((t=(await n.select("SELECT COUNT(*) as count FROM app_daily_usage"))[0])==null?void 0:t.count)??0)>0;if((((a=(await n.select(`SELECT COUNT(*) as n
       FROM activity_sessions s
       WHERE s.start_time IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM app_daily_usage d
           WHERE d.app_name = s.app_name
             AND d.date_str = date(s.start_time, 'localtime')
         )`))[0])==null?void 0:a.n)??0)===0)return{rowsAdded:0};const S=((e=(await n.select("SELECT COUNT(*) as count FROM app_daily_usage"))[0])==null?void 0:e.count)??0;return await n.execute(`INSERT OR IGNORE INTO app_daily_usage (app_name, date_str, total_seconds, category)
       SELECT
         s.app_name,
         date(s.start_time, 'localtime') as date_str,
         SUM(
           CAST((strftime('%s', COALESCE(s.end_time, CURRENT_TIMESTAMP)) - strftime('%s', s.start_time)) AS INTEGER)
         ) as total_seconds,
         COALESCE((SELECT category FROM app_categories WHERE app_name = s.app_name), 'neutral') as category
       FROM activity_sessions s
       WHERE s.start_time IS NOT NULL
       GROUP BY s.app_name, date(s.start_time, 'localtime')`),{rowsAdded:(((s=(await n.select("SELECT COUNT(*) as count FROM app_daily_usage"))[0])==null?void 0:s.count)??0)-S}}catch(n){return console.error("DB: backfillDailyUsage failed:",n),{rowsAdded:0}}}async function h(){try{const t=await c(),a=await t.select("SELECT COUNT(*) as count FROM activity_log"),e=await t.select("SELECT COUNT(*) as count FROM activity_sessions");return{logCount:a[0].count,sessionCount:e[0].count}}catch(t){return console.error("DB STATUS CHECK FAILED:",t),null}}async function L(t=50){try{return await(await c()).select(`SELECT
        app_name,
        window_title,
        strftime('%H:%M:%S', datetime(start_time, 'localtime')) as start_time,
        CASE
          WHEN end_time IS NOT NULL THEN (strftime('%s', end_time) - strftime('%s', start_time))
          ELSE (strftime('%s', CURRENT_TIMESTAMP) - strftime('%s', start_time))
        END as duration
       FROM activity_sessions
       ORDER BY id DESC
       LIMIT ?`,[t])}catch(a){return console.error("DB: Failed to fetch history:",a),[]}}async function A(t="today"){const a=await c(),{filter:e,params:s}=d(t);return(await a.select(`SELECT
      COALESCE(SUM(a.total_seconds), 0) as total_seconds,
      COUNT(DISTINCT a.app_name) as app_count,
      COALESCE(SUM(CASE WHEN COALESCE(c.category, 'neutral') = 'productive' THEN a.total_seconds ELSE 0 END), 0) as productive_seconds
     FROM app_daily_usage a
     LEFT JOIN app_categories c ON c.app_name = a.app_name
     WHERE ${e}`,s))[0]||{total_seconds:0,app_count:0,productive_seconds:0}}async function D(t="today"){const a=await c(),{filter:e,params:s}=d(t);return await a.select(`SELECT a.app_name,
            COALESCE(SUM(a.total_seconds), 0) as count,
            COALESCE(c.category, 'neutral') as category
     FROM app_daily_usage a
     LEFT JOIN app_categories c ON c.app_name = a.app_name
     WHERE ${e}
     GROUP BY a.app_name, c.category
     ORDER BY count DESC`,s)}async function M(t,a){await(await c()).execute("INSERT OR REPLACE INTO app_categories (app_name, category) VALUES (?, ?)",[t,a])}async function b(t){var a;try{return((a=(await(await c()).select("SELECT category FROM app_categories WHERE app_name = ?",[t]))[0])==null?void 0:a.category)||"neutral"}catch(e){return console.error("DB: Failed to fetch category:",e),"neutral"}}async function m(){try{return await(await c()).select("SELECT app_name, display_name FROM app_renames")}catch(t){return console.error("DB: Failed to fetch renames:",t),[]}}async function y(t,a){const e=await c(),s=a.trim();s&&await e.execute(`INSERT INTO app_renames (app_name, display_name, created_at, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(app_name) DO UPDATE SET
       display_name = excluded.display_name,
       updated_at = CURRENT_TIMESTAMP`,[t,s])}async function C(t){try{await(await c()).execute("DELETE FROM app_renames WHERE app_name = ?",[t])}catch(a){console.error("DB: Failed to reset app name:",a)}}async function F(t){try{return await o("get_app_total_usage",{appName:t})}catch(a){return console.error("DB: Failed to fetch app total:",a),0}}async function I(){try{return(await o("get_all_app_totals")).map(([a,e,s,n,u])=>({app_name:a,total_seconds:e,category:s,first_seen:n,last_seen:u}))}catch(t){return console.error("DB: Failed to fetch all app totals:",t),[]}}async function U(t,a){try{return(await o("get_app_daily_history",{appName:t,days:a})).map(([s,n])=>({date:s,seconds:n}))}catch(e){return console.error("DB: Failed to fetch app daily history:",e),[]}}async function H(t){if(t.length===0)return[];try{const a=await c(),e=t.map(()=>"?").join(",");return await a.select(`SELECT a.app_name,
              COALESCE(SUM(a.total_seconds), 0) as total_seconds,
              COALESCE(c.category, 'neutral') as category
       FROM app_daily_usage a
       LEFT JOIN app_categories c ON c.app_name = a.app_name
       WHERE a.date_str IN (${e})
       GROUP BY a.app_name, c.category
       ORDER BY total_seconds DESC`,t)}catch(a){return console.error("DB: Failed to fetch date-range summary:",a),[]}}async function B(t){if(t.length===0)return{total_seconds:0,app_count:0,productive_seconds:0};try{const a=await c(),e=t.map(()=>"?").join(",");return(await a.select(`SELECT
         COALESCE(SUM(a.total_seconds), 0) as total_seconds,
         COUNT(DISTINCT a.app_name) as app_count,
         COALESCE(SUM(CASE WHEN COALESCE(c.category, 'neutral') = 'productive' THEN a.total_seconds ELSE 0 END), 0) as productive_seconds
       FROM app_daily_usage a
       LEFT JOIN app_categories c ON c.app_name = a.app_name
       WHERE a.date_str IN (${e})`,t))[0]||{total_seconds:0,app_count:0,productive_seconds:0}}catch(a){return console.error("DB: Failed to fetch date-range stats:",a),{total_seconds:0,app_count:0,productive_seconds:0}}}async function v(){if(r)try{await r.close(),r=null}catch(t){console.error("DB: Failed to close lockin.db",t)}}const G=Object.freeze(Object.defineProperty({__proto__:null,backfillDailyUsage:N,checkDbStatus:h,closeDb:v,getAllAppTotals:I,getAllRenames:m,getAppCategory:b,getAppDailyHistory:U,getAppTotalUsage:F,getDateRangeStats:B,getDateRangeSummary:H,getDb:c,getStats:A,getSummary:D,getTimeFilter:d,getTrackingHistory:L,renameApp:y,resetAppName:C,setCategory:M},Symbol.toStringTag,{value:"Module"}));var i;class W{constructor(){E(this,i,g(O({})))}get map(){return w(p(this,i))}set map(a){R(p(this,i),a,!0)}async load(){try{const a=await m(),e={};for(const s of a)e[s.app_name]=s.display_name;this.map=e}catch(a){console.error("RenamesStore: load failed:",a)}}displayName(a){return this.map[a]||a}isRenamed(a){return!!this.map[a]}async set(a,e){const s=e.trim();if(!s||s===a){await this.reset(a);return}this.map={...this.map,[a]:s},await y(a,s)}async reset(a){if(!this.map[a])return;const e={...this.map};delete e[a],this.map=e,await C(a)}}i=new WeakMap;const j=new W;export{D as a,A as b,L as c,U as d,H as e,B as f,I as g,v as h,G as i,j as r,M as s};
