import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(()=>({
  findMany:vi.fn(),findFirst:vi.fn(),create:vi.fn(),update:vi.fn(),deleteMany:vi.fn(),
  transaction:vi.fn(),
}));
vi.mock('../../db.js',()=>({
  prisma:{
    folder:{findMany:mocks.findMany},
    $transaction:mocks.transaction
  }
}));
import { createFolder, updateFolder, deleteFolder, listFolders, validatePlacement } from './service.js';
import { folderSchema, folderPatchSchema, MAX_FOLDER_COUNT, MAX_FOLDER_DEPTH } from './schema.js';
const node=(id:string,parentId:string|null,name=id)=>({id,parentId,name});
const tree=[node('root',null),node('child','root'),node('leaf','child'),node('other',null)];

beforeEach(()=>{
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (run)=>
    run({folder:{findMany:mocks.findMany,findFirst:mocks.findFirst,create:mocks.create,update:mocks.update,deleteMany:mocks.deleteMany}}));
  mocks.findMany.mockResolvedValue(tree);
});

describe('Folder structure',()=>{
  it('accepts a root or a nested folder; rejects a foreign/missing parent',()=>{
    expect(()=>validatePlacement(tree,null,'New',null)).not.toThrow();
    expect(()=>validatePlacement(tree,null,'New','child')).not.toThrow();
    expect(()=>validatePlacement(tree,null,'New','unknown')).toThrow('Папка не найдена.');
  });
  it('rejects self move and descendant cycle, case-normalized sibling duplicate',()=>{
    expect(()=>validatePlacement(tree,'root','root','root')).toThrow();
    expect(()=>validatePlacement(tree,'root','root','leaf')).toThrow();
    expect(()=>validatePlacement(tree,'other','ROOT',null)).toThrow('В этом разделе уже есть папка');
    expect(()=>validatePlacement(tree,'other','root','child')).not.toThrow();
  });
  it('checks subtree height rather than merely the destination depth',()=>{
    const deep=Array.from({length:MAX_FOLDER_DEPTH-2},(_,i)=>node('d'+i,i===0?null:'d'+(i-1)));
    expect(()=>validatePlacement([...tree,...deep],'root','root',deep.at(-1)!.id)).toThrow('восьми');
    expect(()=>validatePlacement([...tree,...deep],'child','child',deep.at(-1)!.id)).not.toThrow();
  });
  it('strict schemas reject untrusted fields, control names, empty updates and malformed IDs',()=>{
    expect(folderSchema.parse({name:'  Folder ',parentId:null})).toEqual({name:'Folder',parentId:null});
    expect(()=>folderSchema.parse({name:'x',authorId:'other'})).toThrow();
    expect(()=>folderSchema.parse({name:'bad\nname'})).toThrow();
    expect(()=>folderSchema.parse({name:'x',parentId:'../bad'})).toThrow();
    expect(()=>folderPatchSchema.parse({})).toThrow();
    expect(folderPatchSchema.parse({parentId:null})).toEqual({parentId:null});
  });
});
describe('Author-scoped folder operations',()=>{
  it('list and create always use the authenticated owner; unavailable parent never writes',async()=>{
    await listFolders('alice');
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{authorId:'alice'},take:MAX_FOLDER_COUNT+1}));
    const created=node('new','root','Study');mocks.create.mockResolvedValue(created);
    await expect(createFolder('alice',{name:'Study',parentId:'root'})).resolves.toEqual(created);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({data:{authorId:'alice',name:'Study',parentId:'root'}}));
    mocks.create.mockClear();
    await expect(createFolder('alice',{name:'Foreign',parentId:'bob-folder'})).rejects.toMatchObject({status:404});
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('patch searches only owned tree and uses owner in mutation',async()=>{
    mocks.update.mockResolvedValue(node('other','child','Renamed'));
    await expect(updateFolder('alice','other',{name:'Renamed',parentId:'child'})).resolves.toMatchObject({name:'Renamed'});
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'other',authorId:'alice'},data:{name:'Renamed',parentId:'child'}}));
    mocks.update.mockClear();
    await expect(updateFolder('alice','bob-folder',{name:'Other'})).rejects.toMatchObject({status:404});
    await expect(updateFolder('alice','root',{parentId:'leaf'})).rejects.toMatchObject({status:409});
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('delete atomically requires no child or note (including trash) and returns 404 for foreign folder',async()=>{
    mocks.findFirst.mockResolvedValue({id:'root'});
    mocks.deleteMany.mockResolvedValue({count:0});
    await expect(deleteFolder('alice','root')).rejects.toMatchObject({status:409,code:'folder_not_empty'});
    expect(mocks.deleteMany).toHaveBeenCalledWith({where:{id:'root',authorId:'alice',children:{none:{}},notes:{none:{}}}});
    mocks.deleteMany.mockResolvedValue({count:1});
    await expect(deleteFolder('alice','root')).resolves.toBeUndefined();
    mocks.findFirst.mockResolvedValue(null);mocks.deleteMany.mockClear();
    await expect(deleteFolder('alice','bob-folder')).rejects.toMatchObject({status:404});
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });
  it('caps owner folders before attempting creation',async()=>{
    mocks.findMany.mockResolvedValue(Array.from({length:MAX_FOLDER_COUNT},(_,i)=>node('x'+i,null)));
    await expect(createFolder('alice',{name:'Overflow'})).rejects.toMatchObject({status:409,code:'folder_limit'});
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
