import { Metadata } from 'next';
import LoginPage from '../components/external/LoginPage';

export const metadata: Metadata = {
  title: 'Sign up',
};

export default function Page() {
  return <LoginPage initialMode="signup" />;
}
