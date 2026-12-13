import { Metadata } from 'next';
import ExtrasGate from '../../components/ExtrasGate';
import ProfileView from '../../community/ProfileView';

export const metadata: Metadata = {
  title: 'Profile | VelorisCharts',
};

export default function Page() {
  // (premium with the extras: components/ExtrasGate)
  return <ExtrasGate><ProfileView /></ExtrasGate>;
}
