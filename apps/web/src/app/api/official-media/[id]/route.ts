import { API_BASE_URL } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-session';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox" };
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const {id}=await params;
  const token=await getCustomerToken();
  const missing=()=>new Response(null,{status:404,headers});
  if (!UUID.test(id)||!token) return missing();
  const r=await fetch(`${API_BASE_URL}/api/v1/network/official-media/${id}/content`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store'}).catch(()=>null);
  const type=r?.headers.get('content-type')??'';
  if (!r?.ok||!['image/png','image/jpeg','image/webp','video/mp4'].includes(type)) return missing();
  return new Response(r.body,{status:200,headers:{...headers,'Content-Type':type}});
}
