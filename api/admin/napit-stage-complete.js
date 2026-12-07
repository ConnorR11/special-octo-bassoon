function send(res, status, body) { res.status(status).json(body) }
function getHeader(req, name) { const value=req.headers?.[name.toLowerCase()]; return Array.isArray(value)?value[0]:value }
async function responseJson(response) { return response.json().catch(()=>({})) }
async function isAuthorized(req, config) {
  const auth=String(getHeader(req,"authorization")||"")
  if(!auth.toLowerCase().startsWith("bearer ")) return false
  const token=auth.slice(7).trim()
  const userResponse=await fetch(config.supabaseUrl+"/auth/v1/user",{headers:{apikey:config.serviceKey,Authorization:"Bearer "+token,Accept:"application/json"}})
  const user=await responseJson(userResponse)
  if(!userResponse.ok||!user?.id) return false
  const url=new URL(config.supabaseUrl+"/rest/v1/profiles")
  url.searchParams.set("select","permission_level,active")
  url.searchParams.set("auth_user_id","eq."+user.id)
  url.searchParams.set("limit","1")
  const profileResponse=await fetch(url,{headers:{apikey:config.serviceKey,Authorization:"Bearer "+config.serviceKey,Accept:"application/json"}})
  const profiles=await responseJson(profileResponse)
  return profileResponse.ok&&Array.isArray(profiles)&&profiles.length===1&&Number(profiles[0].permission_level)>=4&&profiles[0].active!==false
}
function getConfig(){return {supabaseUrl:String(process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL||"").trim().replace(/\/$/,""),serviceKey:String(process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim(),pipedriveToken:String(process.env.PIPEDRIVE_API_TOKEN||"").trim()}}
async function fetchAll(url,config){
  const rows=[];let offset=0
  while(true){
    const page=new URL(url);page.searchParams.set("limit","1000");page.searchParams.set("offset",String(offset))
    const response=await fetch(page,{headers:{apikey:config.serviceKey,Authorization:"Bearer "+config.serviceKey,Accept:"application/json"}})
    const data=await responseJson(response)
    if(!response.ok||!Array.isArray(data)) throw new Error("Supabase lookup failed (HTTP "+response.status+")")
    rows.push(...data);if(data.length<1000)break;offset+=data.length
  }
  return rows
}
async function getCandidates(config){
  const dealsUrl=new URL(config.supabaseUrl+"/rest/v1/deals")
  dealsUrl.searchParams.set("select","id,pipedrive_deal_id,pipedrive_stage,contract_number,customer_name,product")
  dealsUrl.searchParams.set("product","ilike.*solar*")
  dealsUrl.searchParams.set("pipedrive_stage","eq.NAPIT Sign Off")
  dealsUrl.searchParams.set("pipedrive_deal_id","not.is.null")
  const deals=await fetchAll(dealsUrl,config)
  if(!deals.length)return []
  const signoffs=[]
  for(let i=0;i<deals.length;i+=400){
    const ids=deals.slice(i,i+400).map(d=>d.id)
    const url=new URL(config.supabaseUrl+"/rest/v1/napit_signoffs")
    url.searchParams.set("select","id,deal_id,traffic_light,sign_off_date,created_at")
    url.searchParams.set("deal_id","in.("+ids.join(",")+")")
    url.searchParams.set("order","sign_off_date.desc.nullslast,created_at.desc")
    const batch=await fetchAll(url,config);signoffs.push(...batch)
  }
  const latest=new Map()
  for(const row of signoffs){if(!latest.has(String(row.deal_id)))latest.set(String(row.deal_id),row)}
  return deals.filter(d=>["green","amber"].includes(String(latest.get(String(d.id))?.traffic_light||"").trim().toLowerCase())).map(d=>({...d,latestSignOff:latest.get(String(d.id))}))
}
async function getStageMap(token){
  const response=await fetch("https://api.pipedrive.com/api/v2/stages?limit=500&api_token="+encodeURIComponent(token),{headers:{Accept:"application/json"}})
  const json=await responseJson(response)
  if(!response.ok||!json?.success||!Array.isArray(json.data))throw new Error("Unable to retrieve Pipedrive stages (HTTP "+response.status+")")
  return json.data
}
async function getPipedriveDeal(token,id,stageMap){
  const response=await fetch("https://api.pipedrive.com/api/v2/deals/"+encodeURIComponent(id)+"?api_token="+encodeURIComponent(token),{headers:{Accept:"application/json"}})
  const json=await responseJson(response)
  if(!response.ok||!json?.success||!json?.data)throw new Error("Pipedrive deal lookup failed (HTTP "+response.status+")")
  const d=json.data;const stageId=d.stage_id?.id??d.stage_id?.value??d.stage_id
  const stageKey=stageId==null?"":String(stageId);return {stageId:stageKey||null,stageName:String(d.stage_name||d.stage?.name||stageMap.get(stageKey)||"").trim()}
}
async function moveDeal(token,id,targetStageId){
  const response=await fetch("https://api.pipedrive.com/api/v2/deals/"+encodeURIComponent(id)+"?api_token="+encodeURIComponent(token),{method:"PATCH",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({stage_id:Number(targetStageId)})})
  const json=await responseJson(response)
  if(!response.ok||!json?.success)throw new Error("Pipedrive update failed (HTTP "+response.status+")")
  return json.data
}
export default async function handler(req,res){
  if(req.method!=="POST")return send(res,405,{success:false,error:"Method not allowed"})
  const config=getConfig()
  if(!config.supabaseUrl||!config.serviceKey||!config.pipedriveToken)return send(res,500,{success:false,error:"Server integration configuration is missing"})
  try{
    if(!await isAuthorized(req,config))return send(res,403,{success:false,error:"You do not have permission to run this bulk update"})
    const body=req.body&&typeof req.body==="object"?req.body:JSON.parse(req.body||"{}")
    const action=String(body.action||"preview")
    if(!["preview","run"].includes(action))return send(res,400,{success:false,error:"Invalid action"})
    const candidates=await getCandidates(config)
    const stages=await getStageMap(config.pipedriveToken)
    const targetMatches=stages.filter(s=>String(s.name||"").trim().toLowerCase()==="napit sign off complete")
    if(targetMatches.length!==1)return send(res,409,{success:false,error:targetMatches.length?"Multiple Pipedrive stages named NAPIT Sign Off Complete were found":"Pipedrive stage NAPIT Sign Off Complete was not found"})
    const targetStage=targetMatches[0]
    const results=[];let cursor=0
    const worker=async()=>{
      while(true){
        const index=cursor++;if(index>=candidates.length)return
        const row=candidates[index];const id=String(row.pipedrive_deal_id)
        try{
          const current=await getPipedriveDeal(config.pipedriveToken,id,new Map(stages.map(s=>[String(s.id),String(s.name||"").trim()])))
          if(current.stageName.toLowerCase()!=="napit sign off"){
            results[index]={dealId:id,contractNumber:row.contract_number,customerName:row.customer_name,status:"skipped",reason:"Pipedrive stage is now "+(current.stageName||"unknown")}
            continue
          }
          if(action==="preview"){
            results[index]={dealId:id,contractNumber:row.contract_number,customerName:row.customer_name,status:"ready"}
            continue
          }
          await moveDeal(config.pipedriveToken,id,targetStage.id)
          results[index]={dealId:id,contractNumber:row.contract_number,customerName:row.customer_name,status:"updated"}
        }catch(e){results[index]={dealId:id,contractNumber:row.contract_number,customerName:row.customer_name,status:"failed",error:e?.message||"Unexpected error"}}
      }
    }
    await Promise.all(Array.from({length:Math.min(4,candidates.length)},()=>worker()))
    const ready=results.filter(r=>r?.status==="ready").length
    const updated=results.filter(r=>r?.status==="updated").length
    const skipped=results.filter(r=>r?.status==="skipped").length
    const failed=results.filter(r=>r?.status==="failed").length
    return send(res,200,{success:true,action,targetStage:targetStage.name,found:candidates.length,ready,updated,skipped,failed,results})
  }catch(e){return send(res,500,{success:false,error:e?.message||"NAPIT stage update failed"})}
}
