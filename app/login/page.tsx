import { login } from './actions';
import Image from 'next/image';
import SubmitButton from '../SubmitButton';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="login card">
      <div className="login-brand">
        <Image src="/ej-grphx-logo.jpg" alt="EJ GRPHX Sportswear" width={104} height={104} priority />
        <h1>{process.env.NEXT_PUBLIC_BUSINESS_NAME || 'EJ GRPHX'}</h1>
      </div>
      <p className="muted">Orders and Sales Management — staff sign in</p>
      {error && <div className="error">{error}</div>}
      <form action={login}>
        <div className="row"><div className="grow"><label>Email</label><input name="email" type="email" required autoFocus /></div></div>
        <div className="row"><div className="grow"><label>Password</label><input name="password" type="password" required /></div></div>
        <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
      </form>
    </div>
  );
}
