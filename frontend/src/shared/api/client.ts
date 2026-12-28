import { useAuthStore } from '../../app/store/authStore';
import type { Note } from '../../app/store/notesStore';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
const TOKEN_KEY = 'mini-blog-token';
export type AuthUser = { id: string; email: string; username: string; createdAt: string };
export type AuthResponse = { token: string; user: AuthUser };
export type NotesResponse = { items: Note[]; nextCursor: string | null };
export type NoteInput = Omit<Note, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>;
export type NotesQuery={cursor?:string; q?:string; folderId?:string; pinned?:boolean; favorite?:boolean; draft?:boolean; limit?:number};

const clearSession = () => {
  localStorage.removeItem(TOKEN_KEY);
  useAuthStore.getState().setUser(null);
};
export const request = async <T>(path: string, options: RequestInit = {}) => {
  const token = localStorage.getItem(TOKEN_KEY);
  const credentialsRequest=path==='/auth/login'||path==='/auth/register';
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    cache:'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(token && !credentialsRequest ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  // A response from a previous account must never populate the current UI.
  if (!credentialsRequest && token !== localStorage.getItem(TOKEN_KEY)) throw new Error('Session changed');
  if (response.status === 401 && !credentialsRequest) clearSession();
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Request failed' }));
    throw new Error(error.message || 'Request failed');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json() as T;
  if (!credentialsRequest && token !== localStorage.getItem(TOKEN_KEY)) throw new Error('Session changed');
  return data;
};
export const authToken = { get:()=>localStorage.getItem(TOKEN_KEY),set:(token:string)=>localStorage.setItem(TOKEN_KEY,token),clear:clearSession };
export const api = {
  register: (payload:{email:string;username:string;password:string})=>request<AuthResponse>('/auth/register',{method:'POST',body:JSON.stringify(payload)}),
  login: (payload:{email:string;password:string})=>request<AuthResponse>('/auth/login',{method:'POST',body:JSON.stringify(payload)}),
  me:()=>request<{user:AuthUser}>('/auth/me'),
  logout:()=>request<void>('/auth/logout',{method:'POST'}),
  listNotes: (options:NotesQuery|string={})=>{
    const params=new URLSearchParams();
    const obj=typeof options==='string'?{cursor:options}:options;
    for(const [key,value] of Object.entries(obj)) if(value!==undefined&&value!==''&&value!==false)params.set(key,String(value));
    return request<NotesResponse>('/notes'+(params.size?'?'+params:''));
  },
  getNote:(id:string)=>request<Note>('/notes/'+encodeURIComponent(id)),
  createNote:(payload:NoteInput)=>request<Note>('/notes',{method:'POST',body:JSON.stringify(payload)}),
  updateNote:(id:string,payload:Partial<NoteInput>&{expectedUpdatedAt?:string})=>request<Note>('/notes/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(payload)}),
  deleteNote:(id:string)=>request<void>('/notes/'+encodeURIComponent(id),{method:'DELETE'}),
};
