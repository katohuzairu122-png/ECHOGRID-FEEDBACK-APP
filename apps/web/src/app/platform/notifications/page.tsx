import { OperationalInboxPage } from '@/components/workspace/operational-inbox-page';
export default async function Page({searchParams}:{searchParams:Promise<{unread?:string;offset?:string}>}) {
  return <OperationalInboxPage scope="platform" query={await searchParams}/>;
}
