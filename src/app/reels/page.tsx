import { Metadata } from 'next';
import ExtrasGate from '../components/ExtrasGate';
import Reels from '../community/Reels';

export const metadata: Metadata = {
  title: 'Reels | VelorisCharts',
};

export default function Page() {
  // (premium with the extras: components/ExtrasGate)
  return <ExtrasGate><Reels /></ExtrasGate>;
}
