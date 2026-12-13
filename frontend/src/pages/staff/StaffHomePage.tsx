import { useAuth } from "../../auth/useAuth.ts";
import { PageTitle } from "../../components/ui.tsx";

export function StaffHomePage() {
  const { me } = useAuth();
  return (
    <div>
      <PageTitle>Staff area</PageTitle>
      <p className="text-snow-600">
        Logged in as {me?.user.email} ({me?.user.role}). Work queues appear here.
      </p>
    </div>
  );
}
