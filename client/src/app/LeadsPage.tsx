import {useState,useEffect,useMemo} from "react"
import {Link,useSearchParams} from "react-router"
import {Users,Timer,TrendingUp,CalendarClock,Download,Plus,Search,Phone,Mail,MessageCircle,ArrowUpRight} from "lucide-react"
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog"
import {toast} from "sonner"
import {useAuth} from "./auth"
import {LeadConversationDialog} from "./LeadConversationDialog"
import {Campaigns,NewLead,RequirementFields,SocialFields,handles,reqs} from "./Enquiry"
import {useAction,useData,Field,stages,tone,values,stamp,money,score,options,age,missed,contacted,closed} from "./desk"

type Row=Record<string,any>
const status=(l:Row)=>l.leadStatus||"New"
const date=(f:Row)=>Date.parse(f.followUpDate)
const surname=(m:Row)=>[m.user.firstName,m.user.lastName].filter(Boolean).join(" ")||m.user.username
const chip=(name:string)=><span className="tag" style={tone(name)}>{name}</span>
function download(rows:Row[]){
 const header=["Name","Email","Phone","Source","Campaign","Stage","Budget","Created"]
 const lines=[header,...rows.map(l=>[l.leadName,l.leadEmail,l.leadPhoneNumber,l.leadSource,l.requirements?.campaign,status(l),l.requirements?.budget,l.createdDate])]
 const csv=lines.map(r=>r.map(v=>'"'+String(v??"").replace(/^\s*[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"').join(",")).join("\r\n")
 const a=document.createElement("a")
 a.href=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv"}));a.download="leads.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

export function LeadsPage(){
 const {user}=useAuth()
 const [params,setParams]=useSearchParams()
 const [id,pick]=useState(params.get("leadId")||"")
 const [mode,view]=useState("List"),[modal,show]=useState(""),[query,search]=useState(""),[source,filter]=useState(""),[stage,setStage]=useState(""),[queue,setQueue]=useState(""),[day,setDay]=useState(-1)
 const [checked,check]=useState<string[]>([])
 const [limit,more]=useState(50)
 const [tab,setTab]=useState<any>(null)
 const {data,error}=useData("lead-desk")
 const {data:members=[]}=useData("memberships")
 const {data:tasks=[]}=useData("followups")
 const {run,pending}=useAction()
 const leads:Row[]=data?.leads||[]
 const next=useMemo(()=>{const by=new Map<string,Row>();for(const f of tasks)if(["pending","overdue"].includes(f.status)&&!by.has(f.leadId))by.set(f.leadId,f);return by},[tasks])
 const owner=(l:Row)=>{const m=members.find((x:Row)=>x.userId===l.assignedTo);return m?surname(m):"Unassigned"}
 const overdue=(l:Row)=>!closed(l)&&date(next.get(l.id)||{})<Date.now()
 const manager=["organization_admin","organization_owner","platform_owner","sales_manager","marketing_manager"].includes(user?.role||"")
 const days=useMemo(()=>new Map(leads.map(l=>[l.id,age(l,data.timezone)])),[data])
 const dormant=(l:Row)=>!closed(l)&&Date.parse(l.updatedDate)<Date.now()-30*86400000
 const tests:Record<string,(l:Row)=>boolean>={"All queues":()=>true,"My leads":l=>l.assignedTo===user?.id,"Unassigned":l=>!l.assignedTo,"SLA breached":missed,"Overdue":overdue,"Reactivate · 30d":dormant,"Assigned":l=>!!l.assignedTo,"Reached":contacted}
 const base=leads.filter(l=>(!source||source===l.leadSource)&&(!query||[l.leadName,l.leadEmail,l.leadPhoneNumber,l.phoneE164,l.leadSource,l.requirements?.campaign,l.requirements?.project,l.requirements?.location,owner(l)].join(" ").toLowerCase().includes(query.toLowerCase())))
 const range=base.filter(l=>day<0||days.get(l.id)===day)
 const rows=range.filter(l=>(!stage||status(l)===stage)&&(!queue||tests[queue](l)))
 const selected=rows.find(l=>l.id===id)||rows[0]
 const stageList=Array.from(new Set([...stages,...leads.map(status)]))
 const reset=()=>{setDay(-1);setQueue("");setStage("");filter("");search("");more(50)}
 const open=(key:string)=>{reset();pick(key);show("")}
 useEffect(()=>{if(params.get("leadId")&&leads.length){open(params.get("leadId")!);const channel=params.get("channel");if(channel&&["email","calls","whatsapp"].includes(channel))setTab(channel);setParams({},{replace:true})}},[params,data])
 const move=(leadId:string,leadStatus:string)=>run("leads/"+leadId,{leadStatus},"Stage updated","patch")
 const choose=(n:number,t="",q="")=>{setDay(n);setStage(t);setQueue(q)}
 const missedCount=leads.filter(missed).length
 const cards=[
 ["New enquiries",base.filter(l=>days.get(l.id)===0).length,Users,"Contacted",()=>choose(0)],
 ["Response SLA",missedCount,Timer,"Closed Lost",()=>{reset();setQueue("SLA breached")}],
 ["Conversion",Math.round(base.filter(l=>status(l)==="Converted").length*100/(base.length||1))+"%",TrendingUp,"Converted",()=>choose(-1,"Converted")],
 ["Overdue tasks",base.filter(overdue).length,CalendarClock,"Attempting Contact",()=>choose(-1,"","Overdue")]] as const
 if(error)return <p>Could not load the lead desk. Refresh to retry.</p>
 return <div className="estate stack">
 <header className="bar"><div><h2>Leads</h2><small>{data?.timezone} · Refreshes every 30 seconds</small></div>
 <div className="actions">
 <button className="act" onClick={()=>download(rows)}><Download size={14}/>Export CSV</button>
 <Link to="/followups" className="act">Follow-ups</Link>
 {manager&&<button className="act" onClick={()=>show("Capture & routing")}>Capture & routing</button>}
 <button className="primary" onClick={()=>show("New Lead")}><Plus size={15}/>Add Lead</button></div></header>
 <section className="metrics">{cards.map(([name,value,Icon,color,onClick],i)=><button className="panel metric" key={name} style={tone(color)} onClick={onClick}><Icon/><small>{name}</small><strong>{data?value:"…"}</strong><small>{["Today","Awaiting contact","Of filtered leads","Leads to review"][i]}</small></button>)}</section>
 {manager&&missedCount>0&&<button onClick={()=>{reset();setQueue("SLA breached")}} className="act warn">Manager review · {missedCount} leads past the first-response deadline <ArrowUpRight size={15}/></button>}
 {data?.reviews.map((r:Row)=><div key={r.id} className="panel bar">Identity review · {r.payload.leadName} · {r.payload.leadPhoneNumber} · {r.payload.leadEmail}
 <select aria-label="Match enquiry" value="" onChange={e=>{if(confirm("Attach this enquiry to the selected lead?"))run("identity/"+r.id,{leadId:e.target.value})}}><option value="">Attach to existing lead</option>{leads.map(l=><option value={l.id} key={l.id}>{l.leadName} · {l.leadPhoneNumber}</option>)}</select></div>)}
 <section className="panel scroll" style={{padding:0}}><table><thead><tr>{["Enquiry date","Received","Assigned","Contacted","Qualified now","Converted","Lost"].map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{["Today","Yesterday","2 days ago","All dates"].map((d,i)=>{
 const n=i===3?-1:i,cohort=base.filter(l=>n<0||days.get(l.id)===n)
 const counts=[cohort.length,cohort.filter(tests.Assigned).length,cohort.filter(contacted).length,...["Qualified","Converted","Closed Lost"].map(s=>cohort.filter(l=>status(l)===s).length)]
 return <tr key={d} className={day===n?"selected":""}><td><button onClick={()=>choose(n)}><b>{d}</b></button></td>{counts.map((num,j)=><td key={j}><button className="accent" onClick={()=>choose(n,["","","","Qualified","Converted","Closed Lost"][j],["","Assigned","Reached"][j]||"")}><b>{num}</b></button></td>)}</tr>
 })}</tbody></table></section>
 <div className="strip">{["",...stageList].map(t=><button className={"stat "+(stage===t?"active":"")} style={tone(t)} key={t} onClick={()=>choose(day,t)}><span>{t||"All stages"}</span><b>{range.filter(l=>!t||status(l)===t).length}</b></button>)}</div>
 <div className="bar"><div className="actions"><Search size={16}/><input type="search" aria-label="Search leads" placeholder="Name, phone, project, campaign…" style={{width:245}} value={query} onChange={e=>search(e.target.value)}/>
 <select aria-label="Source" value={source} onChange={e=>filter(e.target.value)}><option value="">All sources</option>{options([...new Set(leads.map(l=>l.leadSource).filter(Boolean))])}</select>
 <select aria-label="Queue" value={queue||"All queues"} onChange={e=>setQueue(e.target.value)}>{options(Object.keys(tests))}</select><button onClick={reset}>Reset</button></div>
 <div className="actions">{["List","Board"].map(m=><button key={m} className={m===mode?"primary":"act"} onClick={()=>{view(m);setStage("")}}>{m}</button>)}</div></div>
 {checked.length>0&&<div className="actions"><button className="primary" onClick={()=>show("Schedule check-in")}>Schedule check-in · {checked.length}</button><button onClick={()=>check([])}>Clear selection</button></div>}
 <div className="split"><section className="stack">
 {mode==="List"?<div className="panel scroll" style={{padding:0,maxHeight:"78vh"}}><table><thead><tr><th><input type="checkbox" aria-label="Select visible leads" checked={!!rows.length&&rows.slice(0,limit).every(l=>checked.includes(l.id))} onChange={e=>check(e.target.checked?rows.slice(0,limit).map(l=>l.id):[])}/></th>{["Lead / source","Stage","Owner","Follow-up","Score"].map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{rows.slice(0,limit).map(l=><tr key={l.id} data-click className={selected?.id===l.id?"selected":""} onClick={()=>pick(l.id)}>
 <td><input type="checkbox" aria-label={"Select "+l.leadName} checked={checked.includes(l.id)} onChange={e=>check(e.target.checked?[...checked,l.id]:checked.filter(k=>k!==l.id))}/></td>
 <td><button onClick={()=>pick(l.id)}><b>{l.leadName}</b></button><small>{l.leadPhoneNumber||l.leadEmail}</small><small>{l.leadSource} · {l.requirements?.project||l.priority}</small></td>
 <td>{chip(status(l))}</td><td>{owner(l)}{missed(l)&&<small className="warn">SLA missed</small>}</td>
 <td className={overdue(l)?"warn":""}>{stamp(next.get(l.id)?.followUpDate)}<small>{next.get(l.id)?.followUpType}</small></td><td>{score(l)}</td>
 </tr>)}</tbody></table></div>:<div className="kanban">{stageList.filter(s=>!stage||s===stage).map(s=>{
 const col=rows.filter(l=>status(l)===s)
 return <div key={s} className="lane" style={tone(s)} onDragOver={e=>e.preventDefault()} onDrop={e=>{const k=e.dataTransfer.getData("text/plain");if(rows.some(l=>l.id===k))move(k,s)}}><b>{s} · {col.length}</b>
 {col.slice(0,limit).map(l=><button key={l.id} className="panel" draggable onDragStart={e=>e.dataTransfer.setData("text/plain",l.id)} onClick={()=>pick(l.id)}><b>{l.leadName}</b><small>{l.requirements?.project||l.leadSource}</small><span className="bar">{chip(l.priority)}<b className="accent">{score(l)}/100</b></span>{stamp(next.get(l.id)?.followUpDate)}</button>)}</div>
 })}</div>}
 <div className="bar"><span>{data?rows.length+" leads":"Loading leads…"}</span>{rows.length>limit&&<button className="act" onClick={()=>more(limit+50)}>Show more</button>}</div>
 </section>
 {selected?<Detail key={selected.id} {...{l:selected,members,data,manager,setTab}} tasks={tasks.filter((f:Row)=>f.leadId===selected.id)}/>:<aside className="panel">Select a lead or change the filters.</aside>}
 </div>
 <Dialog open={!!modal} onOpenChange={v=>!v&&show("")}><DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl"><DialogTitle>{modal}</DialogTitle><DialogDescription>Manage enquiries in your current workspace.</DialogDescription>
 {modal==="New Lead"?<NewLead leads={leads} open={open} close={()=>show("")}/>:modal==="Capture & routing"?<Campaigns members={members}/>:<form className="estate stack" onSubmit={async e=>{e.preventDefault();const v=values(e.currentTarget);if(await run("check-ins",{ids:checked,channel:v.channel,when:new Date(v.when).toISOString()},"Scheduled")){show("");check([])}}}>
 <p>Schedule the approved check-in template for {checked.length} selected leads. Only consented contacts are eligible.</p><select name="channel">{options(["whatsapp","sms","email"])}</select><Field name="when" type="datetime-local" label="Send at" required/><button disabled={pending} className="primary">Confirm schedule</button></form>}
 </DialogContent></Dialog>
 <LeadConversationDialog lead={selected||null} open={!!tab} onOpenChange={v=>!v&&setTab(null)} initialTab={tab||"overview"}/>
 </div>
}

function Detail({l,data,members,tasks,manager,setTab}:any){
 const {run,pending}=useAction()
 const [section,show]=useState("Overview")
 const {data:history=[]}=useData("leads/"+l.id+"/activity")
 const projects=useData("projects")
 const q=l.requirements||{}
 const opp=data.opportunities.filter((o:Row)=>o.leadId===l.id)
 const visits=data.visits.filter((o:Row)=>o.leadId===l.id)
 const patch=(body:any)=>run("leads/"+l.id,body,"Lead updated","patch")
 const urls:Row={instagram:"https://ig.me/m/",snapchat:"https://www.snapchat.com/add/",x:"https://x.com/"}
 return <aside className="panel stack rail enter"><div className="bar"><h3>{l.leadName}</h3>{chip(status(l))}</div>
 <div className="bar"><span>{[l.leadPhoneNumber,l.leadEmail].filter(Boolean).join(" · ")}<small>{l.leadSource} / {q.campaign||"Direct"} · {stamp(l.createdDate)}</small></span><b className="accent" title="Interest 40 · budget 25 · timeline 25 · property 10">{score(l)}/100</b></div>
 <div className="actions"><button className="act" onClick={()=>setTab("calls")}><Phone size={14}/>Call</button><button className="act" onClick={()=>setTab("whatsapp")}><MessageCircle size={14}/>WhatsApp</button><button className="act" onClick={()=>setTab("email")}><Mail size={14}/>Email</button><button className="act" onClick={()=>setTab("meta")}>Meta</button>
 {Object.keys(urls).map(k=>q[k]&&<a key={k} target="_blank" rel="noreferrer" className="act" href={urls[k]+encodeURIComponent(q[k])}>{k} ↗</a>)}</div>
 <div className="pair"><label>Stage<select value={status(l)} onChange={e=>patch({leadStatus:e.target.value})}>{options(stages)}</select></label>
 <label>Owner<select disabled={!manager} value={l.assignedTo||""} onChange={e=>patch({assignedTo:e.target.value||null})}><option value="">Unassigned</option>{members.map((m:Row)=><option key={m.id} value={m.userId}>{surname(m)}</option>)}</select></label></div>
 <div className="strip">{["Overview","Follow-up","Sale","History"].map(t=><button key={t} className={section===t?"primary":"act"} onClick={()=>show(t)}>{t}</button>)}</div>
 {section==="Overview"&&<form className="stack enter" onSubmit={e=>{e.preventDefault();const v=values(e.currentTarget);patch({priority:v.priority,notes:v.notes,consentStatus:v.consentStatus,requirements:{...q,...reqs(v),...handles(v)}})}}>
 <div className="pair"><label>Priority<select name="priority" defaultValue={l.priority}>{options(["Urgent","High","Medium","Low"])}</select></label>
 <label>Contact & ad consent<select name="consentStatus" defaultValue={l.consentStatus}>{options(["unknown","granted","revoked"])}</select></label></div>
 <RequirementFields q={q} projects={projects.data}/><SocialFields q={q}/><label>Notes<textarea name="notes" defaultValue={l.notes} rows={3}/></label><button disabled={pending} className="primary">Save changes</button>
 </form>}
 {section==="Follow-up"&&<>
 <form className="stack enter" onSubmit={async e=>{e.preventDefault();const v=values(e.currentTarget);const when=new Date(v.when).toISOString()
 if(v.channel==="site_visit"){if(!v.project)return toast.error("Choose a project");await run("site-visits",{leadId:l.id,scheduledAt:when,propertyId:v.project,notes:v.notes})}
 else await run("followups",{leadId:l.id,followUpDate:when,followUpType:v.channel,notes:v.notes},"Reminder scheduled")
 }}>
 <Field name="when" label="Local date & time" required type="datetime-local"/>
 <label>Reminder channel<select name="channel">{options(["call","whatsapp","instagram","snapchat","x","email","sms","site_visit","meeting","quote"])}</select></label>
 <label>Site visit property<select name="project"><PropertyOptions/></select></label><Field name="notes" label="Next action"/>
 <button className="primary" disabled={pending}>Schedule</button></form>
 {visits.map((v:Row)=><div className="bar line" key={v.id}>Visit · {stamp(v.scheduledAt)} · {v.status}{v.status==="scheduled"&&<button className="act" onClick={()=>{const outcome=prompt("Visit outcome");if(outcome)run("site-visits/"+v.id+"/complete",{outcome})}}>Complete visit</button>}</div>)}</>}
 {section==="Sale"&&<>
 <form className="stack" onSubmit={e=>{e.preventDefault();const v=values(e.currentTarget);run("leads/"+l.id+"/opportunity",{name:v.name,amount:Number(v.amount)})}}><Field label="Opportunity" name="name" value={[l.leadName,q.project].filter(Boolean).join(" · ")} required/><Field name="amount" type="number" min={1} value={q.budget} label="Estimated value" required/><button className="act">Create opportunity</button></form>
 {opp.map((o:Row)=><div className="line" key={o.id}>{o.opportunityName} · {o.stage}<small>{money(Number(o.amount),data.currency)}</small><Link className="accent" to={"/inventory?lead="+l.id+"&opportunity="+o.id}>Match inventory →</Link></div>)}
 <Link className="primary" to={"/inventory?lead="+l.id}>Browse matching units</Link></>}
 {section==="History"&&<><h4>Conversion feedback</h4>{data.events.filter((e:Row)=>e.leadId===l.id).map((e:Row)=><div key={e.id}>{e.provider} · {e.eventName} · {e.status}</div>)}
 <h4>Activity</h4>{history.map((h:Row)=><div className="line" key={h.id}><b>{h.title}</b><small>{stamp(h.occurredAt)} · {h.description||h.metadata?.notes||h.metadata?.campaign}</small></div>)}</>}
 <h4 className="line">Follow-ups</h4>
 {tasks.filter((f:Row)=>["pending","overdue","failed"].includes(f.status)).map((f:Row)=><div className="bar" key={f.id}><div><b className={date(f)<Date.now()?"warn":""}>{f.followUpType} · {stamp(f.followUpDate)}</b><small>{f.failureReason||f.notes}</small></div>
 <button className="act" onClick={()=>run("followups/"+f.id,{status:f.providerJobId?.startsWith("approved:")?"cancelled":"completed"},"Updated","patch")}>{f.providerJobId?.startsWith("approved:")?"Cancel send":"Done"}</button></div>)}
 </aside>
}
function PropertyOptions(){const {data=[]}=useData("site-properties");return <><option value="">Choose for site visit</option>{data.map((p:Row)=><option key={p.id} value={p.id}>{p.title||p.propertyAddress}</option>)}</>}
