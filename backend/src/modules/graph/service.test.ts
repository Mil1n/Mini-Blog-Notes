import { describe, expect, it, vi } from 'vitest';
const mock=vi.hoisted(()=>({count:vi.fn(),findMany:vi.fn()}));
vi.mock('../../db.js',()=>({prisma:{note:mock}}));
import { buildGraph, getGraph, GRAPH_LIMITS, parseWikiLinks } from './service.js';

const note=(id:string,title:string,content='',category='general')=>({id,title,content,category,draft:false});
describe('knowledge graph wiki links',()=>{
  it('resolves case-insensitive Unicode titles and stable IDs, including self links and renamed labels',()=>{
    const graph=buildGraph([note('a','Ａlpha','[[beta]] [[BETA]] [[b|Previous name]] [[a|Alpha]]'),note('b','Beta','[[Alpha]]')]);
    expect(graph.edges).toEqual([{source:'a',target:'b',count:3},{source:'a',target:'a',count:1},{source:'b',target:'a',count:1}]);
    expect(graph.issues).toEqual([]);
    expect(graph.stats.resolvedReferences).toBe(5);
    expect(JSON.stringify(graph)).not.toContain('Previous name');
    expect(graph.nodes.every(n=>!('content' in n))).toBe(true);
  });
  it('does not guess duplicate titles, accepts a stable ID despite duplicate title, omits nonexistent target ID from output',()=>{
    const graph=buildGraph([note('a','Source','[[same]] [[missing-id|Private label]] [[c|Same]]'),note('b','Same'),note('c','SAME')]);
    expect(graph.edges).toEqual([{source:'a',target:'c',count:1}]);
    expect(graph.issues).toEqual([
      {source:'a',label:'same',kind:'ambiguous',count:1,candidates:['b','c']},
      {source:'a',label:'Private label',kind:'missing',count:1},
    ]);
    expect(JSON.stringify(graph)).not.toContain('missing-id');
  });
  it('marks titles in a partial library as unconfirmed, but stable visible IDs still work',()=>{
    const graph=buildGraph([note('a','A','[[B]] [[b|B]] [[outside|Unknown]]'),note('b','B')],501);
    expect(graph.truncated).toBe(true);expect(graph.truncation).toContain('notes');
    expect(graph.edges).toEqual([{source:'a',target:'b',count:1}]);
    expect(graph.issues).toEqual([
      {source:'a',label:'B',kind:'partial',count:1,candidates:['b']},
      {source:'a',label:'Unknown',kind:'partial',count:1},
    ]);
  });
  it('validates malformed stable refs and bounds references, content, and nodes',()=>{
    expect(parseWikiLinks('[[id|Title|with pipe]] [[bad id|title]] [[ ]] [[C]]',2)).toEqual({
      references:[{targetId:'id',label:'Title|with pipe'},{label:'bad id|title',malformed:true}],truncated:true,
    });
    const data=Array.from({length:GRAPH_LIMITS.nodes+3},(_,i)=>note('note'+i,'Title '+i,''));
    data[0].content='[[not-found]]'.repeat(GRAPH_LIMITS.referencesPerNote+1)+'x'.repeat(GRAPH_LIMITS.contentPerNote);
    const graph=buildGraph(data);
    expect(graph.nodes).toHaveLength(GRAPH_LIMITS.nodes);expect(graph.truncation).toEqual(expect.arrayContaining(['notes','content','references']));
    expect(graph.stats.issueReferences).toBe(GRAPH_LIMITS.referencesPerNote);
    expect(graph.issues[0].count).toBe(GRAPH_LIMITS.referencesPerNote);
  });
  it('reads author-scoped active metadata, then only content batches for the same author; invalid author rejected',async()=>{
    mock.count.mockReset();mock.findMany.mockReset();
    mock.count.mockResolvedValue(2);
    mock.findMany.mockResolvedValueOnce([{id:'a',title:'A',category:'x',draft:false},{id:'b',title:'B',category:'x',draft:true}])
      .mockResolvedValueOnce([{id:'a',content:'[[B]] [[foreign|Other]]'},{id:'b',content:'ok'}]);
    const graph=await getGraph('owner');
    expect(mock.count).toHaveBeenCalledWith({where:{authorId:'owner',deletedAt:null}});
    expect(mock.findMany).toHaveBeenNthCalledWith(1,expect.objectContaining({where:{authorId:'owner',deletedAt:null},take:501,select:{id:true,title:true,category:true,draft:true}}));
    expect(mock.findMany).toHaveBeenNthCalledWith(2,{where:{authorId:'owner',deletedAt:null,id:{in:['a','b']}},select:{id:true,content:true}});
    expect(graph.edges).toEqual([{source:'a',target:'b',count:1}]);
    expect(graph.issues).toEqual([{source:'a',label:'Other',kind:'missing',count:1}]);
    expect(graph.nodes[1].draft).toBe(true);
    await expect(getGraph('')).rejects.toThrow('Author required');
    expect(mock.findMany).toHaveBeenCalledTimes(2);
  });
});
