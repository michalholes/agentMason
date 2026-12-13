// Presentation-only dashboard filtering and sorting. Never changes agent state.
const normalized = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const numeric = value => Number.isFinite(Number(value)) ? Number(value) : 0;
export function filterDashboardRows(rows, {query='', project='', status='', sort='activity-desc'}={}, locale='en') {
  const tokens=normalized(query).split(/\s+/).filter(Boolean);
  const collator=new Intl.Collator(locale,{numeric:true,sensitivity:'base'});
  const selected=rows.filter(({agent,display,projectKey,projectName,stateLabel})=>{
    if(project && projectKey!==project) return false;
    if(status && agent.state!==status && agent.githubState?.status!==status) return false;
    const searchable=normalized([display.title,display.details,agent.config?.packageId,agent.config?.name,projectName,agent.state,stateLabel,agent.githubState?.status].join(' '));
    return tokens.every(token=>searchable.includes(token));
  });
  const titleOrder=(a,b)=>collator.compare(a.display.title,b.display.title)||collator.compare(String(a.agent.id),String(b.agent.id));
  const compare=(a,b)=>{
    switch(sort){
      case 'name-asc': return titleOrder(a,b);
      case 'name-desc': return -titleOrder(a,b);
      case 'cycles-asc': return numeric(a.agent.cycles)-numeric(b.agent.cycles)||titleOrder(a,b);
      case 'cycles-desc': return numeric(b.agent.cycles)-numeric(a.agent.cycles)||titleOrder(a,b);
      case 'activity-asc': return numeric(a.agent.lastActivity)-numeric(b.agent.lastActivity)||titleOrder(a,b);
      default: return numeric(b.agent.lastActivity)-numeric(a.agent.lastActivity)||titleOrder(a,b);
    }
  };
  return selected.sort(compare);
}
