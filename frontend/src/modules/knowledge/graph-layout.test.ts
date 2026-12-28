import { describe, expect, it } from 'vitest';
import { graphLayout, type GraphNode, type GraphEdge } from './graph-layout';
const nodes=(count:number):GraphNode[]=>Array.from({length:count},(_,i)=>({id:'n'+i,title:'Note '+i,category:'cat',draft:false}));
describe('knowledge graph layout',()=>{
  it('overview positions all nodes and omits impossible edges',()=>{
    const list=nodes(500),edges=[{source:'n0',target:'n499',count:1},{source:'missing',target:'n1',count:1}];
    const layout=graphLayout(list,edges,'n0','all');
    expect(layout.positions.size).toBe(500);expect(layout.edges).toHaveLength(1);
    expect(new Set([...layout.positions.values()].map(p=>p.x+':'+p.y)).size).toBe(500);
    for(const p of layout.positions.values()){expect(p.x).toBeGreaterThan(0);expect(p.x).toBeLessThan(layout.width);expect(p.y).toBeGreaterThan(0);expect(p.y).toBeLessThan(layout.height);}
  });
  it('focus includes selected and linked neighbors from both directions without unrelated notes',()=>{
    const list=nodes(60),edges:GraphEdge[]=Array.from({length:55},(_,i)=>({source:i%2?'n0':'n'+(i+1),target:i%2?'n'+(i+1):'n0',count:i+1}));
    edges.push({source:'n0',target:'n0',count:1},{source:'n58',target:'n59',count:1});
    const layout=graphLayout(list,edges,'n0','nearby');
    expect(layout.positions.get('n0')).toEqual({x:480,y:280});expect(layout.nodes).toHaveLength(49);expect(layout.hiddenNeighbors).toBe(7);
    expect(layout.nodes.some(n=>n.id==='n55')).toBe(true);expect(layout.nodes.some(n=>n.id==='n59')).toBe(false);
    expect(layout.edges.some(e=>e.source==='n0'&&e.target==='n0')).toBe(true);
  });
});
