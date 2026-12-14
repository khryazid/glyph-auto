import type { BodyType } from "@/lib/dms/types";

interface VehicleIllustrationProps {
  bodyType: BodyType;
  className?: string;
}

export function VehicleIllustration({
  bodyType,
  className = "h-12 w-24",
}: VehicleIllustrationProps) {
  if (bodyType === "Pickup") {
    return (
      <svg
        viewBox="0 0 120 56"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M12 36h10l6-14h26l6 10h42l6 8v4H12v-8z"
          fill="#f4f3ef"
          stroke="#18181b"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M32 24h20l4 8H28l4-8z"
          fill="#e4e4e7"
          stroke="#18181b"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="44" r="7.5" fill="#18181b" />
        <circle cx="32" cy="44" r="3" fill="#fafafa" />
        <circle cx="88" cy="44" r="7.5" fill="#18181b" />
        <circle cx="88" cy="44" r="3" fill="#fafafa" />
        <rect x="64" y="29" width="38" height="3" rx="1.5" fill="#ff8400" />
      </svg>
    );
  }

  if (bodyType === "SUV") {
    return (
      <svg
        viewBox="0 0 120 56"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M12 37l4-10 14-11h48l16 11 10 4v8H12v-2z"
          fill="#f4f3ef"
          stroke="#18181b"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M32 19h44l12 8H22l10-8z"
          fill="#e4e4e7"
          stroke="#18181b"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="43" r="7.5" fill="#18181b" />
        <circle cx="32" cy="43" r="3" fill="#fafafa" />
        <circle cx="88" cy="43" r="7.5" fill="#18181b" />
        <circle cx="88" cy="43" r="3" fill="#fafafa" />
        <rect x="94" y="31" width="9" height="3" rx="1.5" fill="#ff8400" />
      </svg>
    );
  }

  if (bodyType === "Compacto") {
    return (
      <svg
        viewBox="0 0 120 56"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <path
          d="M18 38l6-12 14-9h34l18 11 10 4v8H18v-2z"
          fill="#f4f3ef"
          stroke="#18181b"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M39 20h31l14 8H30l9-8z"
          fill="#e4e4e7"
          stroke="#18181b"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="34" cy="43" r="6.8" fill="#18181b" />
        <circle cx="34" cy="43" r="2.7" fill="#fafafa" />
        <circle cx="84" cy="43" r="6.8" fill="#18181b" />
        <circle cx="84" cy="43" r="2.7" fill="#fafafa" />
        <rect x="90" y="32" width="8" height="3" rx="1.5" fill="#ff8400" />
      </svg>
    );
  }

  // Sedán
  return (
    <svg
      viewBox="0 0 120 56"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M10 38l8-6 18-13h36l20 12 14 3v6H10v-2z"
        fill="#f4f3ef"
        stroke="#18181b"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M37 22h33l15 9H26l11-9z"
        fill="#e4e4e7"
        stroke="#18181b"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="43" r="7" fill="#18181b" />
      <circle cx="32" cy="43" r="2.8" fill="#fafafa" />
      <circle cx="88" cy="43" r="7" fill="#18181b" />
      <circle cx="88" cy="43" r="2.8" fill="#fafafa" />
      <rect x="95" y="33" width="9" height="2.8" rx="1.4" fill="#ff8400" />
    </svg>
  );
}
