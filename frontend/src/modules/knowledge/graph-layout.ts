export type GraphNode = { id: string; title: string; category: string; draft: boolean };
export type GraphEdge = { source: string; target: string; count: number };
export type GraphIssue = { source:string; label:string; kind:'missing'|'ambiguous'|'partial'|'invalid'; count:number; candidates?:string[] };
export type GraphResponse = {
  nodes:GraphNode[]; edges:GraphEdge[]; issues:GraphIssue[]; totalNotes:number;
  truncated:boolean; truncation:string[]; limits:{nodes:number;contentPerNote:number;contentTotal:number;referencesPerNote:number;edges:number;issues:number};
  stats:{scannedNotes:number;resolvedReferences:number;issueReferences:number};
};
export type Position = { x:number; y:number };

export function graphLayout(nodes: GraphNode[], edges: GraphEdge[], selected: string, scope: 'all'|'nearby') {
  const width=960,height=560;
  const byId=new Map(nodes.map(node=>[node.id,node]));
  const validEdges=edges.filter(edge=>byId.has(edge.source)&&byId.has(edge.target));
  const neighbors=new Map<string,number>();
  for(const edge of validEdges) {
    if(edge.source===selected&&edge.target!==selected)neighbors.set(edge.target,(neighbors.get(edge.target)||0)+edge.count);
    if(edge.target===selected&&edge.source!==selected)neighbors.set(edge.source,(neighbors.get(edge.source)||0)+edge.count);
  }
  const sorted=[...nodes].sort((a,b)=>a.category.localeCompare(b.category)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
  const focus=scope==='nearby'&&byId.has(selected);
  const visible=focus ? [byId.get(selected)!, ...[...neighbors].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,48).map(([id])=>byId.get(id)!)]:sorted;
  const ids=new Set(visible.map(node=>node.id));
  const positions=new Map<string,Position>();
  if(focus){
    positions.set(selected,{x:width/2,y:height/2});
    const near=visible.slice(1);
    let at=0;
    for(const [capacity,radius] of [[16,130],[32,232]]) {
      const row=near.slice(at,at+capacity);at+=row.length;
      row.forEach((node,i)=>{
        const angle=i/row.length*Math.PI*2-Math.PI/2;
        positions.set(node.id,{x:width/2+Math.cos(angle)*radius*1.55,y:height/2+Math.sin(angle)*radius});
      });
    }
  } else {
    const cols=Math.max(1,Math.ceil(Math.sqrt(visible.length*width/height)));
    const rows=Math.max(1,Math.ceil(visible.length/cols));
    visible.forEach((node,i)=>{
      const x=cols===1?width/2:42+i%cols*(width-84)/(cols-1);
      const y=rows===1?height/2:42+Math.floor(i/cols)*(height-84)/(rows-1);
      positions.set(node.id,{x,y});
    });
  }
  return { width,height,nodes:visible,edges:validEdges.filter(edge=>ids.has(edge.source)&&ids.has(edge.target)),positions,
    hiddenNeighbors:focus?Math.max(0,neighbors.size-48):0,neighborCount:neighbors.size };
}
