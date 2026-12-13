// Local archive keeps the original agent, identity, counters and history.
export const isArchived=a=>a?.archivedAt!=null;
export const canArchive=a=>!!a&&!isArchived(a)&&a.mode==='stopped'&&!a.pending&&!a.dispatch;
export function archiveAgent(a,now=Date.now()){
  if(!canArchive(a))throw Error('Only stopped conversations can be archived');
  return {...a,archivedAt:now,mode:'stopped',state:'STOPPED',reason:'ARCHIVED'};
}
export function restoreAgent(a){
  if(!isArchived(a))throw Error('Conversation is not archived');
  const {archivedAt,...rest}=a;
  return {...rest,mode:'stopped',state:'STOPPED',reason:'USER'};
}
