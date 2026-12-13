import { Metadata } from 'next';
import ExtrasGate from '../../components/ExtrasGate';
import PostPage from '../../community/PostPage';

export const metadata: Metadata = {
  title: 'Post | VelorisCharts',
};

export default function Page() {
  // (premium with the extras: components/ExtrasGate)
  return <ExtrasGate><PostPage /></ExtrasGate>;
}
