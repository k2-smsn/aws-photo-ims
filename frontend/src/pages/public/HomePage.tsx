import { useEffect, useState } from "react";
import { api } from "../../api/client.ts";

interface Health {
  status: string;
  database: string;
}

export function HomePage() {
  const health = useHealth();

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Book a photographer for your next event</h1>
      <p className="text-gray-600">
        Browse services, request a booking, and follow every step until delivery.
      </p>
      <p className="text-sm text-gray-500">System status: {health}</p>
    </section>
  );
}

function useHealth(): string {
  const [health, setHealth] = useState("checking");
  useEffect(() => {
    api
      .get<Health>("/health")
      .then((result) => setHealth(result.database === "ok" ? "online" : "degraded"))
      .catch(() => setHealth("offline"));
  }, []);
  return health;
}
