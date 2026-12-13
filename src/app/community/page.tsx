import { Metadata } from 'next';
import ExtrasGate from '../components/ExtrasGate';
import CommunityApp from './CommunityApp';

export const metadata: Metadata = {
  title: 'Community | VelorisCharts',
};

export default function Page() {
  // (premium with the extras: components/ExtrasGate)
  return <ExtrasGate><CommunityApp /></ExtrasGate>;
}
