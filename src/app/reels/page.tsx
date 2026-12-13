import { redirect } from 'next/navigation';

// VelorisCharts has no reels: the old link goes to the community
export default function Page() {
  redirect('/community');
}
