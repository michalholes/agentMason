function identifier(value, pattern) {
  return typeof value === "string" && pattern.test(value);
}

function parseReport(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid report");
  const {eventId,project,packageId,role,status,summary,nextStep}=raw;
  if (!identifier(eventId,/^[A-Za-z0-9._:-]{1,128}$/) ||
      !identifier(project,/^[A-Za-z][A-Za-z0-9_-]{0,63}$/) ||
      !identifier(packageId,/^[A-Z]+-[0-9]+$/) ||
      !identifier(role,/^A[0-9]+$/) ||
      !["Waiting for Continue","Working","Decision required","Blocked","Completed"].includes(status) ||
      typeof summary !== "string" || summary.length > 2000 ||
      typeof nextStep !== "string" || nextStep.length > 2000) throw new Error("Invalid report fields");
  return {eventId,project,packageId,role,status,summary,nextStep};
}

function initialState() {
  return {schema:1,events:{},agents:{},decisions:{},commands:{}};
}

function applyReport(state, raw, receivedAt) {
  const report=parseReport(raw);
  if (!Number.isFinite(Date.parse(receivedAt))) throw new Error("Invalid receipt time");
  const id="event:"+report.eventId;
  const previous=state.events[id];
  if (previous) {
    if (JSON.stringify(previous.report)!==JSON.stringify(report)) throw new Error("Conflicting event ID");
    return {state,duplicate:true};
  }
  const key=[report.project,report.packageId,report.role].join("/");
  const record={report,receivedAt};
  return {duplicate:false,state:{...state,events:{...state.events,[id]:record},
    agents:{...state.agents,[key]:record},
    decisions:report.status==="Decision required"?{...state.decisions,[id]:record}:state.decisions}};
}

function parseOwnerCommand(update, owner) {
  const message=update?.message;
  if (!message || message.chat?.type!=="private" || !owner ||
      String(message.from?.id)!==String(owner.userId) ||
      String(message.chat?.id)!==String(owner.chatId) ||
      message.from?.is_bot!==false || message.forward_origin ||
      message.forward_date || message.via_bot) return null;
  if (!Number.isSafeInteger(update.update_id) || update.update_id<0 ||
      typeof message.text!=="string") return null;
  const match=/^\/(status|decisions|open|check|continue)(?: ([A-Za-z][A-Za-z0-9_-]{0,63}\/[A-Z]+-[0-9]+\/A[0-9]+))?$/.exec(message.text);
  if (!match || (["open","continue"].includes(match[1]) && !match[2]) ||
      (["status","decisions","check"].includes(match[1]) && match[2])) return null;
  return {id:"telegram:"+update.update_id,action:match[1],target:match[2]||null};
}

function reconcileAgent(record, queue) {
  const packages=queue?.packages;
  if (!Array.isArray(packages)) return {...record,githubStatus:null,githubAvailability:"unavailable"};
  const matches=packages.filter(p=>p?.id===record.report.packageId);
  if(matches.length!==1 || matches[0].role!==record.report.role) return {...record,githubStatus:null,githubAvailability:"unmatched"};
  const valid=["WAITING","READY","ACTIVE","PARTIAL","BLOCKED","REVIEW","VERIFIED","INTEGRATED","DONE","CANCELLED"];
  return {...record,githubStatus:valid.includes(matches[0].status)?matches[0].status:null,githubAvailability:valid.includes(matches[0].status)?"matched":"invalid"};
}

export {parseReport,initialState,applyReport,parseOwnerCommand,reconcileAgent};
