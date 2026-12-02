import { SignUp } from '@clerk/nextjs';

export default function SignUpPage() {
  return (
    <div className="center-auth">
      <SignUp />
    </div>
  );
}
