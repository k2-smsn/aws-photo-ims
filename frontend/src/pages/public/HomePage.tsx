import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { AlpenglowScene } from "../../components/Alpenglow.tsx";
import { buttonClass } from "../../components/ui.tsx";

interface Health {
  status: string;
  database: string;
}

export function HomePage() {
  const health = useHealth();

  return (
    <div className="space-y-12">
      <Hero health={health} />
      <Steps />
    </div>
  );
}

function Hero({ health }: { health: string }) {
  return (
    <section className="relative isolate overflow-hidden rounded-3xl shadow-lift ring-1 ring-white/70">
      <AlpenglowScene className="absolute inset-0 -z-10 h-full w-full" />
      <div
        className="absolute inset-0 -z-10 bg-linear-to-r from-white/55 via-white/20 to-transparent"
        aria-hidden="true"
      />
      <div className="max-w-2xl px-6 py-16 sm:px-12 sm:py-24">
        <p className="mb-4 text-xs font-semibold uppercase tracking-[0.25em] text-dusk-700">
          Weddings, portraits, events and products
        </p>
        <h1 className="font-display text-4xl font-semibold leading-tight tracking-tight text-snow-900 sm:text-6xl">
          Book a photographer for your next event
        </h1>
        <p className="mt-5 max-w-xl text-lg text-snow-700">
          Browse services, request a booking, and follow every step until delivery.
        </p>
        <HeroActions />
        <StatusPill health={health} />
      </div>
    </section>
  );
}

function HeroActions() {
  const { me } = useAuth();
  return (
    <div className="mt-8 flex flex-wrap gap-3">
      <Link to="/services" className={buttonClass("primary", "px-6 py-3")}>
        Browse services
      </Link>
      {me === null && (
        <Link to="/register" className={buttonClass("secondary", "px-6 py-3")}>
          Create an account
        </Link>
      )}
    </div>
  );
}

const STATUS_DOT: Record<string, string> = {
  online: "bg-pine-700",
  degraded: "bg-glow-700",
  offline: "bg-red-700",
  checking: "bg-snow-400",
};

function StatusPill({ health }: { health: string }) {
  return (
    <p className="mt-10 inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-medium text-snow-700 backdrop-blur">
      <span className={`size-2 rounded-full ${STATUS_DOT[health]}`} aria-hidden="true" />
      System status: {health}
    </p>
  );
}

const STEPS = [
  {
    title: "Choose and book",
    text: "Pick a package or describe what you need. The studio confirms the date or sends a quotation.",
  },
  {
    title: "Secure your date",
    text: "Pay the deposit online or in cash. Your booking is confirmed and a photographer is assigned.",
  },
  {
    title: "Receive your photos",
    text: "Your edited photos are delivered privately, with every step visible from your account.",
  },
];

function Steps() {
  return (
    <section className="grid gap-5 sm:grid-cols-3">
      {STEPS.map((step, index) => (
        <div
          key={step.title}
          className="rounded-2xl border border-white/80 bg-white/80 p-6 shadow-soft ring-1 ring-snow-200/70"
        >
          <span className="font-display text-3xl text-glacier-500">{`0${index + 1}`}</span>
          <h2 className="mt-2 font-display text-xl font-semibold text-snow-900">{step.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-snow-600">{step.text}</p>
        </div>
      ))}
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
